import { createLocalReq, type Payload, type PayloadRequest } from 'payload'

import {
  cartPurchased,
  isUnsettledMoney,
  moneyOnHold,
  purchaseReference,
} from '@/lib/checkout/purchase'
import { refusalKindOf } from '@/lib/checkout/cardMessages'
import { KNOWN_STATUSES } from '@/lib/checkout/notCharging'
import type { CheckoutSituation, CheckoutStatus } from '@/lib/checkout/contract'
import { REFUNDED_DETAIL } from '@/lib/orderIssue'
import { orderAmountsOf, orderDeliveryOf, paidTotalOf } from '@/lib/order/amounts'
import { ORDER_ITEM_FIELDS, orderItemsOf } from '@/lib/order/read'
import { orderRefOf } from '@/lib/order/ref'
import {
  type ArrivingKey,
  orderSituation,
  promisesArrival,
  type SituationKey,
} from '@/lib/order/situation'
import { idOf } from '@/lib/product/stock'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { safely } from '@/lib/safely'
import type { MercadoPagoGateway, PaymentResponse } from '@/payments/mercadopago/client'
import { settleByReference } from '@/payments/mercadopago/byReference'
import { sourceContext } from '@/payments/mercadopago/history'
import { kickPaymentQueue } from '@/payments/jobs/kick'
import { queuedPaymentWork } from '@/payments/jobs/queued'
import { pixAwaitingCode } from '@/payments/mercadopago/orderMapping'
import {
  NOT_FOUND_IN_MP,
  pixExpired,
  sameReference,
  settlePayment,
} from '@/payments/mercadopago/settle'
import type { Order, Transaction } from '@/payload-types'

/**
 * Estado da compra pela referência da tentativa (spec do checkout, Servidor 7): lido
 * da transação e do pedido. Tentativa `pending` sem notícia do webhook há mais de
 * 10 s → lê o pagamento no MP e o aplica como o webhook (`settlePayment`), no máximo
 * 1 vez a cada 10 s por referência. Sem `paymentId` (a resposta do MP à criação não
 * foi gravada), os pagamentos são buscados no MP pela referência e aplicados um a um,
 * por estado de cobrança (os aprovados, os que ainda podem cobrar, os que não cobram);
 * depois de uma falha, só os aprovados. Busca vazia depois da espera do servidor
 * (`PREVIOUS_ATTEMPT_GRACE_MS`) fecha a tentativa como não cobrada, com o motivo próprio
 * (`sem_cobranca`, nunca "recusado") e o alerta. O Pix lido fica junto da última leitura (QR e
 * validade, que só o MP tem) até a próxima.
 */

/**
 * "Não sei": o Pix pendente cuja leitura no MP falhou ou ainda está no ar. A rota responde 503, e
 * a tela segue conferindo; "aguardando" no fim da folga viraria "venceu" para quem pagou (P-2487).
 */
export const MP_UNANSWERED = 'mp_sem_resposta'

/** Espera pelo webhook antes de ler o MP, e intervalo mínimo entre leituras. */
const READ_INTERVAL_MS = 10_000
/**
 * A leitura ainda no ar segura a vez até acabar, até o teto da rota (`maxDuration`, 120 s): outra
 * leitura não começa junto, e uma que nunca acabe não prende o "não sei".
 */
const READING_MAX_MS = 120_000

/**
 * As tentativas pagas sem o pedido que este servidor já pôs no log: a tela aberta pergunta a cada
 * poucos segundos, e o mesmo erro se repetiria a cada resposta.
 */
const loggedWithoutOrder = new Set<number>()

/** O QR lido no MP: o código, a imagem e a validade (o resto vem da tentativa). */
type PixRead = Pick<NonNullable<CheckoutStatus['pix']>, 'qrCode' | 'qrCodeBase64' | 'expiresAt'>

/**
 * `generating`: o que a última leitura do MP disse do Pix sendo gerado (P-1106); sem leitura, ou
 * com ela falhando, `undefined` (vale o que a tentativa tem gravado). `uncertain`: o Pix que o MP
 * leu em análise (`em_analise`) ou numa situação que a loja não conhece (`conferindo`): pode ser
 * pago, e nunca vira "venceu" nem um código para pagar (`src/lib/checkout/notCharging.ts`).
 */
