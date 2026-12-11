import type { PaymentAdapter } from '@payloadcms/plugin-ecommerce/types'
import {
  commitTransaction,
  initTransaction,
  killTransaction,
  type PayloadRequest,
  type RequiredDataFromCollectionSlug,
} from 'payload'
import { z } from 'zod'

import { checkRole } from '@/access/utilities'
import { lockCart } from '@/collections/Carts/lockCart'
import { unitsByItem } from '@/lib/cart/itemUnits'
import { brand } from '@/lib/brand'
import { cpfSchema } from '@/lib/brFields'
import { clickSchema, contactSchema, deliverySchema } from '@/lib/checkout/contract'
import { ATTEMPT_CUTOFF_MS } from '@/lib/checkout/deadline'
import { checkoutFingerprint } from '@/lib/checkout/fingerprint'
import { NOT_CHARGING } from '@/lib/checkout/notCharging'
import { shippingDays, shippingForCharge } from '@/lib/checkout/shippingCharge'
import { formatBRL, TIME_ZONE } from '@/lib/locale'
import { PAYMENT } from '@/lib/payment'
import { idOf } from '@/lib/product/stock'
import { safeErrorFields } from '@/lib/safeErrorFields'
import type { QuoteDeps } from '@/lib/shipping/quote'
import { SHIPPING_SERVICES, type ShippingServiceKey } from '@/lib/shipping/services'
import { clientAddress } from '@/lib/rateLimit/clientIp'
import { verifyTurnstile } from '@/lib/turnstile'
import type { Cart, Transaction, User } from '@/payload-types'

import { cartCharge, chargeFor, INSTALLMENTS_UNAVAILABLE, PaymentError, PURCHASED } from './amount'
import type {
  MercadoPagoGateway,
  GatewayCreateInput,
  PaymentResponse,
  PaymentSearchResult,
} from './client'
import {
  closedStatus,
  closeNotFound,
  pixExpired,
  PREVIOUS_ATTEMPT_GRACE_MS,
  sameReference,
  type SettleResult,
  settlePayment,
  updatePending,
} from './settle'

const INVALID_INPUT = 'Dados de pagamento inválidos.'
const CARD_DATA = 'Não foi possível ler os dados do cartão. Confira e tente de novo.'
const ROBOT = 'Não conseguimos confirmar que você não é um robô. Tente de novo.'
/** Compra só com conta (D-0036): sem login. Texto provisório, para o dono aprovar (P-1151). */
const LOGIN = 'Entre na sua conta para finalizar a compra.'
/** Carrinho de outra pessoa ou de convidado, ou conta sem o papel de cliente. Provisório (P-1151). */
const NOT_YOURS = 'Este carrinho não pertence à sua conta.'
/** Teto dos textos técnicos (token, bandeira, aparelho): acima disso é corpo forjado. */
const ID_MAX = 200
/** Token do Turnstile: a Cloudflare garante até 2048 caracteres. */
const TURNSTILE_TOKEN_MAX = 2048
const cardField = z
  .string({ error: CARD_DATA })
  .min(1, { error: CARD_DATA })
  .max(ID_MAX, { error: INVALID_INPUT })
// Sem o campo vira '' (prefault passa pela validação): mensagem do cpfSchema.
const cpfField = cpfSchema.prefault('')
const SHIPPING_KEYS = SHIPPING_SERVICES.map((s) => s.key)

/**
 * O que a tela do checkout manda além do carrinho. Todo erro tem mensagem em PT-BR:
 * as do campo aqui e no contrato do checkout (`contactSchema`, `deliverySchema`), o
 * resto (campo técnico, chave ausente, texto acima do teto) cai em INVALID_INPUT no
 * safeParse.
 */
const inputSchema = z.object({
  payment: z.discriminatedUnion(
    'method',
    [
      z.object({ method: z.literal('pix') }),
      z.object({
        method: z.literal('card'),
        token: cardField,
        // Nunca 'pix' (corpo forjado): a tentativa de cartão ficaria gravada como Pix e
        // deixaria de contar como cartão em curso (`isCard`).
        paymentMethodID: cardField.refine((id) => id !== 'pix', { error: INVALID_INPUT }),
        installments: z.number({ error: INSTALLMENTS_UNAVAILABLE }),
        // CPF de quem é dono do cartão (pode não ser o comprador).
        holderCpf: cpfField,
      }),
    ],
    { error: 'Forma de pagamento indisponível. Escolha Pix ou cartão.' },
  ),
  // CPF do comprador (contato e nota fiscal). Sem pagador vira {}: mensagem do cpfSchema.
  payer: z.object({ cpf: cpfField }).prefault({}),
  contact: contactSchema,
  delivery: deliverySchema,
  // Frete que a pessoa viu na tela; o servidor recota (`shippingForCharge`) e cobra o dele.
  shipping: z.object({
    service: z.enum(SHIPPING_KEYS, { error: 'Escolha uma opção de entrega.' }),
    seenCents: z.number().int().nonnegative(),
    // Prazo máximo que a tela mostrou: só para avisar se cresceu; nunca cobrado nem gravado.
    seenMaxDays: z.number().int().nonnegative().optional(),
  }),
  // Total dos produtos que a pessoa viu na tela, sem o desconto do Pix (o `totalCents` do
  // `cartCharge`): diferente do banco, o servidor avisa em vez de cobrar outro valor.
  seenProductsCents: z.number().int().nonnegative(),
  // Sem token = o Turnstile não carregou na tela: a mesma mensagem da conferência.
  turnstileToken: z
    .string({ error: ROBOT })
    .min(1, { error: ROBOT })
    .max(TURNSTILE_TOKEN_MAX, { error: INVALID_INPUT }),
  // Identificação do aparelho (script de segurança do MP): nunca bloqueia. Inválida ou
  // acima do teto é descartada e o pagamento segue sem ela.
  deviceId: z.string().max(ID_MAX).optional().catch(undefined),
  // O código do clique (UUID da tela): gravado na tentativa, o "Conferir" a acha por ele (G10a-2).
  click: clickSchema,
})

