import type { CreateOrderRequest } from 'mercadopago/dist/clients/order/create/types'
import type { PaymentCreateRequest } from 'mercadopago/dist/clients/payment/create/types'

import { challengeUrl } from '@/lib/checkout/challenge'
import { PAYMENT } from '@/lib/payment'

/**
 * Tradução entre a loja e a API de Orders do Mercado Pago (`/v1/orders`). A loja nasceu
 * na API de Payments e continua falando os status dela (`approved`, `pending`,
 * `rejected`…): só este arquivo conhece os da Orders. O `status_detail` passa como a
 * Orders o dá (`accredited`, `rejected_by_issuer`…). Formatos medidos na conta de teste
 * (docs/historico/superpowers/plans/2026-12-05-migracao-orders-api.md, seção 7).
 */

/**
 * O pedido de pagamento que a loja monta (`initiatePayment`), no formato da API de
 * Payments: só os campos que têm tradução. O que não está aqui (o emissor do cartão, a
 * data de validade do Pix) não existe na Orders e não vai.
 */
export type GatewayCreateInput = {
  /**
   * Cartão: o máximo de parcelas sem juros (`chargeFor`). Vai na order com o "sem juros" de 1
   * até ele: a loja paga os juros (P-1125). Não existe na API de Payments.
   */
  max_installments?: number
  /**
   * O bairro nos 2 endereços, e a cidade e o estado no do comprador: a Orders os recebe
   * (`payer.address` e `shipment.address`; doc "Dados de indústria"), a forma de Payments não.
   */
  additional_info?: {
    payer?: { address?: StoreAddress }
    shipments?: { receiver_address?: { neighborhood?: string } }
  }
} & Pick<
  PaymentCreateRequest,
  | 'transaction_amount'
  | 'description'
  | 'external_reference'
  | 'statement_descriptor'
  | 'additional_info'
  | 'installments'
  | 'payer'
  | 'payment_method_id'
  | 'token'
>

/** O endereço do comprador como a loja o manda: o de Payments mais o bairro, a cidade e o estado. */
type StoreAddress = {
  zip_code?: string
  street_name?: string
  street_number?: string
  neighborhood?: string
  city_name?: string
  state_name?: string
}

/** O que a loja lê de um pagamento do Mercado Pago, venha ele de onde vier. */
export type GatewayPayment = {
  /** Id da order (`ORD…`): é o que a loja guarda e usa para ler, cancelar e reembolsar. */
  id?: string
  /** No vocabulário da loja: `approved`, `pending`, `in_process`, `rejected`, `cancelled`… */
  status?: string
  status_detail?: string
  /** A referência da tentativa (`mercadopago.reference` da transação). */
  external_reference?: string
  /** Em reais: o que a loja cobrou, sem os juros que o comprador paga ao parcelar. */
  transaction_amount?: number
  /**
   * Em reais: o total pago (`total_paid_amount` da order), com juros, se houver. Nunca o
   * `paid_amount` do pagamento: no sandbox, 3x de R$ 100,00 deu 99,99 nele e 100,00 na order.
   */
  total_paid_amount?: number
  currency_id?: string
  /**
   * Aprovado com parte do valor estornado (`refundedInPart`): a loja marca o pedido, nunca cria um
   * pedido cheio a partir dele. Vem com `approved` e o detalhe `partially_refunded`.
   */
  partially_refunded?: boolean
  payment_method_id?: string
  installments?: number
  /** Validade do Pix (data ISO). */
  date_of_expiration?: string
  /**
   * A última mudança da order (`last_updated_date`, data ISO). A Orders não tem a data da
   * aprovação: lida numa order aprovada, é a hora dela (settle.ts).
   */
  date_last_updated?: string
  point_of_interaction?: {
    transaction_data?: { qr_code?: string; qr_code_base64?: string; ticket_url?: string }
  }
  /**
   * O desafio do 3DS (D-0039): a página do Mercado Pago que a cliente abre na tela, dentro de um
   * iframe, só com a order `action_required`/`pending_challenge` e só se for uma página https do
   * Mercado Pago (`challengeUrl`). Vale 40 min a partir da criação.
   */
  challenge_url?: string
  /**
   * A order nasceu `processing`/`in_process` sem o código do Pix (P-1106): a criação do pagamento
   * ficou assíncrona no Mercado Pago, e o código chega depois (doc "Pix" da API de Orders). Para a
   * loja ela é `in_process`, como a análise; só esta marca as separa. Quem decide se é um Pix
   * sendo gerado é `pixAwaitingCode`, com o que a tentativa gravou.
   */
  awaiting_code?: true
  /**
   * Os casos de contestação da order (`transactions.chargebacks[]`, C2): o número, que a loja lê
   * na API de contestações (`disputes.ts`), e o status do caso na order (`in_process`, `settled`,
   * `reimbursed`), que diz se a contestação terminou. Sem caso, fica de fora.
   */
  chargebacks?: { caseId: string; status?: string }[]
  /** Quantos itens da lista de casos vieram tortos ou sem número: a contestação não foi lida inteira. */
  chargebacksUnread?: number
}