type LastRead = {
  at: number
  pix?: PixRead
  expired?: boolean
  generating?: boolean
  uncertain?: 'em_analise' | 'conferindo'
  /** A leitura falhou: do Pix pendente, nada se sabe até a próxima (`MP_UNANSWERED`). */
  failed?: true
  /** A leitura ainda no ar: as outras consultas também não sabem nada (`MP_UNANSWERED`). */
  reading?: true
}

export type StatusDeps = { gateway: () => MercadoPagoGateway; now: () => number }

/**
 * Leitor do estado com a sua própria janela de leituras (memória do processo).
 * Só para a dona: `customerID` é a conta logada, e a tentativa que não existe ou é de outra conta
 * devolve `null` (D-0093), sem ler o MP. O Pix pendente com a leitura falhando: `MP_UNANSWERED`.
 */
export function checkoutStatusReader({ gateway, now }: StatusDeps) {
  const lastRead = new Map<string, LastRead>()
  return async (
    payload: Payload,
    reference: string,
    customerID: number,
  ): Promise<CheckoutStatus | typeof MP_UNANSWERED | null> => {
    let tx = await findAttempt(payload, reference, customerID)
    if (!tx) return null
    const at = now()
    // Leituras com mais de 10 s não seguram nada: saem (o mapa não cresce sem fim). A que ainda
    // está no ar fica até acabar: sem ela, outra leitura começaria junto.
    for (const [ref, last] of lastRead) {
      if (at - last.at >= (last.reading ? READING_MAX_MS : READ_INTERVAL_MS)) lastRead.delete(ref)
    }

    const paymentId = tx.mercadopago?.paymentId
    /** A leitura desta consulta: a resposta é a dela, qualquer que seja a do mapa depois. */
    let own: LastRead | undefined
    if (
      tx.status === 'pending' &&
      at - Date.parse(tx.createdAt) > READ_INTERVAL_MS &&
      !lastRead.has(reference)
    ) {
      // Marca antes de ler: outra consulta ao mesmo tempo não lê de novo.
      const last: LastRead = (own = { at, reading: true })
      lastRead.set(reference, last)
      // O que o log da falha diz: o MP não respondeu, ou respondeu e a loja falhou ao aplicar (ou
      // depois de aplicar) o que leu.
      let applying = false
      // Pedido novo (a fila cancela os outros Pix do carrinho) ou aviso ao dono, também o da
      // contestação de outro pagamento que a busca achou (`concludeHeld`, P-2096): a fila é adiantada
      // depois da resposta, uma vez, também quando algo falha depois de pôr o trabalho nela.
      let req: PayloadRequest | undefined
      try {
        const mp = gateway()
        const localReq = (req = await createLocalReq({ context: sourceContext('estado') }, payload))
        const settle = async (payment: PaymentResponse) => {
          applying = true
          await settlePayment(localReq, payment)
        }
        if (paymentId) {
          const payment = await mp.getPayment(paymentId)
          await settle(payment)
          // O id gravado com o pagamento de outra referência: nada se sabe deste Pix.
          if (sameReference(tx, payment)) Object.assign(last, pixOf(tx, payment, at))
          else last.failed = true
        } else {
          // Sem resposta do MP gravada: busca pela referência e aplica o que achar
          // (`settleByReference`); nada depois da espera fecha como não cobrada.
          await settleByReference(localReq, mp, tx, { now: at, via: 'estado da compra', settle })
        }
        tx = (await findAttempt(payload, reference, customerID)) ?? tx
      } catch (error) {
        // MP fora, sem Access Token, ou a loja não aplicou o que leu: vale o que o banco tem, e o
        // Pix com o id gravado (também o que esta leitura gravou) fica sem resposta até a próxima
        // (`statusOf`). Só o nome e o código do erro no log.
        last.failed = true
        payload.logger.error({
          msg: applying
            ? 'Estado da compra: falha ao aplicar o pagamento lido no Mercado Pago'
            : 'Estado da compra: falha ao ler o pagamento no Mercado Pago',
          transactionID: tx.id,
          ...safeErrorFields(error),
        })
        // A tentativa como ficou (o id que esta leitura gravou); com o banco fora, a lida antes.
        tx = (await findAttempt(payload, reference, customerID).catch(() => undefined)) ?? tx
      } finally {
        delete last.reading
        if (req && queuedPaymentWork(req)) kickPaymentQueue(payload)
      }
    }
    return statusOf(payload, tx, own ?? lastRead.get(reference))
  }
}