/** O que o `inputSchema` aceita: o cliente do navegador (`Checkout/api.ts`) prova no teste que cabe. */
export type InitiatePaymentInput = z.input<typeof inputSchema>

/** Data no formato do Mercado Pago, no fuso da loja: 2026-11-03T15:00:00.000-03:00. */
function mercadoPagoDate(date: Date): string {
  const offset = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    timeZoneName: 'longOffset',
  })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName')!
    .value.replace('GMT', '')
  const sign = offset.startsWith('-') ? -1 : 1
  const [h = '0', m = '0'] = offset.slice(1).split(':')
  const local = new Date(date.getTime() + sign * (Number(h) * 60 + Number(m)) * 60_000)
  return local.toISOString().replace('Z', offset || '+00:00')
}

type Initiate = PaymentAdapter['initiatePayment']

/**
 * O que o checkout usa de fora (rede, relógio, segredos), injetável nos testes:
 * Turnstile e cotação do frete (`shippingForCharge`). Montado a cada pedido.
 */
export type CheckoutDeps = {
  fetch: typeof fetch
  now: () => Date
  turnstileSecret: string
  quote: QuoteDeps
}

/** Categoria do item na taxonomia do MP (artigos religiosos não têm categoria própria lá). */
const MP_CATEGORY = 'others'

/** "Maria da Silva" → Maria / da Silva (o contrato garante nome e sobrenome). */
function splitName(name: string): { first_name: string; last_name: string } {
  const [first = '', ...rest] = name.trim().split(/\s+/)
  return { first_name: first, last_name: rest.join(' ') }
}

/**
 * Frete como item próprio: a criação do pagamento no MP não tem campo de frete.
 * Frete de R$ 0,00 não vira item (nenhum item de preço 0 vai ao MP).
 */
function shippingItems(service: ShippingServiceKey, cents: number) {
  if (cents === 0) return []
  const { carrier, name } = SHIPPING_SERVICES.find((s) => s.key === service)!
  return [
    {
      id: `frete-${service}`,
      title: `Frete ${carrier} ${name}`,
      quantity: 1,
      unit_price: cents / 100,
      category_id: MP_CATEGORY,
    },
  ]
}

/**
 * Erro com resposta 4xx do MP (`status` numérico): o pedido foi recusado e nada foi
 * cobrado lá (o 402 é o cartão recusado cuja order o gateway não conseguiu ler). Fora da
 * regra: 409, 423 e 424, que vêm quando a repetição automática (mesma chave de
 * idempotência) encontra um pagamento já criado ou a chave travada; nesses casos o
 * pagamento pode existir. Erro com outro `status` (0, que o SDK dá à falha de rede e ao
 * tempo esgotado; 5xx) ou sem `status`: alguma chamada ficou sem resposta definitiva
 * (mesmo que a última tenha sido recusada: client.ts), e o pagamento também pode existir.
 * Nos dois casos a tentativa fica `pending` no banco: é essa linha que diz, a qualquer instância
 * da loja, que não se pode cobrar de novo sem antes conferir no MP.
 */
const MAYBE_CREATED = new Set([409, 423, 424])
function mercadoPagoRejected(error: unknown): boolean {
  const status = (error as { status?: unknown })?.status
  return typeof status === 'number' && status >= 400 && status < 500 && !MAYBE_CREATED.has(status)
}

// Sem prometer e-mail: a loja só manda e-mail de pedido na etapa 12 (docs/02-planejamento/roadmap.md).
const CONFIRMING = 'Seu pagamento está sendo confirmado. Não pague de novo.'
const IN_PROGRESS =
  'Seu pagamento anterior ainda está em andamento. Aguarde um instante antes de tentar de novo.'
/**
 * As 2 recusas de tentativa em curso (409), com o `code` que a tela lê: sem ele, ela
 * manda ao carrinho (como no "já comprado"), e o cliente perderia o CPF digitado. Levam a
 * referência da tentativa em curso (UUID que não se adivinha; sem ela, nada) para a tela
 * esperar por ela (`GET /checkout/estado?ref=`).
 */
const ongoing = (message: string, code: string, reference: string | null | undefined) =>
  new PaymentError(message, 409, { code, ...(reference ? { details: { reference } } : {}) })
const confirming = (reference: string | null | undefined) =>
  ongoing(CONFIRMING, 'confirmando', reference)
const inProgress = (reference: string | null | undefined) =>
  ongoing(IN_PROGRESS, 'em_andamento', reference)
const UNCONFIRMED = 'Estamos conferindo seu pagamento anterior. Não pague de novo.'
const SWITCH_FAILED =
  'Não foi possível trocar a forma de pagamento agora. Tente de novo em instantes.'

/** Pode cobrar: fora de `NOT_CHARGING`. Pix pendente só cobra se o cliente pagar o QR. */
const charging = (p: PaymentSearchResult) =>
  !NOT_CHARGING.has(p.status ?? '') && !(p.status === 'pending' && p.payment_method_id === 'pix')

const isOld = (tx: Transaction) =>
  Date.now() - Date.parse(tx.createdAt) >= PREVIOUS_ATTEMPT_GRACE_MS
