import {
  contactSchema,
  deliverySchema,
  knownFields,
  NOT_YOURS_CART,
  type CheckoutAttempt,
  type CheckoutContact,
  type CheckoutDelivery,
  type CheckoutPrevious,
  isCheckoutSituation,
  type CheckoutStatus,
} from '@/lib/checkout/contract'
import { isRefusalKind, type RefusalKind } from '@/lib/checkout/cardMessages'
import { challengeUrl } from '@/lib/checkout/challenge'
import {
  CHECKOUT_READ_WAIT_MS,
  OPEN_PIX_WAIT_MS,
  PAYMENT_DEADLINE_MS,
} from '@/lib/checkout/deadline'
import { NO_CLIENT_IP, TOO_MANY_REQUESTS } from '@/lib/rateLimit/messages'
import { isShippingService, type ShippingServiceKey } from '@/lib/shipping/services'
import { isIconName } from '@/components/ui/icon'
import type { StoreImageData } from '@/lib/imageUsages'

import { daysOf, type ShippingDays } from './paymentRefusal'

/**
 * Cliente do pagamento no navegador (spec do checkout, Servidor 3, 7, 8 e 10): as
 * chamadas das telas ao servidor. Lê sempre o corpo da resposta (o initiate do
 * plugin responde 200 também no erro esperado) e devolve um resultado tipado; nada
 * vai a log. Texto ao cliente só em pt-BR: a `message` de um corpo com `error: true`
 * (as do servidor) ou um dos textos daqui, nunca a mensagem em inglês do plugin.
 *
 * Abortar (`signal`): não vira resultado. O `AbortError` do `fetch` é propagado e a
 * tela, que abortou, o ignora; qualquer outra falha vira o resultado de erro.
 */

const GENERIC = 'Não foi possível iniciar o pagamento. Tente de novo.'
const OFFLINE = 'Sem conexão. Confira a internet e tente de novo.'

/** O Pix na tela; `totalCents`, o valor que ele cobra (o nome do QR, conferido com o total). */
/**
 * `expiresAt` no relógio do aparelho (os relógios da tela contam por ele); `serverExpiresAt`, a
 * validade como o servidor a deu, só quando os relógios diferem: a hora que o "Vale até" diz.
 */
type Pix = {
  qrCode: string
  qrCodeBase64: string
  expiresAt: string
  totalCents: number
  serverExpiresAt?: string
}

/** Pagamento escolhido: Pix ou o token do cartão (número, validade e CVV nunca passam por aqui). */
type PaymentChoice =
  | { method: 'pix' }
  | {
      method: 'card'
      token: string
      paymentMethodID: string
      installments: number
      /** CPF do dono do cartão (pode não ser o comprador). */
      holderCpf: string
    }

/** Corpo do `POST /api/payments/mercadopago/initiate` (o servidor confere tudo de novo). */
export type InitiateInput = {
  cartID: number
  /**
   * Carrinho de convidado; o de conta vai sem (`null`). O pagamento é só da conta: quem não
   * entrou é recusado pela guarda do `initiate`, antes de o corpo ser lido. O segredo só deixa o
   * plugin achar o carrinho de convidado de quem entrou, para a recusa do adaptador chegar com o
   * texto certo ("Este carrinho não é o da sua conta…", D-0051), e não com o erro genérico do
   * plugin. As rotas da loja não o recebem (P-1152).
   */
  secret: string | null
  currency: 'BRL'
  payment: PaymentChoice
  payer: { cpf: string }
  contact: CheckoutContact
  delivery: CheckoutDelivery
  /**
   * Frete que a tela mostra; o servidor recota (409 `frete_mudou` se o preço mudou, o prazo
   * máximo cresceu ou o "chega até" ficou para depois). O prazo e a data só servem para essa
   * comparação.
   */
  shipping: {
    service: ShippingServiceKey
    seenCents: number
    seenMaxDays: number
    seenChegaAte: string
  }
  /** Total dos produtos que a tela mostra, sem o desconto do Pix (409 `total_mudou` se mudou). */
  seenProductsCents: number
  deviceId?: string
  turnstileToken: string
  /** O código deste clique (`crypto.randomUUID`): o "Conferir" pergunta por ele. */
  click: string
}