/** A parte de uma order que a loja lê (a resposta do Mercado Pago traz mais). */
type OrderData = {
  id?: string
  status?: string
  status_detail?: string
  external_reference?: string
  total_amount?: string
  total_paid_amount?: string
  currency?: string
  last_updated_date?: string
  transactions?: {
    payments?: Array<{
      status_detail?: string
      date_of_expiration?: string
      payment_method?: {
        id?: string
        installments?: number
        qr_code?: string
        qr_code_base64?: string
        ticket_url?: string
        transaction_security?: { url?: unknown }
      }
    }>
    /** Vem do Mercado Pago sem garantia de forma: lido item a item (`casesOf`). */
    chargebacks?: unknown
  }
}

/** Número de caso de contestação: só dígitos, como a API de contestações o pede no endereço. */
const CASE_ID = /^\d{1,19}$/
const CASE_STATUS = /^[a-z_]{1,40}$/

/**
 * Os números dos casos de contestação, sem repetir, e quantos itens vieram tortos ou sem número: o
 * caso deles não é lido, e a contestação conta como não lida inteira (`followCases`).
 */
function casesOf(list: unknown): {
  cases?: { caseId: string; status?: string }[]
  unread?: number
} {
  if (!Array.isArray(list)) return {}
  let unread = 0
  const found = new Map<string, string | undefined>()
  const conflicting = new Set<string>()
  for (const item of list as unknown[]) {
    const entry = typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : {}
    const raw = entry.case_id
    const id = typeof raw === 'number' && Number.isSafeInteger(raw) ? String(raw) : raw
    if (typeof id !== 'string' || !CASE_ID.test(id)) {
      unread++
      continue
    }
    const status =
      typeof entry.status === 'string' && CASE_STATUS.test(entry.status) ? entry.status : undefined
    // O mesmo caso repetido: o item sem status não diz nada; com outro status, a order se
    // contradiz: o caso fica sem status (nunca decidido) e o item conta como não lido.
    const known = found.get(id)
    if (conflicting.has(id)) unread++
    else if (known === undefined) found.set(id, status)
    else if (status !== undefined && status !== known) {
      conflicting.add(id)
      unread++
    }
  }
  const cases = [...found].map(([caseId, status]) =>
    status && !conflicting.has(caseId) ? { caseId, status } : { caseId },
  )
  return {
    ...(cases.length > 0 ? { cases } : {}),
    ...(unread > 0 ? { unread } : {}),
  }
}

/**
 * Status da order → status que a loja conhece. O que não está aqui passa como veio:
 * `refunded` e `charged_back` têm o mesmo nome nas duas APIs, e um status desconhecido,
 * fora da lista dos que não cobram (`NOT_CHARGING`), conta como cobrança (na dúvida, a
 * loja não cobra de novo).
 */