/** O MP respondeu à tentativa: tem `paymentId`. */
const answered = (tx: Transaction) => !!tx.mercadopago?.paymentId
/**
 * Cartão já enviado ao MP, com ou sem resposta gravada: o meio pedido entra na transação
 * quando ela é criada, e sem resposta não se sabe se o MP cobrou (na dúvida, não cobra).
 * Com resposta e sem o meio gravado também conta: só o Pix fica de fora (com `paymentId`
 * é um QR mostrado, não cobrança).
 */
const isCard = (tx: Transaction) =>
  (answered(tx) || !!tx.mercadopago?.paymentMethodId) && tx.mercadopago?.paymentMethodId !== 'pix'
/** Pix com QR mostrado: o cliente pode tê-lo pago agora mesmo, antes de o webhook chegar. */
const isPixShown = (tx: Transaction) => answered(tx) && tx.mercadopago?.paymentMethodId === 'pix'

/** Tentativas do carrinho com esses status. */
async function attemptsOf(
  req: PayloadRequest,
  cartID: number | string,
  statuses: Transaction['status'][],
): Promise<Transaction[]> {
  const { docs } = await req.payload.find({
    collection: 'transactions',
    depth: 0,
    pagination: false,
    where: { and: [{ cart: { equals: cartID } }, { status: { in: statuses } }] },
    req,
  })
  return docs
}

function unconfirmed(req: PayloadRequest, msg: string, tx: Transaction, error: unknown): never {
  req.payload.logger.error({ msg, transactionID: tx.id, ...safeErrorFields(error) })
  throw new PaymentError(UNCONFIRMED, 503)
}

/**
 * Aprovado no MP e sem pedido aqui: o `settlePayment` não o aplicou (valor ou moeda
 * diferentes dos da tentativa, referência de outra transação, tentativa já cancelada ou
 * vencida) e já mandou o erro ao log.
 * Aprovado só é "pago" com pedido: criado agora (`order-created`) ou por quem pegou a
 * transação antes (`already-settled`). É dinheiro recebido sem pedido: quem chama não
 * responde "já comprado" nem cobra de novo por cima.
 */
const approvedWithoutOrder = (
  payment: Pick<PaymentResponse, 'status'>,
  applied: SettleResult,
): boolean =>
  payment.status === 'approved' && applied !== 'order-created' && applied !== 'already-settled'

/**
 * Cancela no MP o Pix com QR mostrado e aplica a resposta como o webhook faria (a
 * transação fecha `cancelled`). O MP recusou ou não respondeu: lê o Pix de novo,
 * porque o cliente pode tê-lo pago agora mesmo; pago → vira pedido (`paid`). Devolve
 * como o Pix ficou (`open`: continua pendente ou a leitura falhou; `unsettled`: aprovado
 * no MP e sem pedido aqui, `approvedWithoutOrder`); quem chama decide o que isso impede.
 * O que fica aberto vai ao log aqui (`logOpenPix`), com `known`, a última leitura que quem chama
 * já tinha, quando a de agora falhou.
 */
export async function cancelPix(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  tx: Transaction,
  known?: PaymentResponse,
): Promise<'cancelled' | 'paid' | 'unsettled' | 'open'> {
  const paymentId = tx.mercadopago!.paymentId!
  let payment: PaymentResponse | undefined
  try {
    payment = await client.cancelPayment(paymentId)
  } catch (error) {
    req.payload.logger.error({
      msg: 'Falha ao cancelar o Pix anterior no Mercado Pago',
      transactionID: tx.id,
      ...safeErrorFields(error),
    })
    try {
      payment = await client.getPayment(paymentId)
    } catch (rereadError) {
      // Sem a nova leitura não se sabe se o Pix foi pago: fica como não cancelado.
      req.payload.logger.error({
        msg: 'Falha ao ler de novo o Pix anterior no Mercado Pago',
        transactionID: tx.id,
        ...safeErrorFields(rereadError),
      })
    }
  }
  if (payment) {
    let applied: SettleResult
    try {
      applied = await settlePayment(req, payment)
    } catch (error) {
      // O banco falhou ao aplicar a leitura: o Pix que o MP ainda tem aberto vai ao log mesmo
      // assim (o alerta, se pagável), e o erro segue para quem chama.
      if (payment.status !== 'approved' && payment.status !== 'cancelled') {
        logOpenPix(req, tx, payment)
      }
      throw error
    }
    if (approvedWithoutOrder(payment, applied)) return 'unsettled'
    if (payment.status === 'approved') return 'paid'
    if (payment.status === 'cancelled') return 'cancelled'
  }
  logOpenPix(req, tx, payment ?? known)
  return 'open'
}

/** O alerta do Pix que o cancelamento deixou pagável (passo 3 do dono, 07/12/2026). */
const PIX_STILL_PAYABLE = 'ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)'

/**
 * O Pix que ficou aberto no MP vai para o log, só com o id da tentativa (nada do cliente):
 * ainda pagável (pendente e dentro da validade, ou sem leitura que diga o contrário) → o
 * alerta, nível erro (o cliente pode pagar um QR que a loja quis cancelar); vencido ou fechado
 * por outro motivo → o aviso (ninguém o paga mais).
 */
function logOpenPix(req: PayloadRequest, tx: Transaction, payment?: PaymentResponse): void {
  const payable = !payment || (payment.status === 'pending' && !pixExpired(payment))
  if (payable) {
    req.payload.logger.error({ msg: PIX_STILL_PAYABLE, transactionID: tx.id })
    return
  }
  req.payload.logger.warn({
    msg: 'Pix anterior não cancelado no Mercado Pago',
    transactionID: tx.id,
  })
}