async function findAttempt(
  payload: Payload,
  reference: string,
  customerID: number,
): Promise<Transaction | undefined> {
  const { docs } = await payload.find({
    collection: 'transactions',
    depth: 0,
    limit: 1,
    pagination: false,
    where: {
      and: [
        { 'mercadopago.reference': { equals: reference } },
        { customer: { equals: customerID } },
      ],
    },
    overrideAccess: true,
  })
  return docs[0]
}

/** Pix ainda pendente no MP: o QR e a validade, ou só "vencido"; ou ainda sendo gerado. */
function pixOf(tx: Transaction, payment: PaymentResponse, at: number): Omit<LastRead, 'at'> {
  if (pixAwaitingCode(payment, tx.mercadopago)) return { generating: true }
  // A order do Pix pode vir sem o meio (P-1106): vale o gravado na tentativa, como na liquidação.
  const pix = (payment.payment_method_id ?? tx.mercadopago?.paymentMethodId) === 'pix'
  if (pix && payment.status === 'in_process') {
    return { generating: false, uncertain: 'em_analise' }
  }
  if (pix && !KNOWN_STATUSES.has(payment.status ?? '')) {
    return { generating: false, uncertain: 'conferindo' }
  }
  if (payment.status !== 'pending' || !pix) {
    return { generating: false }
  }
  if (pixExpired(payment, at)) return { generating: false, expired: true }
  const qr = payment.point_of_interaction?.transaction_data
  if (!qr?.qr_code || !qr.qr_code_base64 || !payment.date_of_expiration) {
    return { generating: false }
  }
  return {
    generating: false,
    pix: {
      qrCode: qr.qr_code,
      qrCodeBase64: qr.qr_code_base64,
      expiresAt: payment.date_of_expiration,
    },
  }
}

/**
 * O primeiro nome de quem recebe a entrega; sem ele gravado, o de quem comprou (a regra do resumo
 * da Entrega, `DeliveryRecap`). Só o primeiro nome (decisão B do dono, 07/12/2026).
 */
function recipientFirstName(
  delivery: { recipient?: string | null } | null | undefined,
  contact: { name?: string | null } | null | undefined,
): string | undefined {
  const name = delivery?.recipient?.trim() || contact?.name?.trim()
  return name?.split(/\s+/)[0]
}

/**
 * O Pix pendente da Confirmação: o QR, o valor da tentativa e, para o cliente saber de qual
 * compra é, só o primeiro nome de quem recebe e a cidade/UF da entrega, a mesma regra do resumo
 * pago (decisão B do dono, 07/12/2026).
 */
function pendingPixOf(
  tx: Transaction,
  totalCents: number,
  read: PixRead,
): NonNullable<CheckoutStatus['pix']> {
  const primeiroNome = recipientFirstName(tx.delivery, tx.contact)
  const { city, state } = tx.delivery ?? {}
  return {
    ...read,
    totalCents,
    ...(primeiroNome && city && state ? { primeiroNome, cidade: city, uf: state } : {}),
  }
}

/** O carrinho da tentativa já foi comprado (`purchasedAt`). Sem carrinho: não. */
async function txCartPurchased(payload: Payload, tx: Transaction): Promise<boolean> {
  const cartID = idOf(tx.cart)
  return cartID !== undefined && (await cartPurchased(payload, cartID))
}