const STORE_STATUS: ReadonlyMap<string, string> = new Map([
  ['processed', 'approved'],
  ['action_required', 'pending'],
  ['created', 'pending'],
  ['processing', 'in_process'],
  ['in_review', 'in_process'],
  ['failed', 'rejected'],
  ['canceled', 'cancelled'],
])

/**
 * "36.05" → 36.05, em centavos exatos: casas além da 2ª só se forem zeros ("36.050" → 36.05,
 * P-1124). Fração de centavo ("36.051") ou texto que não é um valor em reais → `undefined`
 * (a conferência de valor da loja reprova; nunca arredonda).
 */
function amountOf(text: string | undefined): number | undefined {
  const found = text === undefined ? null : /^(\d+)(?:\.(\d+))?$/.exec(text)
  if (!found) return undefined
  const fraction = (found[2] ?? '').padEnd(2, '0')
  if (/[^0]/.test(fraction.slice(2))) return undefined
  return Number(`${found[1]}.${fraction.slice(0, 2)}`)
}

const PARTIAL_DETAIL = 'partially_refunded'

/**
 * Parte do valor devolvida: o resto segue com a loja. A documentação dá 2 jeitos: `processed` com
 * `partially_refunded` (página "Status da order") e `processed` com `refunded` (o exemplo da resposta
 * de `POST /v1/orders/{id}/refund` com valor); lidos em 26/12/2026. A order dita `refunded` que ainda
 * traz a marca de parcial, na order ou no pagamento, a documentação não explica: na dúvida, parte.
 * Só `refunded` sem essa marca é o valor inteiro.
 */
function refundedInPart(status: string | undefined, details: (string | undefined)[]): boolean {
  if (status !== 'processed' && status !== 'refunded') return false
  return (
    details.includes(PARTIAL_DETAIL) || (status === 'processed' && details.includes('refunded'))
  )
}

/** Uma order do Mercado Pago, lida ou recém-criada, no formato que a loja lê. */
export function fromOrder(order: OrderData): GatewayPayment {
  const payment = order.transactions?.payments?.[0]
  const method = payment?.payment_method
  const partial = refundedInPart(order.status, [order.status_detail, payment?.status_detail])
  const detail = partial ? PARTIAL_DETAIL : (payment?.status_detail ?? order.status_detail)
  // Encerrada por tempo: a order vem `canceled` ou `failed`, com `expired` nela ou no
  // pagamento, ou com o próprio status `expired` (a página "Status da order" não o lista,
  // mas a busca de orders de teste o aceita como filtro: vencida não se paga mais). No Pix é
  // o código que ninguém pagou: para a loja, o cancelado por vencimento (`closedStatus`), e
  // a tela diz "código Pix vencido". Em outro meio é uma recusa.
  const timedOut =
    order.status === 'expired' ||
    ((order.status === 'canceled' || order.status === 'failed') &&
      (order.status_detail === 'expired' || payment?.status_detail === 'expired'))
  const status = partial
    ? 'approved'
    : order.status === undefined
      ? undefined
      : (STORE_STATUS.get(order.status) ?? order.status)
  const pix =
    method?.qr_code || method?.qr_code_base64 || method?.ticket_url
      ? {
          transaction_data: {
            qr_code: method.qr_code,
            qr_code_base64: method.qr_code_base64,
            ticket_url: method.ticket_url,
          },
        }
      : undefined
  // O desafio do 3DS à espera da cliente (doc "3DS 2.0" da API de Orders): a URL fica no meio de
  // pagamento. Fora desse estado ela não serve mais (aprovada, recusada ou vencida).
  const challenge =
    order.status === 'action_required' && detail === 'pending_challenge'
      ? challengeUrl(method?.transaction_security?.url)
      : undefined
  // Ainda sem nada do meio de pagamento, ou já Pix sem o código: a criação assíncrona. A análise
  // (`in_review`, `pending_review_manual`, a order `in_review`) fica de fora: pode virar paga. O
  // código só conta pronto inteiro, o copia e cola e a imagem (a tela só o mostra assim).
  const awaitingCode =
    order.status === 'processing' &&
    detail === 'in_process' &&
    (method?.id === undefined || method.id === 'pix') &&
    !(method?.qr_code && method.qr_code_base64)
  const { cases: chargebacks, unread: chargebacksUnread } = casesOf(order.transactions?.chargebacks)
  return {
    id: order.id,
    status: timedOut ? (method?.id === 'pix' ? 'cancelled' : 'rejected') : status,
    status_detail: timedOut ? 'expired' : detail,
    external_reference: order.external_reference,
    transaction_amount: amountOf(order.total_amount),
    total_paid_amount: amountOf(order.total_paid_amount),
    currency_id: order.currency,
    ...(partial ? { partially_refunded: true } : {}),
    payment_method_id: method?.id,
    installments: method?.installments,
    date_of_expiration: payment?.date_of_expiration,
    date_last_updated: order.last_updated_date,
    ...(pix ? { point_of_interaction: pix } : {}),
    ...(challenge ? { challenge_url: challenge } : {}),
    ...(awaitingCode ? { awaiting_code: true as const } : {}),
    ...(chargebacks ? { chargebacks } : {}),
    ...(chargebacksUnread ? { chargebacksUnread } : {}),
  }
}