export type InitiateOutcome =
  | {
      ok: true
      /** Referência da tentativa: a Confirmação consulta o estado da compra por ela. */
      reference: string
      status: string
      /** Recusado: a categoria do motivo (P-1132). */
      recusa?: RefusalKind
      /** Esta recusa atingiu o teto e pausou o cartão (D-0044): só Pix por um tempo. */
      cardPaused?: true
      /**
       * O banco pede a confirmação da compra (3DS, D-0039): a página do desafio, só se for uma
       * página https do Mercado Pago (`challengeUrl`).
       */
      challengeUrl?: string
      /**
       * O desafio do 3DS sem uma página que a tela possa abrir (o servidor o manda sem URL, ou
       * com uma que não passa em `challengeUrl`): ninguém o conclui, nada a esperar (P-1190).
       */
      challengeMissing?: true
      pix?: Pix & { ticketUrl?: string }
      /**
       * O Pix criado sem código ainda (`pixGerando`, P-1106): sem `pix`; o código vem pelo estado
       * da compra (`gerando` → `aguardando` com o `pix`).
       */
      pixGenerating?: true
      /** O prazo gravado no Pix gerado (o da recotação do servidor), quando vem inteiro. */
      days?: ShippingDays
    }
  | {
      ok: false
      /** HTTP do erro (o `status` do corpo, quando há); 0 = sem conexão. */
      status: number
      message: string
      code?: string
      details?: Record<string, unknown>
      /**
       * Resposta perdida: sem a resposta do servidor não se sabe se o pagamento foi criado
       * (rede caída, prazo de `PAYMENT_DEADLINE_MS` estourado, corpo que não é JSON, 5xx sem
       * a recusa do servidor, sucesso sem referência). A recusa do plugin antes do adaptador
       * (4xx sem `error`) e toda recusa do servidor (`error: true`) não são.
       */
      lost?: true
    }

export type CheckoutStatusResult =
  | { ok: true; status: CheckoutStatus }
  /** 400/404: referência inválida; outro (503, 0 = sem conexão): tentar de novo depois. */
  | { ok: false; httpStatus: number }

/** Corpo do `POST /checkout/tentativa` (o "Conferir"). */
export type CheckoutAttemptInput = {
  cartID: number
  click: string
}