async function statusOf(
  payload: Payload,
  tx: Transaction,
  last: LastRead | undefined,
): Promise<CheckoutStatus | typeof MP_UNANSWERED> {
  // O `status_detail` cru fica no servidor: a resposta leva só o estado e, na recusa, a
  // categoria do motivo (P-1132).
  const statusDetail = tx.mercadopago?.statusDetail
  const status = (estado: CheckoutStatus['estado']): CheckoutStatus => ({ estado })
  // O MP aprovou e a loja não criou pedido (tentativa encerrada antes, ou valor diferente;
  // P-1129): o dinheiro entrou e o dono confere. A tela segue em "conferindo", nunca "vencido",
  // "cancelado", "recusado" nem um QR para pagar de novo (D-0045).
  // Nunca "o número do pedido aparece aqui": não aparece sozinho (item 2.2 da auditoria).
  // Reembolsada inteira, com ou sem marca, a cliente já pode comprar (`isReleasedMoney`).
  if (statusDetail === REFUNDED_DETAIL && tx.status !== 'succeeded') return status('devolvido')
  if (isUnsettledMoney(tx)) return status('conferindo')
  switch (tx.status) {
    case 'succeeded': {
      const orderID = idOf(tx.order)
      // O pedido da tentativa da dona (a consulta já filtrou a conta), e só o que o resumo e a
      // situação leem: nunca o CPF nem o resto do contato.
      const order =
        orderID === undefined
          ? null
          : await payload.findByID({
              collection: 'orders',
              id: orderID,
              depth: 0,
              disableErrors: true,
              overrideAccess: true,
              select: ORDER_FIELDS,
            })
      if (!order) {
        // O dinheiro entrou, e o pedido não existe mais: apagado do banco, a ligação some junto (a
        // falha do banco sobe, e a rota responde 503). A tela segue esperando, e o log diz qual
        // tentativa, uma vez.
        if (!loggedWithoutOrder.has(tx.id)) {
          loggedWithoutOrder.add(tx.id)
          payload.logger.error({
            msg: 'Estado da compra: tentativa paga sem o pedido',
            transactionID: tx.id,
            ...(orderID !== undefined ? { orderID } : {}),
          })
        }
        return status('aguardando')
      }
      // Defesa: a compra de outra conta, ou de uma apagada, nunca aparece.
      const owner = idOf(order.customer)
      if (owner !== idOf(tx.customer)) return status('conferindo')
      // A situação de Meus pedidos, numa regra só (`orderSituation`): o devolvido inteiro é a tela
      // "Pagamento devolvido", e o cancelado, "Pagamento cancelado"; o resto dos problemas, o
      // pedido sem a promessa da chegada. Com o código: o carrinho dele foi comprado, e a tela
      // leva ao pedido, nunca ao Pagamento.
      const situation = orderSituation(order).key
      if (situation === 'refunded') return { ...status('devolvido'), pedido: orderRefOf(order) }
      if (situation === 'cancelled') return { ...status('cancelado'), pedido: orderRefOf(order) }
      const situacao = promisesArrival(situation) ? null : CONFIRMATION_SITUATION[situation]
      const resumo = await summaryOf(payload, tx, order)
      return {
        ...status('pago'),
        pedido: orderRefOf(order),
        ...(situacao ? { situacao } : {}),
        ...(resumo ? { resumo } : {}),
      }
    }
    case 'pending': {
      // Cartão enviado ao MP: aprovado espera o pedido, e o desafio do 3DS espera a cliente
      // (D-0039); o resto está em análise lá.
      if (tx.mercadopago?.paymentId && tx.mercadopago.paymentMethodId !== 'pix') {
        return status(
          statusDetail === 'accredited' || statusDetail === 'pending_challenge'
            ? 'aguardando'
            : 'em_analise',
        )
      }
      // O Pix com a leitura falhando ou ainda no ar: nem "aguardando", nem "gerando" (a tela
      // venceria o código). Sem o id, nenhum código foi à tela: vale o banco.
      if (tx.mercadopago?.paymentId && (last?.failed || last?.reading)) return MP_UNANSWERED
      if (last?.expired) return status('expirado')
      // O Pix criado sem código (P-1106): gravado assim pela criação e, se já lido, ainda sendo
      // gerado no MP (a leitura em análise, não). O código chega no `aguardando` com o `pix`.
      if (
        tx.mercadopago?.paymentMethodId === 'pix' &&
        tx.mercadopago.statusDetail === 'in_process' &&
        last?.generating !== false
      ) {
        return status('gerando')
      }
      if (last?.uncertain) return status(last.uncertain)
      // Sem o valor gravado, nenhum QR: a tela nunca mostra um Pix sem dizer quanto ele cobra.
      if (!last?.pix || !tx.amount) return status('aguardando')
      // O carrinho já comprado por outra tentativa: nenhum QR (ninguém paga duas vezes); a fila
      // cancela este Pix (P-1106: o código pode chegar depois da compra).
      if (await txCartPurchased(payload, tx)) return status('conferindo')
      // Outra tentativa do carrinho com dinheiro recebido sem pedido: nenhum QR (`moneyOnHold`).
      const cartID = idOf(tx.cart)
      if (cartID !== undefined && (await moneyOnHold(payload, cartID, tx.id))) {
        return status('conferindo')
      }
      return { ...status('aguardando'), pix: pendingPixOf(tx, tx.amount, last.pix) }
    }
    case 'processing':
      return status('aguardando')
    case 'failed': {
      // Fechada porque o MP não tinha nada dela: não é recusa (decisão do dono, 07/12/2026).
      // O código interno fica no banco e no log; a resposta pública leva só o estado.
      if (statusDetail === NOT_FOUND_IN_MP) return { estado: 'sem_cobranca' }
      // A forma da tentativa recusada: a Confirmação só mostra o motivo do cartão ao cartão.
      const method = tx.mercadopago?.paymentMethodId
      return {
        ...status('recusado'),
        // Sem o motivo gravado (o MP recusou a criação), sem categoria: a Confirmação mostra o
        // texto geral, como antes da P-1132.
        ...(statusDetail ? { recusa: refusalKindOf(statusDetail) } : {}),
        ...(method ? { forma: method === 'pix' ? ('pix' as const) : ('card' as const) } : {}),
      }
    }
    case 'expired':
      return closedPix(payload, tx, status('expirado'))
    case 'cancelled':
      return closedPix(payload, tx, status('cancelado'))
    case 'refunded':
      return status('cancelado')
  }
}