/** 409 `total_mudou`: a tela mostra o total novo dos produtos e pede para confirmar. */
const totalChanged = (cents: number) =>
  new PaymentError(
    `O total dos produtos mudou para ${formatBRL(cents)}. Confira o novo total e confirme.`,
    409,
    { code: 'total_mudou', details: { cents } },
  )

/**
 * O carrinho não é mais o que ia ser cobrado: comprado (um pagamento dele virou pedido agora;
 * o que entrou depois foi para um carrinho novo, D-0049) → 409 "já comprado"; mudado em outra
 * aba → 409 `total_mudou` com o total de agora, e a tela relê o carrinho. Nunca cobra de novo o
 * que foi pago.
 */
async function purchasedOrChanged(
  req: PayloadRequest,
  cartID: number | string,
): Promise<PaymentError> {
  const cart = await req.payload.db.findOne<Cart>({
    collection: 'carts',
    where: { id: { equals: cartID } },
  })
  if (!cart || cart.purchasedAt) return new PaymentError(PURCHASED, 409)
  return totalChanged((await cartCharge(req, cart)).totalCents)
}

/** O carrinho tem exatamente o que vai ser cobrado (mesmos itens, mesmas quantidades). */
const sameItems = (
  a: readonly { product?: unknown; variant?: unknown; quantity: number }[],
  b: readonly { product?: unknown; variant?: unknown; quantity: number }[],
) => {
  const [x, y] = [unitsByItem(a), unitsByItem(b)]
  return x.size === y.size && [...x].every(([key, units]) => y.get(key) === units)
}

/**
 * Um pagamento do carrinho virou pedido agora: os outros Pix abertos dele são cancelados "se
 * der" (ninguém paga duas vezes); o que falhar vai para o log, e a resposta é sempre 409
 * (`purchasedOrChanged`: "já comprado").
 */
async function refusePurchased(
  req: PayloadRequest,
  cartID: number | string,
  client: MercadoPagoGateway,
  otherOpenPix: Transaction[],
): Promise<never> {
  for (const tx of otherOpenPix) {
    try {
      // `paid`: o outro Pix também foi pago e já virou pedido "pagamento em dobro".
      // `unsettled`: aprovado sem pedido, e o erro já está no log.
      await cancelPix(req, client, tx)
    } catch (error) {
      req.payload.logger.error({
        msg: 'Falha ao cancelar o outro Pix do carrinho já comprado',
        transactionID: tx.id,
        ...safeErrorFields(error),
      })
    }
  }
  throw await purchasedOrChanged(req, cartID)
}

/**
 * Antes de cobrar de novo o mesmo carrinho, resolve no MP as tentativas
 * `pending`: Pix com QR mostrado em qualquer idade (pago há segundos, o webhook
 * pode não ter chegado) e as demais com mais de 2 min. Com `paymentId` (cartão
 * sem notícia do webhook ou Pix com QR mostrado) → lê os pagamentos no MP todos
 * de uma vez e aplica um por um como o webhook faria (aprovado vira pedido,
 * recusado fecha; leitura que falhou → 503 depois de aplicar as outras, ou 409
 * se uma delas virou pedido, e aí os outros Pix pendentes do carrinho são
 * cancelados "se der"; aprovado que não virou pedido, `approvedWithoutOrder` →
 * 503 sem criar a tentativa nem cancelar os outros Pix, ou o mesmo 409 se outro
 * virou pedido); Pix ainda pendente → cancelado no MP (`cancelPix`) antes
 * do novo: o válido tem de cancelar (senão 503), o vencido só "se der"; aprovado
 * no meio do cancelamento → 409 "já comprado" só se virou pedido, senão 503. Sem
 * resposta do MP → busca pela referência: aprovado lá é lido e aplicado do mesmo
 * jeito, cada um com a sua falha (algum virou pedido → 409 "já comprado"; nenhum
 * virou e houve falha → 503); sem cobrança lá ela fecha (`failed`). Na dúvida,
 * não cobra: 409 ou 503.
 * As mais novas ficam para o `createAttempt` decidir. Devolve os ids das
 * tentativas que olhou.
 */