/** Corpo do `POST /checkout/pix-aberto`: sem CPF nem e-mail (vale o da conta). */
export type OpenPixInput = {
  cartID: number
  contact: CheckoutContact
  delivery: CheckoutDelivery
  /**
   * Frete que a tela mostra: a rota não reabre um Pix que cobra outro, nem um que promete um
   * prazo máximo menor que o da tela (`seenMaxDays`); o que não bate, ela cancela.
   */
  shipping: { service: ShippingServiceKey; seenCents: number; seenMaxDays: number }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

/** Abaixo disto, a diferença entre os relógios não muda nada (a folga do servidor é de 2 min). */
const CLOCK_SKEW_MIN_MS = 60_000
/** Uma diferença nova a menos disto da última medida é a mesma (o corte no segundo e a rede). */
const CLOCK_SKEW_STABLE_MS = 45_000
/** A última diferença medida, em minutos inteiros (`clockSkewOf`). */
let measuredSkew = 0

/**
 * Quanto o relógio do aparelho está à frente do servidor (ms; negativo, atrás), pela hora da
 * resposta (`Date`, que o servidor põe em toda resposta), em minutos inteiros; 0 sem ela, com ela
 * torta ou com menos de 1 min de diferença. A validade do Pix vem no relógio do servidor, e a
 * tela conta pelo do aparelho: adiantado 1 h, o código nasceria vencido.
 */
const clockSkewOf = (response: Response): number => {
  const server = Date.parse(response.headers.get('Date') ?? '')
  if (Number.isNaN(server)) return 0
  const skew = Date.now() - server
  // A hora vem cortada no segundo e soma a demora da rede: perto da metade de um minuto, uma
  // consulta arredondaria para cima e a outra para baixo, e a validade trocaria na tela.
  if (Math.abs(skew - measuredSkew) < CLOCK_SKEW_STABLE_MS) return measuredSkew
  measuredSkew = Math.abs(skew) < CLOCK_SKEW_MIN_MS ? 0 : Math.round(skew / 60_000) * 60_000
  return measuredSkew
}

/**
 * O Pix da resposta, sempre com o valor que ele cobra: sem ele, nenhum Pix (nunca um QR sem
 * dizer quanto cobra; decisão B do dono, 07/12/2026). A validade passa ao relógio do aparelho
 * (`skew`, `clockSkewOf`).
 */
function readPix(value: unknown, skew: number): Pix | undefined {
  if (!isObject(value)) return undefined
  const { qrCode, qrCodeBase64, expiresAt, totalCents } = value
  if (!isText(qrCode) || !isText(qrCodeBase64) || !isText(expiresAt)) return undefined
  if (!isCount(totalCents, 1)) return undefined
  const at = Date.parse(expiresAt)
  if (skew === 0 || Number.isNaN(at)) return { qrCode, qrCodeBase64, expiresAt, totalCents }
  const local = new Date(at + skew).toISOString()
  return { qrCode, qrCodeBase64, expiresAt: local, totalCents, serverExpiresAt: expiresAt }
}

/**
 * O Pix pendente do estado (Confirmação): o QR com o valor (`readPix`); o primeiro nome e a
 * cidade/UF só os três juntos.
 */
function readStatusPix(value: unknown, skew: number): CheckoutStatus['pix'] {
  const pix = readPix(value, skew)
  if (!pix || !isObject(value)) return undefined
  const { primeiroNome, cidade, uf } = value
  return {
    ...pix,
    ...(isText(primeiroNome) && isText(cidade) && isText(uf) ? { primeiroNome, cidade, uf } : {}),
  }
}

/** Só os campos do contrato da forma escolhida (o que vier junto, como o emissor do Brick, fica). */
const paymentOf = (payment: PaymentChoice): PaymentChoice =>
  payment.method === 'pix'
    ? { method: 'pix' }
    : {
        method: 'card',
        token: payment.token,
        paymentMethodID: payment.paymentMethodID,
        installments: payment.installments,
        holderCpf: payment.holderCpf,
      }

/** Corpo em JSON, ou `undefined` se não for JSON. */
const readJson = (response: Response): Promise<unknown> => response.json().catch(() => undefined)

/**
 * O prazo de uma consulta: o `signal` que o `fetch` usa aborta no prazo ou quando quem
 * chama aborta. Só o de quem chama lança o `AbortError` (`signal?.aborted`); o prazo vira o
 * "não se sabe" de cada consulta. `AbortController` com `setTimeout`, não `AbortSignal.any` nem
 * `AbortSignal.timeout`: aparelho velho (`.claude/rules/codigo.md`).
 */
function readDeadline(ms: number, signal?: AbortSignal): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  // Abortada por quem chama, o prazo não fica rodando (nem se o `fetch` demora a desistir).
  const follow = () => {
    clearTimeout(timer)
    controller.abort(signal?.reason)
  }
  if (signal?.aborted) follow()
  else signal?.addEventListener('abort', follow, { once: true })
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', follow)
    },
  }
}

/**
 * Inicia o pagamento. Nunca lança: rede, plugin, servidor e o prazo da resposta
 * (`PAYMENT_DEADLINE_MS`, que vale até o corpo chegar; o servidor não cria a tentativa depois
 * de `ATTEMPT_CUTOFF_MS`) viram `InitiateOutcome`.
 */