/** O que a tentativa gravou do Mercado Pago (`transactions.mercadopago`). */
type AttemptRecord = { paymentMethodId?: string | null; statusDetail?: string | null }

/**
 * Pix sendo gerado (P-1106): criado no Mercado Pago, ainda sem o código, então ninguém o viu nem
 * pagou. A order nessa hora pode vir sem o meio: vale o meio gravado na tentativa, e o da order
 * vale mais que ele. A leitura sozinha não basta: um Pix com o código já mostrado, pago e de
 * passagem por `processing`, poderia vir igual. Por isso a tentativa não pode ter gravado outro
 * detalhe que não o da criação sem código (`in_process`) ou nenhum (a resposta da criação se perdeu).
 */
export function pixAwaitingCode(
  payment: Pick<GatewayPayment, 'awaiting_code' | 'payment_method_id'>,
  attempt: AttemptRecord | null | undefined,
): boolean {
  const stored = attempt?.statusDetail
  return (
    payment.awaiting_code === true &&
    (payment.payment_method_id ?? attempt?.paymentMethodId) === 'pix' &&
    (stored == null || stored === 'in_process')
  )
}

/**
 * O corpo de uma criação recusada (HTTP 402): o Mercado Pago cria a order, recusa o
 * pagamento e a devolve em `data`. Sem a order ali não dá para saber o que houve: `null`.
 */
export function fromRefusalBody(body: unknown): GatewayPayment | null {
  if (typeof body !== 'object' || body === null) return null
  const { data } = body as { data?: unknown }
  if (typeof data !== 'object' || data === null) return null
  if (typeof (data as OrderData).id !== 'string') return null
  return fromOrder(data as OrderData)
}

/** O 3DS do cartão (D-0039): o desafio só quando o Mercado Pago vê risco. */
const THREE_DS = { validation: 'on_fraud_risk', liability_shift: 'required' } as const

const cents = (value: number | undefined): number => Math.round((value ?? 0) * 100)
/** 36.05 → "36.05"; 30 → "30.00" (a Orders recebe os valores como texto). */
const money = (value: number | undefined): string => (cents(value) / 100).toFixed(2)

/**
 * O pedido de pagamento da loja no formato de `POST /v1/orders`. Sem hora nem data: o
 * mesmo pedido dá sempre o mesmo corpo, e a chamada repetida com a mesma chave de
 * idempotência só é aceita com o corpo idêntico (a validade do Pix vai como duração).
 */