async function settlePreviousAttempts(
  req: PayloadRequest,
  cartID: number | string,
  client: MercadoPagoGateway,
): Promise<Set<number>> {
  const attempts = (await attemptsOf(req, cartID, ['pending'])).filter(
    (tx) => isOld(tx) || isPixShown(tx),
  )
  // Leituras em paralelo (cada QR mostrado é uma ida ao MP); as escritas, uma por vez.
  // Tudo o que foi lido é aplicado mesmo que outra leitura tenha falhado: um Pix pago
  // vira pedido agora, e aí "já comprado" é a resposta certa, não 503.
  const read = attempts.filter(answered)
  const results = await Promise.allSettled(
    read.map((tx) => client.getPayment(tx.mercadopago!.paymentId!)),
  )
  const applied: SettleResult[] = []
  let unsettled = false
  // Pix pago com webhook perdido vira pedido aqui; o createAttempt então recusa (409).
  for (const r of results) {
    if (r.status !== 'fulfilled') continue
    const result = await settlePayment(req, r.value)
    applied.push(result)
    unsettled ||= approvedWithoutOrder(r.value, result)
  }
  // Pix com QR mostrado que o MP ainda tem como pendente (válido ou vencido). Só o da
  // própria transação: o de outra compra nunca é cancelado por aqui.
  const openPix = results.flatMap((r, i) => {
    const tx = read[i]!
    if (r.status !== 'fulfilled' || !isPixShown(tx) || r.value.status !== 'pending') return []
    if (sameReference(tx, r.value)) return [{ tx, payment: r.value }]
    req.payload.logger.error({
      msg: 'Pix anterior não cancelado: o pagamento do MP aponta para outra transação',
      transactionID: tx.id,
      paymentId: tx.mercadopago!.paymentId,
    })
    return []
  })
  // Pix pago com webhook perdido: o carrinho foi comprado agora.
  if (applied.includes('order-created')) {
    await refusePurchased(
      req,
      cartID,
      client,
      openPix.map((open) => open.tx),
    )
  }
  const failed = results.findIndex((r) => r.status === 'rejected')
  if (failed !== -1) {
    unconfirmed(
      req,
      'Falha ao ler a tentativa anterior no Mercado Pago',
      read[failed]!,
      (results[failed] as PromiseRejectedResult).reason,
    )
  }
  // Pix ou cartão aprovado no MP e sem pedido aqui (`approvedWithoutOrder`): a tentativa
  // nova é recusada, sem "já comprado" e sem cancelar os outros Pix abertos (pago um
  // deles, ele vira o pedido do carrinho). Enquanto o MP o der como aprovado, toda
  // tentativa nova deste carrinho recebe o mesmo 503: o cliente fica recusado nele. É o
  // lado seguro (na dúvida, não cobra), e o erro que o `settlePayment` mandou ao log é o
  // que leva a loja a conferir e reembolsar.
  if (unsettled) throw new PaymentError(UNCONFIRMED, 503)
  // Nunca dois Pix pagáveis: o válido é cancelado antes de criar o novo (não cancelou →
  // 503 `pix_cancelamento`, nada criado). Vencido: o MP recomenda cancelar, mas ninguém
  // o paga mais; não cancelou → segue.
  for (const [i, { tx, payment }] of openPix.entries()) {
    const result = await cancelPix(req, client, tx, payment)
    // Pago entre a leitura e o cancelamento: o carrinho foi comprado agora, e os Pix que
    // faltam não podem ficar pagáveis.
    if (result === 'paid') {
      await refusePurchased(
        req,
        cartID,
        client,
        openPix.slice(i + 1).map((open) => open.tx),
      )
    }
    // Aprovado no MP e sem pedido aqui é dinheiro recebido sem pedido: nem "já comprado"
    // (o carrinho não foi comprado) nem cobrança nova por cima.
    if (result === 'unsettled') throw new PaymentError(UNCONFIRMED, 503)
    if (result === 'open' && !pixExpired(payment)) {
      throw new PaymentError(SWITCH_FAILED, 503, { code: 'pix_cancelamento' })
    }
  }

  for (const tx of attempts.filter((tx) => !answered(tx))) {
    const reference = tx.mercadopago?.reference
    // Sem referência a busca traria pagamentos de outras compras: não dá para confirmar.
    if (!reference) throw new PaymentError(UNCONFIRMED, 503)
    let found
    try {
      found = await client.searchPayments(reference, tx.createdAt)
    } catch (error) {
      unconfirmed(req, 'Falha ao buscar a tentativa anterior no Mercado Pago', tx, error)
    }
    // Aprovado com webhook perdido: lê cada um no MP (a busca só aponta, nunca liquida) e o
    // aplica como o webhook faria. Cada um com a sua falha: a de um não esconde o pedido
    // que outro criou.
    const approved = found.filter((p) => p.status === 'approved')
    if (approved.length) {
      let ordered = false
      let failed = false
      for (const p of approved) {
        const paymentId = String(p.id)
        try {
          const applied = await settlePayment(req, await client.getPayment(paymentId))
          ordered ||= applied === 'order-created'
        } catch (error) {
          failed = true
          req.payload.logger.error({
            msg: 'Falha ao aplicar o pagamento aprovado achado pela referência',
            transactionID: tx.id,
            paymentId,
            ...safeErrorFields(error),
          })
        }
      }
      if (ordered) throw await purchasedOrChanged(req, cartID)
      if (failed) throw new PaymentError(UNCONFIRMED, 503)
      // Nenhum pedido criado aqui e nenhuma falha: o createAttempt recusa pelo estado atual.
      continue
    }
    // Pix pendente que o cliente nunca viu: se ele pagar, o webhook aceita a transação failed.
    if (found.some(charging)) throw confirming(reference)
    // Troca atômica: se o webhook chegou antes, não fecha; o createAttempt decide pelo
    // estado atual (succeeded → "já comprado", processing → "sendo confirmado"). Busca vazia
    // depois da espera: fechada sem o MP ter dito nada, com o motivo próprio e o alerta
    // (`closeNotFound`; decisões do dono de 05 e 07/12/2026); senão, pagamentos que não
    // cobram: fechada como não cobrada.
    if (found.length === 0) await closeNotFound(req, tx.id, 'novo pagamento')
    else await updatePending(req, tx.id, { status: 'failed' })
  }
  return new Set(attempts.map((tx) => tx.id))
}

/** O prazo do servidor para criar a tentativa passou (`ATTEMPT_CUTOFF_MS`): nada é cobrado. */
const LATE = 'Não foi possível iniciar o pagamento. Tente de novo.'

/**
 * Compra só com conta (D-0036, R1): quem paga é a cliente logada (papel `customer`), e o
 * carrinho é o da conta dela. Sem login → 401 `login`; conta sem o papel de cliente (o admin)
 * ou carrinho de outra pessoa ou de convidado (o plugin acha o de convidado pelo segredo) → 403
 * `conta`. Antes do anti-robô, do frete e do Mercado Pago. Devolve a cliente.
 */