export async function initiateCheckoutPayment(input: InitiateInput): Promise<InitiateOutcome> {
  // Só os campos do contrato, no nível de cima e dentro de cada objeto: o que vier junto
  // neles não vai ao servidor (o CPF do comprador, só em `payer.cpf`).
  const body = {
    cartID: input.cartID,
    secret: input.secret,
    currency: input.currency,
    payment: paymentOf(input.payment),
    payer: { cpf: input.payer.cpf },
    contact: knownFields(contactSchema, input.contact),
    delivery: knownFields(deliverySchema, input.delivery),
    shipping: {
      service: input.shipping.service,
      seenCents: input.shipping.seenCents,
      seenMaxDays: input.shipping.seenMaxDays,
      seenChegaAte: input.shipping.seenChegaAte,
    },
    seenProductsCents: input.seenProductsCents,
    deviceId: input.deviceId,
    turnstileToken: input.turnstileToken,
    click: input.click,
  }
  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), PAYMENT_DEADLINE_MS)
  let response: Response
  let data: unknown
  try {
    // `credentials` como o provider do plugin nas chamadas à API dele.
    response = await fetch('/api/payments/mercadopago/initiate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal,
    })
    data = await readJson(response)
  } catch {
    const message = controller.signal.aborted ? GENERIC : OFFLINE
    return { ok: false, status: 0, message, lost: true }
  } finally {
    clearTimeout(deadline)
  }
  // O corpo cortado pelo prazo também é falta de resposta.
  if (controller.signal.aborted) return { ok: false, status: 0, message: GENERIC, lost: true }
  const failed = { ok: false as const, status: response.status, message: GENERIC }
  const lost = { ...failed, lost: true as const }
  // Sem JSON: 4xx é a página de erro de quem barrou o pedido antes do servidor (proxy, WAF):
  // nada cobrado. 5xx ou 200 sem corpo legível: não se sabe.
  if (!isObject(data)) return response.ok || response.status >= 500 ? lost : failed

  if (data.error === true) {
    const { status, message, code, details } = data
    return {
      ok: false,
      status: typeof status === 'number' ? status : response.status,
      message: isText(message) ? message : GENERIC,
      ...(isText(code) ? { code } : {}),
      ...(isObject(details) ? { details } : {}),
    }
  }
  // 4xx sem `error`: o plugin recusou antes do adaptador (nada cobrado); 5xx: não se sabe. O 404
  // é o carrinho que o plugin não acha para a conta (o de outra conta, que a tela ainda mostra).
  if (response.status === 404) return { ...failed, message: NOT_YOURS_CART, code: 'conta' }
  if (!response.ok) return response.status >= 500 ? lost : failed
  // Sem referência não há como seguir para a Confirmação: é erro, nunca sucesso.
  const { reference, status, recusa } = data
  if (!isText(reference) || !isText(status)) return lost
  const pix = readPix(data.pix, clockSkewOf(response))
  const ticketUrl =
    isObject(data.pix) && isText(data.pix.ticketUrl) ? data.pix.ticketUrl : undefined
  const challenge = isObject(data.desafio) ? challengeUrl(data.desafio.url) : undefined
  const challengeMissing = isObject(data.desafio) && !challenge
  const generating = !pix && data.pixGerando === true
  return {
    ok: true,
    reference,
    status,
    ...(isRefusalKind(recusa) ? { recusa } : {}),
    ...(data.cartaoPausado === true ? { cardPaused: true as const } : {}),
    ...(challenge ? { challengeUrl: challenge } : {}),
    ...(challengeMissing ? { challengeMissing: true as const } : {}),
    ...(pix ? { pix: { ...pix, ...(ticketUrl ? { ticketUrl } : {}) } } : {}),
    ...(generating ? { pixGenerating: true as const } : {}),
    ...(pix || generating ? daysOf(isObject(data.days) ? data.days : undefined) : {}),
  }
}

/** Inteiro de `min` para cima (centavos, quantidade, dias). */
const isCount = (value: unknown, min: number): value is number =>
  Number.isSafeInteger(value) && (value as number) >= min