export function toOrderBody(input: GatewayCreateInput): CreateOrderRequest {
  // Sem valor a cobrar o erro é da loja: falha aqui, com a causa, em vez de mandar uma
  // order de R$ 0,00 e depender de o Mercado Pago recusar.
  if (!(cents(input.transaction_amount) > 0)) {
    throw new RangeError('Pedido de pagamento sem valor a cobrar.')
  }
  const total = money(input.transaction_amount)
  const info = input.additional_info
  const isPix = input.payment_method_id === 'pix'
  // O Mercado Pago recusa a order (400 `order_items_total_amount_mismatch`) se os itens
  // não somam o total. No Pix com desconto eles não somam (os itens levam o preço cheio).
  // Os itens são dado de apoio (antifraude): vão só quando a conta fecha, e nunca impedem
  // o pagamento.
  const items = info?.items ?? []
  const itemsCents = items.reduce((sum, item) => sum + cents(item.unit_price) * item.quantity, 0)
  const address = info?.shipments?.receiver_address
  const maxInstallments = isPix ? undefined : input.max_installments
  return {
    type: 'online',
    processing_mode: 'automatic',
    // Cartão: captura automática, explícita (é o padrão medido no sandbox, 15/12/2026). Com o
    // desafio do 3DS, a order fica `action_required`/`pending_challenge` até a cliente concluir;
    // com `manual`, ficaria esperando uma captura que a loja não faz.
    ...(isPix ? {} : { capture_mode: 'automatic_async' }),
    total_amount: total,
    external_reference: input.external_reference,
    ...(input.description ? { description: input.description } : {}),
    payer: {
      email: input.payer?.email,
      first_name: input.payer?.first_name,
      last_name: input.payer?.last_name,
      identification: input.payer?.identification,
      ...(info?.payer?.phone ? { phone: info.payer.phone } : {}),
      ...(info?.payer?.address
        ? {
            address: {
              zip_code: info.payer.address.zip_code,
              street_name: info.payer.address.street_name,
              street_number: info.payer.address.street_number,
              neighborhood: info.payer.address.neighborhood,
              city: info.payer.address.city_name,
              state: info.payer.address.state_name,
            },
          }
        : {}),
    },
    ...(items.length > 0 && itemsCents === cents(input.transaction_amount)
      ? {
          items: items.map((item) => ({
            external_code: item.id,
            title: item.title,
            quantity: item.quantity,
            unit_price: money(item.unit_price),
            category_id: item.category_id,
          })),
        }
      : {}),
    ...(address
      ? {
          shipment: {
            address: {
              zip_code: address.zip_code,
              street_name: address.street_name,
              street_number: address.street_number,
              neighborhood: address.neighborhood,
              city: address.city_name,
              state: address.state_name,
            },
          },
        }
      : {}),
    ...(isPix
      ? {}
      : {
          config: {
            // 3DS quando o Mercado Pago vê risco (D-0039; doc "3DS 2.0" da API de Orders): sem o
            // campo, o padrão é `never`. `required` é o único `liability_shift` aceito com o 3DS.
            online: { transaction_security: THREE_DS },
            // A loja paga os juros até o máximo do plano: sem isso, o MP cobraria do comprador os
            // juros que a conta dele aplicar (no SDK, `config.payment_method`).
            ...(maxInstallments
              ? {
                  payment_method: {
                    max_installments: maxInstallments,
                    installments: {
                      interest_free: { type: 'range', values: [1, maxInstallments] },
                    },
                  },
                }
              : {}),
          },
        }),
    transactions: {
      payments: [
        {
          amount: total,
          ...(isPix ? { expiration_time: `PT${PAYMENT.pixExpirationMinutes}M` } : {}),
          payment_method: {
            id: input.payment_method_id,
            // A loja só aceita crédito (o Brick exclui o débito); o Pix é transferência.
            type: isPix ? 'bank_transfer' : 'credit_card',
            ...(isPix ? {} : { token: input.token, installments: input.installments }),
            ...(input.statement_descriptor
              ? { statement_descriptor: input.statement_descriptor }
              : {}),
          },
        },
      ],
    },
  }
}