async function buyerOf(req: PayloadRequest, cartID: number | string): Promise<User> {
  const user = req.user as User | null | undefined
  if (!user) throw new PaymentError(LOGIN, 401, { code: 'login' })
  if (!checkRole(['customer'], user)) throw new PaymentError(NOT_YOURS, 403, { code: 'conta' })
  const own = await req.payload.db.findOne<Cart>({
    collection: 'carts',
    where: { and: [{ id: { equals: cartID } }, { customer: { equals: user.id } }] },
    req,
  })
  if (!own) throw new PaymentError(NOT_YOURS, 403, { code: 'conta' })
  return user
}

/**
 * Cria a transação da tentativa com o carrinho travado (`lockCart`, até o commit):
 * duas tentativas do mesmo carrinho ao mesmo tempo passam uma por vez, e a 2ª vê
 * a 1ª. Recusa se o carrinho já foi comprado (o webhook pode ter aprovado outra
 * tentativa agora há pouco; D-0049: comprado é só o `purchasedAt`), se ele mudou desde
 * a cobrança calculada (`purchasedOrChanged`), se passou o prazo do pedido
 * (`ATTEMPT_CUTOFF_MS`: a tela pode ter desistido) ou se há tentativa em andamento:
 * sendo liquidada ou cartão enviado ao MP (em análise, ou ainda sem resposta
 * gravada) → 409 "sendo confirmado"; Pix sem resposta do MP (a tentativa pendente é a
 * marca de "em andamento") → 409 "em andamento". Pix com QR mostrado que o
 * `settlePreviousAttempts` já olhou (vencido que o MP não cancelou) não impede; um que ele
 * não viu (outra aba o criou depois da leitura) ainda pode ser pago → 409 "em andamento":
 * nunca dois Pix pagáveis.
 */
async function createAttempt(
  req: PayloadRequest,
  cartID: number | string,
  settled: Set<number>,
  receivedAt: number,
  data: RequiredDataFromCollectionSlug<'transactions'>,
): Promise<Transaction> {
  const { payload } = req
  const shouldCommit = await initTransaction(req)
  try {
    const current = await lockCart(req, cartID)
    if (!current) throw new PaymentError(PURCHASED, 409)
    // O dono conferido em `buyerOf` segue o mesmo com a linha travada.
    const owner = idOf(current.customer)
    if (owner === undefined || owner !== idOf(data.customer)) {
      throw new PaymentError(NOT_YOURS, 403, { code: 'conta' })
    }
    // Com a linha travada, o carrinho ainda é o que vai ser cobrado (outra aba pode tê-lo
    // mudado depois da conta)? Lido de novo: o da trava pode vir sem os itens.
    const items = (
      await payload.db.findOne<Cart>({
        collection: 'carts',
        where: { id: { equals: cartID } },
        req,
      })
    )?.items
    if (!sameItems(items ?? [], data.items ?? [])) {
      throw await purchasedOrChanged(req, cartID)
    }
    const open = await attemptsOf(req, cartID, ['pending', 'processing', 'succeeded'])
    // Defesa: a tentativa paga e o `purchasedAt` são gravados juntos (`settlePayment`); paga com
    // o carrinho aberto seria um estado quebrado, e na dúvida não se cobra de novo.
    if (open.some((tx) => tx.status === 'succeeded')) throw new PaymentError(PURCHASED, 409)
    // A recusa aponta para a tentativa que a causou.
    const confirmingTx = open.find((tx) => tx.status === 'processing' || isCard(tx))
    if (confirmingTx) throw confirming(confirmingTx.mercadopago?.reference)
    const ongoingTx = open.find((tx) => !tx.mercadopago?.paymentId || !settled.has(tx.id))
    if (ongoingTx) throw inProgress(ongoingTx.mercadopago?.reference)
    if (Date.now() - receivedAt > ATTEMPT_CUTOFF_MS) throw new PaymentError(LATE, 503)

    const transaction = await payload.create({ collection: 'transactions', data, req })
    if (shouldCommit) await commitTransaction(req)
    return transaction
  } catch (error) {
    if (shouldCommit) await killTransaction(req)
    throw error
  }
}

/**
 * Inicia o pagamento: valida o pedido do navegador, confere o Turnstile (recusa
 * → 403 `turnstile`, sem tocar no carrinho nem no MP), calcula o valor pelo banco
 * (produtos do `cartCharge`, que têm de somar o total visto na tela, senão 409
 * `total_mudou` + frete recotado do `shippingForCharge`, gravados com
 * a entrega e o contato, este com o CPF do comprador), cria a transação `pending` com uma referência própria (UUID) e só então o
 * pagamento no MP, com essa referência como `external_reference` e chave de
 * idempotência. Antes, resolve as tentativas anteriores do mesmo carrinho e cria
 * a transação com o carrinho travado (sem cobrança em dobro). Erro esperado volta como dado
 * (`{ error: true, message }`, em PT-BR): o endpoint do plugin trocaria qualquer
 * exceção por uma mensagem genérica em inglês.
 */