/**
 * O Pix fechado (cancelado ou vencido) num carrinho que outra tentativa da mesma conta comprou: a
 * referência da compra vai junto (`compra`), e a tela abre a Confirmação dela em vez de "Gere um
 * novo para pagar". A compra de outra conta não aparece (D-0093).
 */
async function closedPix(
  payload: Payload,
  tx: Transaction,
  closed: CheckoutStatus,
): Promise<CheckoutStatus> {
  const cartID = idOf(tx.cart)
  const customerID = idOf(tx.customer)
  if (tx.mercadopago?.paymentMethodId !== 'pix' || cartID === undefined || !customerID) {
    return closed
  }
  if (!(await cartPurchased(payload, cartID))) return closed
  const compra = await purchaseReference(payload, cartID, customerID)
  return compra && compra !== tx.mercadopago.reference ? { ...closed, compra } : closed
}

/** O que o estado lê do pedido: o resumo, a situação (as marcas) e a dona. */
const ORDER_FIELDS = {
  code: true,
  customer: true,
  createdAt: true,
  amount: true,
  items: ORDER_ITEM_FIELDS,
  shipping: { service: true, cents: true, minDays: true, maxDays: true },
  delivery: { city: true, state: true, recipient: true },
  contact: { name: true },
  status: true,
  stockIssue: true,
  paymentIssue: true,
  withdrawalRequestedAt: true,
  fraudAlertAt: true,
  fraudReleasedAt: true,
} as const

/** O pedido como `ORDER_FIELDS` o lê: um campo novo na leitura entra no tipo junto. */
type StatusOrder = Pick<Order, 'id' | keyof typeof ORDER_FIELDS>

/**
 * A situação do pedido com problema que a Confirmação diz (o `situacao` do `pago`, sem a data de
 * chegada), de cada uma de Meus pedidos. O pedido que segue normal não tem (`promisesArrival`), e o
 * devolvido inteiro e o cancelado viram `devolvido` e `cancelado`. Com a desistência pedida, o
 * pedido não vai mais chegar: fica como o contestado.
 */
const CONFIRMATION_SITUATION: Record<
  Exclude<SituationKey, ArrivingKey | 'refunded' | 'cancelled'>,
  CheckoutSituation
> = {
  partiallyRefunded: 'devolvido_em_parte',
  chargedBack: 'contestado',
  inReview: 'em_analise',
  withdrawalRequested: 'desistencia',
}

/**
 * Quanto a resposta do pago espera as fotos do resumo: são um bloco opcional, e a leitura que não
 * volta (o banco preso) seguraria a resposta inteira até o prazo da tela. Folga para a leitura
 * normal, de milissegundos.
 */
const SUMMARY_PHOTOS_WAIT_MS = 2_000