type Summary = NonNullable<CheckoutStatus['resumo']>

/** Um dia `YYYY-MM-DD` (o "chega até"). */
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A foto do item: só a do Cloudinary, com o texto alternativo (`photoOf`); torta → `undefined`. */
function readPhoto(value: unknown): StoreImageData | undefined {
  if (!isObject(value) || !isText(value.publicId) || typeof value.alt !== 'string') return undefined
  return { publicId: value.publicId, alt: value.alt }
}

/** O resumo do pedido pago, só com os campos e tipos do contrato; qualquer um torto → `undefined`. */
function readSummary(value: unknown): Summary | undefined {
  if (!isObject(value) || !Array.isArray(value.itens)) return undefined
  const itens: Summary['itens'] = []
  for (const item of value.itens as unknown[]) {
    if (!isObject(item)) return undefined
    const { title, variante, quantity, unitCents } = item
    if (typeof title !== 'string' || !isCount(quantity, 1) || !isCount(unitCents, 0)) {
      return undefined
    }
    // A variação, a foto e o desenho são opcionais: tortos, saem só eles (o item fica).
    const foto = readPhoto(item.foto)
    itens.push({
      title,
      ...(isText(variante) ? { variante } : {}),
      quantity,
      unitCents,
      ...(foto ? { foto } : {}),
      ...(isIconName(item.icone) ? { icone: item.icone } : {}),
    })
  }
  const { subtotalCents, freteCents, descontoCents, jurosCents, totalCents, forma } = value
  const { primeiroNome, cidade, uf, prazoMin, prazoMax, chegaAte, parcelas, servico } = value
  if (
    !isCount(subtotalCents, 0) ||
    !isCount(freteCents, 0) ||
    !isCount(descontoCents, 0) ||
    !isCount(jurosCents, 0) ||
    !isCount(totalCents, 0) ||
    (forma !== 'pix' && forma !== 'card') ||
    !isText(primeiroNome) ||
    !isText(cidade) ||
    !isText(uf) ||
    !isCount(prazoMin, 0) ||
    !isCount(prazoMax, 0) ||
    typeof chegaAte !== 'string' ||
    !DAY.test(chegaAte)
  ) {
    return undefined
  }
  return {
    itens,
    subtotalCents,
    freteCents,
    descontoCents,
    jurosCents,
    totalCents,
    forma,
    // As parcelas, só do cartão em 2x ou mais; o serviço, só um da loja: tortos, saem só eles.
    ...(forma === 'card' && isCount(parcelas, 2) ? { parcelas } : {}),
    ...(isShippingService(servico) ? { servico } : {}),
    primeiroNome,
    cidade,
    uf,
    prazoMin,
    prazoMax,
    chegaAte,
  }
}

const ESTADOS: readonly CheckoutStatus['estado'][] = [
  'aguardando',
  'pago',
  'em_analise',
  'recusado',
  'expirado',
  'cancelado',
  'devolvido',
  'sem_cobranca',
  'gerando',
  'conferindo',
]

/**
 * Estado da compra (`GET /checkout/estado?ref=`), conferido campo a campo: o que não
 * segue o contrato sai do resultado (o estado fica). Abortado: lança o `AbortError`.
 */