export const initiatePayment =
  (gateway: () => MercadoPagoGateway, checkoutDeps: () => CheckoutDeps): Initiate =>
  async ({ data, req, transactionsSlug }) => {
    const { payload } = req
    // A chegada do pedido: a tentativa só é criada até `ATTEMPT_CUTOFF_MS` depois dela.
    const receivedAt = Date.now()
    // Referência da tentativa, não o id da transação: dev e o banco de teste usam as
    // mesmas credenciais do MP e geram os mesmos ids seriais.
    const reference = crypto.randomUUID()
    let transactionID: number | string | undefined
    let paymentSent = false // createPayment chamado: daqui em diante o pagamento pode existir
    let paymentCreated = false
    let method: 'pix' | 'card' | undefined
    try {
      const buyer = await buyerOf(req, data.cart.id)
      // Mensagem padrão só desta validação (o locale global do zod fica como está).
      const parsed = inputSchema.safeParse(req.data, { error: () => INVALID_INPUT })
      if (!parsed.success) throw new PaymentError(parsed.error.issues[0]?.message ?? INVALID_INPUT)
      const { payment, payer, contact, delivery } = parsed.data
      method = payment.method
      // Turnstile antes de ler o carrinho e de falar com o MP: robô não gasta nada além disso.
      const deps = checkoutDeps()
      const human = await verifyTurnstile(parsed.data.turnstileToken, clientAddress(req.headers), {
        fetch: deps.fetch,
        secretKey: deps.turnstileSecret,
      })
      if (!human) throw new PaymentError(ROBOT, 403, { code: 'turnstile' })

      const { items, totalCents } = await cartCharge(req, data.cart)
      // Carrinho mudado em outra aba ou preço mudado no painel: a tela mostra o total novo
      // e pede para confirmar (como o `frete_mudou`), antes do frete e de mexer em qualquer Pix.
      if (totalCents !== parsed.data.seenProductsCents) {
        throw totalChanged(totalCents)
      }
      // Frete recotado com o CEP da entrega e todos os itens cobrados; recusado = nada gravado.
      const shipping = await shippingForCharge(
        req,
        {
          delivery,
          shipping: parsed.data.shipping,
          items: items.map(({ product, variant, quantity }) => ({
            produto: product,
            ...(variant ? { variacao: variant } : {}),
            quantidade: quantity,
          })),
        },
        deps.quote,
      )
      const { amountCents, installments } = chargeFor(
        payment.method,
        totalCents,
        shipping.cents,
        payment.method === 'card' ? payment.installments : 1,
      )
      const client = gateway() // sem Access Token: para aqui, antes de criar a transação
      // Depois do frete (recusado não cancela o Pix que o cliente ainda pode pagar).
      const settled = await settlePreviousAttempts(req, data.cart.id, client)

      const transaction = await createAttempt(req, data.cart.id, settled, receivedAt, {
        customer: buyer.id,
        amount: amountCents,
        currency: 'BRL',
        cart: data.cart.id as number,
        // Retrato da compra: nome e preço unitário de agora (editar o produto depois não muda).
        items: items.map(({ product, variant, quantity, title, unitCents }) => ({
          product,
          variant,
          quantity,
          title,
          unitPrice: unitCents,
        })),
        paymentMethod: 'mercadopago',
        // O meio pedido já na criação: se a resposta do MP não for gravada, a próxima
        // tentativa ainda sabe que esta era cartão (`isCard`). A resposta grava o do MP.
        mercadopago: {
          reference,
          paymentMethodId: payment.method === 'pix' ? 'pix' : payment.paymentMethodID,
        },
        status: 'pending',
        // O `billingAddress` do plugin não é gravado: viria do navegador sem conferência, e o
        // checkout não o usa (o endereço conferido é o `delivery`).
        delivery,
        shipping,
        // Com o CPF do comprador (nota fiscal e etiqueta; só o admin o lê): no cartão, ao MP
        // vai o do titular, que pode ser outra pessoa.
        contact: { ...contact, cpf: payer.cpf },
        // O "Conferir" da tela acha esta tentativa pelo clique (`/checkout/tentativa`).
        checkoutClick: parsed.data.click,
        // Sem CPF: reabrir o Pix pendente (`/checkout/pix-aberto`) só com o mesmo checkout.
        checkoutFingerprint: checkoutFingerprint({
          email: buyer.email,
          contact,
          delivery,
          shipping,
          items,
        }),
      })
      transactionID = transaction.id

      const expiresAt =
        payment.method === 'pix'
          ? mercadoPagoDate(new Date(Date.now() + PAYMENT.pixExpirationMinutes * 60_000))
          : undefined
      const name = splitName(contact.name)
      const body: GatewayCreateInput = {
        transaction_amount: amountCents / 100,
        description: `Compra na ${brand.name}`,
        external_reference: reference,
        // Qualidade do MP: nome na fatura (menos contestação); itens, comprador e entrega
        // (antifraude aprova mais). O frete já está no `transaction_amount` (`chargeFor`).
        statement_descriptor: brand.statementDescriptor,
        additional_info: {
          items: [
            ...items.map((i) => ({
              id: String(i.variant ?? i.product),
              title: i.title,
              quantity: i.quantity,
              unit_price: i.unitCents / 100,
              category_id: MP_CATEGORY,
            })),
            ...shippingItems(shipping.service, shipping.cents),
          ],
          payer: {
            ...name,
            // Celular com DDD (11 dígitos, `mobilePhoneSchema`): DDD + número.
            phone: { area_code: contact.phone.slice(0, 2), number: contact.phone.slice(2) },
            address: {
              zip_code: delivery.postalCode,
              street_name: delivery.street,
              street_number: delivery.number,
            },
          },
          // Complemento é texto livre: não vira `floor`/`apartment`.
          shipments: {
            receiver_address: {
              zip_code: delivery.postalCode,
              street_name: delivery.street,
              street_number: delivery.number,
              city_name: delivery.city,
              state_name: delivery.state,
            },
          },
        },
        installments,
        // CPF de quem paga: o do titular no cartão, o do comprador no Pix.
        payer: {
          email: buyer.email,
          ...name,
          identification: {
            type: 'CPF',
            number: payment.method === 'card' ? payment.holderCpf : payer.cpf,
          },
        },
        // A validade do Pix vai como duração, na tradução (orderMapping.ts); o emissor do
        // cartão não tem campo na API de Orders.
        ...(payment.method === 'pix'
          ? { payment_method_id: 'pix' }
          : { payment_method_id: payment.paymentMethodID, token: payment.token }),
      }
      // Chave de idempotência = referência: o SDK repete a mesma chamada com a mesma chave.
      paymentSent = true
      const created = await client.createPayment(body, reference, {
        meliSessionId: parsed.data.deviceId,
      })
      paymentCreated = true // daqui em diante, erro (mesmo 4xx do Payload) não pode fechar a transação
      // Só se a identificação do aparelho chegou (ausente, vazia ou inválida = false; vazia
      // não vira cabeçalho, client.ts), nunca o valor: se a tela parar de mandá-la, o log mostra.
      const deviceIdSent = Boolean(parsed.data.deviceId)
      payload.logger.info({
        msg: 'Pagamento criado no Mercado Pago',
        transactionID: transaction.id,
        deviceId: deviceIdSent,
      })
      const paymentID = String(created.id)
      // Recusado ou cancelado já na resposta é final no MP: a transação fecha agora,
      // senão a próxima tentativa no carrinho a veria como cartão em análise.
      const closedAs = closedStatus(created)

      // Só se ainda `pending`: se o webhook já pegou a transação, ele gravou o id e o
      // status dela; regravar aqui os desfaria.
      await updatePending(req, transaction.id, {
        ...(closedAs ? { status: closedAs } : {}),
        mercadopago: {
          paymentId: paymentID,
          paymentMethodId: created.payment_method_id,
          statusDetail: created.status_detail,
        },
      })

      const pix = created.point_of_interaction?.transaction_data
      return {
        message: 'Pagamento iniciado.',
        transactionID: transaction.id,
        paymentID,
        // A tela consulta o estado da compra por ela (`GET /checkout/estado?ref=`).
        reference,
        status: created.status,
        // Cartão recusado: a tela escolhe a mensagem por ele (`cardRejectionMessage`).
        statusDetail: created.status_detail,
        ...(payment.method === 'pix' && pix
          ? {
              pix: {
                qrCode: pix.qr_code,
                qrCodeBase64: pix.qr_code_base64,
                ticketUrl: pix.ticket_url,
                expiresAt: created.date_of_expiration ?? expiresAt,
                // O valor que este Pix cobra: o QR o mostra, não o resumo da tela, que pode mudar
                // com o código ainda à vista (decisão do dono, 07/12/2026).
                totalCents: amountCents,
              },
              // O prazo gravado neste Pix (o da recotação, que pode ser menor que o visto): a tela
              // o grava, como no Pix reaberto, e o F5 confere com ele (nunca o cancela à toa).
              days: shippingDays(shipping),
            }
          : {}),
      }
    } catch (error) {
      // O MP recusou o pedido (`mercadoPagoRejected`): nada foi cobrado lá, a transação
      // fecha. Sem resposta definitiva (rede, tempo esgotado, 5xx, chave travada) o
      // pagamento pode existir: fica `pending` e o webhook a encontra pela referência
      // (`external_reference`, settle.ts).
      if (transactionID !== undefined && !paymentCreated && mercadoPagoRejected(error)) {
        try {
          await payload.update({
            collection: transactionsSlug as 'transactions',
            id: transactionID,
            data: { status: 'failed' },
            req,
          })
        } catch (updateError) {
          // Não esconde o erro original: a transação fica pending e o log guarda os dois.
          payload.logger.error({
            msg: 'Falha ao marcar a transação como failed',
            transactionID,
            ...safeErrorFields(updateError),
          })
        }
      }
      if (error instanceof PaymentError) {
        const { status, message, code, details } = error
        return {
          error: true,
          status,
          message,
          ...(code ? { code } : {}),
          ...(details ? { details } : {}),
        }
      }
      // Sem dados do pagador nem detalhe do MP no log: só a transação, o nome e o código do erro.
      payload.logger.error({
        msg: paymentCreated
          ? 'Pagamento criado no Mercado Pago, mas não registrado na transação'
          : 'Falha ao criar pagamento no Mercado Pago',
        transactionID,
        ...safeErrorFields(error),
      })
      // Cartão já cobrado (ou em cobrança) no MP: "tente de novo" levaria a pagar 2×; a
      // tela espera por esta tentativa (`confirmando` + referência), como na recusa 409.
      // No Pix o cliente ainda não viu o QR, então pode tentar de novo sem risco.
      if (paymentCreated && method === 'card') {
        return {
          error: true,
          status: 502,
          code: 'confirmando',
          details: { reference },
          transactionID,
          message:
            'Seu pagamento foi recebido pelo Mercado Pago, mas houve uma falha ao registrá-lo aqui. Não pague de novo: o pedido será confirmado em instantes.',
        }
      }
      // Cartão sem resposta definitiva do MP: pode ter cobrado. Nunca "tente de novo"
      // (decisão do dono, 07/12/2026): "sendo confirmado", e a tela espera esta tentativa.
      if (method === 'card' && paymentSent && !mercadoPagoRejected(error)) {
        return {
          error: true,
          status: 502,
          message: CONFIRMING,
          code: 'confirmando',
          details: { reference },
        }
      }
      // O resto: Pix sem resposta do MP (o pagamento pode existir, mas o QR nunca foi visto;
      // repetir é seguro porque a próxima tentativa resolve esta antes de cobrar,
      // settlePreviousAttempts), a recusa do MP na criação (nada cobrado) e o erro antes de
      // chamar o MP (banco), que não deixou nada lá.
      return {
        error: true,
        status: 502,
        message:
          paymentSent && !paymentCreated && !mercadoPagoRejected(error)
            ? 'Não foi possível confirmar o pagamento. Aguarde um instante e tente de novo.'
            : 'Não foi possível iniciar o pagamento. Tente de novo.',
      }
    }
  }