/**
 * As fotos e os desenhos de agora dos itens do pedido (`orderItemsOf`), ou `null`: a leitura
 * falhou ou passou do prazo (`SUMMARY_PHOTOS_WAIT_MS`), e o log diz qual pedido.
 */
async function photosOf(
  payload: Payload,
  order: StatusOrder,
): Promise<Awaited<ReturnType<typeof orderItemsOf>> | null> {
  const read = safely(
    'fotos da Confirmação',
    () => orderItemsOf(payload, order.items ?? []),
    (msg, fields) => payload.logger.error({ msg, orderID: order.id, ...fields }),
  )
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), SUMMARY_PHOTOS_WAIT_MS)
  })
  const photos = await Promise.race([read, late]).finally(() => clearTimeout(timer))
  if (photos !== 'late') return photos
  payload.logger.warn({
    msg: 'Estado da compra: as fotos do resumo passaram do prazo, resumo sem elas',
    orderID: order.id,
  })
  return null
}

/**
 * Resumo do pedido pago: itens (com a variação gravada e a foto do produto de agora, como a tela
 * do pedido), subtotal, frete, desconto e total da compra (`orderAmountsOf`, a mesma regra de Meus
 * pedidos), os juros do parcelamento e o total pago com eles (`paidTotalOf`, pelo total pago
 * gravado na tentativa, como a tela do pedido), forma e parcelas, o serviço de entrega, o primeiro
 * nome de quem recebe, cidade/UF, prazo e o "chega até" (`orderDeliveryOf`). Se o valor pago passa
 * de itens + frete, o desconto fica 0 e o pedido vai ao log. Pedido sem entrega, frete ou contato
 * (anterior ao checkout), sem itens ou com item sem título ou preço gravado → sem resumo (o pedido
 * vai ao log, só com o id). A foto que não pôde ser lida a tempo sai, e o resumo segue sem ela.
 */
async function summaryOf(
  payload: Payload,
  tx: Transaction,
  order: StatusOrder,
): Promise<CheckoutStatus['resumo']> {
  const { contact, delivery } = order
  const primeiroNome = recipientFirstName(delivery, contact)
  const days = orderDeliveryOf(order)
  const amounts = orderAmountsOf(order)
  if (!primeiroNome || !delivery?.city || !delivery.state || !days) {
    payload.logger.warn({
      msg: 'Estado da compra: pedido sem o nome, a cidade, a UF ou o prazo da entrega, resumo não mostrado',
      orderID: order.id,
    })
    return undefined
  }
  if (!amounts.ok) {
    payload.logger.warn({
      msg:
        amounts.reason === 'badItems'
          ? 'Estado da compra: pedido sem itens ou com item sem título ou preço gravado, resumo não mostrado'
          : 'Estado da compra: pedido sem o valor do frete ou o total gravado, resumo não mostrado',
      orderID: order.id,
    })
    return undefined
  }
  const { itens, freteCents, descontoCents, totalCents, overpaid } = amounts.value
  if (overpaid) {
    payload.logger.warn({
      msg: 'Estado da compra: o valor pago passa dos itens mais o frete do pedido',
      orderID: order.id,
    })
  }
  const paid = paidTotalOf(totalCents, tx.mercadopago?.paidAmount ?? null)
  const forma = tx.mercadopago?.paymentMethodId === 'pix' ? 'pix' : 'card'
  const parcelas = tx.mercadopago?.installments
  const servico = order.shipping?.service
  // O mesmo retrato de `orderAmountsOf` (as linhas na ordem gravada), com a foto de agora.
  const photos = await photosOf(payload, order)
  return {
    itens: itens.map((item, index) => {
      const photo = photos?.[index]
      return {
        ...item,
        ...(photo?.photo ? { foto: photo.photo } : {}),
        ...(photo?.categoryIcon ? { icone: photo.categoryIcon } : {}),
      }
    }),
    subtotalCents: amounts.value.itensCents,
    freteCents,
    descontoCents,
    jurosCents: paid.jurosCents,
    totalCents: paid.totalCents,
    forma,
    ...(forma === 'card' && typeof parcelas === 'number' && parcelas > 1 ? { parcelas } : {}),
    ...(servico ? { servico } : {}),
    primeiroNome,
    cidade: delivery.city,
    uf: delivery.state,
    ...days,
  }
}