export async function fetchCheckoutStatus(
  ref: string,
  signal?: AbortSignal,
): Promise<CheckoutStatusResult> {
  const deadline = readDeadline(CHECKOUT_READ_WAIT_MS, signal)
  let response: Response
  let data: unknown
  try {
    // Só a conta dona da compra a lê (D-0093): o cookie vai junto, e só à própria loja.
    response = await fetch(`/checkout/estado?ref=${encodeURIComponent(ref)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: deadline.signal,
    })
    if (!response.ok) return { ok: false, httpStatus: response.status }
    data = await readJson(response)
  } catch (error) {
    if (signal?.aborted) throw error
    return { ok: false, httpStatus: 0 }
  } finally {
    deadline.done()
  }
  if (signal?.aborted) throw signal.reason
  // O corpo que o prazo cortou: sem resposta, como sem conexão.
  if (deadline.signal.aborted) return { ok: false, httpStatus: 0 }
  if (!isObject(data) || !isText(data.estado)) return { ok: false, httpStatus: response.status }
  // Um estado que esta tela não conhece (o servidor mais novo que ela) cai no caso mais seguro, o
  // "a loja ainda confere": a Confirmação, que segue conferindo; nunca "venceu".
  if (!ESTADOS.includes(data.estado as CheckoutStatus['estado'])) {
    return { ok: true, status: { estado: 'conferindo' } }
  }
  // Só o que passa no contrato: um campo torto sai sozinho (um `pix` vazio viraria QR vazio).
  const { pedido, recusa, forma, compra } = data
  const pix = readStatusPix(data.pix, clockSkewOf(response))
  const resumo = readSummary(data.resumo)
  // A compra da conta que pagou o carrinho: só no Pix encerrado, como o contrato diz.
  const closed = data.estado === 'cancelado' || data.estado === 'expirado'
  return {
    ok: true,
    status: {
      estado: data.estado as CheckoutStatus['estado'],
      ...(isText(pedido) ? { pedido } : {}),
      // A situação do pedido com problema, só no pago, como o contrato diz. A que esta tela não
      // conhece (servidor mais novo que ela) cai no caso mais seguro: a loja confere o pedido, sem
      // a promessa da chegada.
      ...(data.estado === 'pago' && data.situacao != null
        ? { situacao: isCheckoutSituation(data.situacao) ? data.situacao : 'em_analise' }
        : {}),
      ...(isRefusalKind(recusa) ? { recusa } : {}),
      ...(forma === 'pix' || forma === 'card' ? { forma } : {}),
      ...(pix ? { pix } : {}),
      ...(resumo ? { resumo } : {}),
      ...(closed && isText(compra) ? { compra } : {}),
      // A pausa do cartão, só na recusa dele, como o contrato diz.
      ...(data.estado === 'recusado' && forma === 'card' && data.cartaoPausado === true
        ? { cartaoPausado: true as const }
        : {}),
    },
  }
}

/** Quanto a tela espera a leitura da conta deste navegador. */
const SIGNED_IN_TIMEOUT_MS = 10_000

/**
 * Quem está logado neste navegador agora (`GET /api/users/me`): o id, `null` sem login, ou
 * `'unknown'` (erro, sem conexão, sem resposta no prazo, resposta torta). Outra aba pode ter
 * trocado a conta: a desta tela é a do `useAuth`, lida ao abrir.
 */
export async function fetchSignedInID(): Promise<number | null | 'unknown'> {
  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), SIGNED_IN_TIMEOUT_MS)
  try {
    const response = await fetch('/api/users/me', {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!response.ok) return 'unknown'
    const data = await readJson(response)
    if (!isObject(data) || !('user' in data)) return 'unknown'
    if (data.user === null) return null
    const id = isObject(data.user) ? data.user.id : undefined
    return typeof id === 'number' && Number.isSafeInteger(id) ? id : 'unknown'
  } catch {
    return 'unknown'
  } finally {
    clearTimeout(deadline)
  }
}

const ATTEMPT_STATES: readonly CheckoutAttempt['estado'][] = ['encontrada', 'comprado', 'nenhuma']

/**
 * A tentativa de um clique (`POST /checkout/tentativa`, o "Conferir"): `CheckoutAttempt`,
 * `'signedOut'` quando a conta saiu (401), ou `null` quando não se sabe (sem conexão, erro, resposta fora do contrato: a tela não conclui
 * nada).
 */
export async function fetchCheckoutAttempt(
  input: CheckoutAttemptInput,
): Promise<CheckoutAttempt | 'signedOut' | null> {
  const body = {
    cartID: input.cartID,
    click: input.click,
  }
  const deadline = readDeadline(CHECKOUT_READ_WAIT_MS)
  try {
    // Para o carrinho de conta a rota lê o login: o cookie, só da própria loja.
    const response = await fetch('/checkout/tentativa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: deadline.signal,
    })
    if (response.status === 401) return 'signedOut'
    if (!response.ok) return null
    const data = await readJson(response)
    if (!isObject(data) || !ATTEMPT_STATES.includes(data.estado as CheckoutAttempt['estado'])) {
      return null
    }
    if (data.estado === 'encontrada' || data.estado === 'comprado') {
      return isText(data.reference) ? { estado: data.estado, reference: data.reference } : null
    }
    return { estado: 'nenhuma' }
  } catch {
    return null
  } finally {
    deadline.done()
  }
}

const PREVIOUS_STATES: readonly CheckoutPrevious['estado'][] = ['comprado', 'conferindo', 'livre']

/**
 * O pagamento anterior (`POST /checkout/anterior`, P-1112), depois do 503 `conferindo_anterior`:
 * `CheckoutPrevious`, `'signedOut'` quando a conta saiu (401), ou `null` quando não se sabe (sem conexão, erro, limite, resposta fora do
 * contrato: a tela segue esperando). Só o carrinho vai no corpo. Abortado: lança o `AbortError`.
 */
export async function fetchPreviousAttempt(
  cartID: number,
  signal?: AbortSignal,
): Promise<CheckoutPrevious | 'signedOut' | null> {
  const deadline = readDeadline(CHECKOUT_READ_WAIT_MS, signal)
  try {
    // A rota lê o login (só a conta dona do carrinho): o cookie, só da própria loja.
    const response = await fetch('/checkout/anterior', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cartID }),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: deadline.signal,
    })
    if (response.status === 401) return 'signedOut'
    if (!response.ok) return null
    const data = await readJson(response)
    if (signal?.aborted) throw signal.reason
    if (!isObject(data) || !PREVIOUS_STATES.includes(data.estado as CheckoutPrevious['estado'])) {
      return null
    }
    if (data.estado === 'comprado') {
      return isText(data.reference) ? { estado: 'comprado', reference: data.reference } : null
    }
    return { estado: data.estado as 'conferindo' | 'livre' }
  } catch (error) {
    if (signal?.aborted) throw error
    return null
  } finally {
    deadline.done()
  }
}

/** A resposta do Pix aberto, conferida (`fetchOpenPix`). */
export type OpenPixResult =
  /** Um Pix pendente que pode ser reaberto, com o prazo dele (`days`) quando vem inteiro. */
  | {
      kind: 'open'
      reference: string
      pix: Pix
      days?: ShippingDays
      /** Vencido pelo relógio do servidor, ainda na folga (P-1213): a tela não mostra o código. */
      overdue?: true
    }
  /**
   * O Pix desta tentativa pago ou em análise no MP (lido agora ou no cancelamento; P-1128): a
   * tela vai à Confirmação dele, onde o estado da compra concilia. Um pagamento novo seria
   * recusado, e o carrinho comprado sairia do navegador: a cliente veria um carrinho vazio.
   */
  | { kind: 'follow'; reference: string }
  /**
   * O cartão desta compra com o desafio do banco ainda aberto: a tela espera por ele até `until`
   * (ISO), com "Usar outro cartão". Sem `until` legível, a rota acompanha (`follow`): o cartão
   * pode cobrar.
   */
  | { kind: 'challenge'; reference: string; until: string }
  /**
   * O cartão desta compra em análise há mais de 48 h, que não barra mais um pagamento novo
   * (D-0107): a tela segue como em `none`, com o aviso.
   */
  | { kind: 'released' }
  /** Nenhum (ou uma recusa da rota, 4xx): a tela segue para um pagamento novo. */
  | { kind: 'none' }
  /**
   * Não se sabe se há Pix aberto: o limite por IP (429, P-1716), o pedido sem o IP do cliente na
   * loja no ar (503, P-1136), o "não sei" da rota ou outro erro do servidor (5xx) e a falta de
   * conexão. Nunca vira "nenhum": a tela mostra `message` (a frase de cada caso) e não gera um Pix
   * novo, que cancelaria o QR que a cliente pode ter aberto no banco.
   */
  | { kind: 'limited'; message: string }

const NO_OPEN_PIX = { kind: 'none' } as const

/** A pergunta pelo Pix aberto sem resposta: erro do servidor, sem conexão ou sem resposta no prazo. */
export const OPEN_PIX_UNKNOWN =
  'Não conseguimos conferir se há um código Pix aberto. Tente de novo em instantes.'
const UNKNOWN_OPEN_PIX = { kind: 'limited', message: OPEN_PIX_UNKNOWN } as const

/**
 * Pix pendente que pode ser reaberto (`POST /checkout/pix-aberto`): `OpenPixResult`.
 * Abortado: lança o `AbortError`.
 */
export async function fetchOpenPix(
  input: OpenPixInput,
  signal?: AbortSignal,
): Promise<OpenPixResult> {
  // Só os campos do contrato, também dentro de `contact` e `delivery` (nenhum CPF nem o
  // segredo do carrinho: a rota é só da conta dona, P-1152).
  const body = {
    cartID: input.cartID,
    contact: knownFields(contactSchema, input.contact),
    delivery: knownFields(deliverySchema, input.delivery),
    shipping: {
      service: input.shipping.service,
      seenCents: input.shipping.seenCents,
      seenMaxDays: input.shipping.seenMaxDays,
    },
  }
  const deadline = readDeadline(OPEN_PIX_WAIT_MS, signal)
  try {
    const response = await fetch('/checkout/pix-aberto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: deadline.signal,
    })
    if (response.status === 429) return { kind: 'limited', message: TOO_MANY_REQUESTS }
    const data = await readJson(response)
    if (signal?.aborted) throw signal.reason
    if (response.status === 503 && isObject(data) && data.error === NO_CLIENT_IP) {
      return { kind: 'limited', message: NO_CLIENT_IP }
    }
    if (response.status >= 500) return UNKNOWN_OPEN_PIX
    // O corpo que não se leu (prazo, conexão caída, proxy com HTML) não diz que não há Pix aberto.
    if (response.ok && (deadline.signal.aborted || !isObject(data))) return UNKNOWN_OPEN_PIX
    if (response.ok && isObject(data) && data.reference === null && data.cartaoLiberado === true) {
      return { kind: 'released' }
    }
    if (!response.ok || !isObject(data) || !isText(data.reference)) return NO_OPEN_PIX
    if (data.acompanhar === true) return { kind: 'follow', reference: data.reference }
    // O cartão desta compra (`cartao`): o desafio com o fim legível espera aqui; o resto, na
    // dúvida, a Confirmação acompanha (o cartão pode cobrar, nunca "pague de novo").
    if (data.cartao !== undefined) {
      // O fim vem no relógio do servidor e a tela conta pelo do aparelho: passa a ele, como a
      // validade do Pix (`clockSkewOf`).
      const ate = isText(data.ate) ? Date.parse(data.ate) : NaN
      return data.cartao === 'desafio' && Number.isFinite(ate)
        ? {
            kind: 'challenge',
            reference: data.reference,
            until: new Date(ate + clockSkewOf(response)).toISOString(),
          }
        : { kind: 'follow', reference: data.reference }
    }
    const pix = readPix(data.pix, clockSkewOf(response))
    if (!pix) return NO_OPEN_PIX
    return {
      kind: 'open',
      reference: data.reference,
      pix,
      ...(isObject(data.pix) && data.pix.vencido === true ? { overdue: true as const } : {}),
      ...daysOf(isObject(data.days) ? data.days : undefined),
    }
  } catch (error) {
    if (signal?.aborted) throw error
    return UNKNOWN_OPEN_PIX
  } finally {
    deadline.done()
  }
}
