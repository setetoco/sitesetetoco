import { MercadoPagoConfig, Order } from 'mercadopago'
import type { PaymentCreateRequest } from 'mercadopago/dist/clients/payment/create/types'
import type { Options } from 'mercadopago/dist/types'

import { PaymentError } from './amount'
import { fromOrder, fromRefusalBody, toOrderBody, type GatewayPayment } from './orderMapping'

export type { PaymentCreateRequest }
/** O pagamento que a loja lê do Mercado Pago (hoje, uma order traduzida: orderMapping.ts). */
export type PaymentResponse = GatewayPayment
export type PaymentSearchResult = GatewayPayment

/** O que o adaptador usa do Mercado Pago (API de Orders). Trocável nos testes. */
export type MercadoPagoGateway = {
  /**
   * Cria a order. `idempotencyKey`: a referência da tentativa; a chamada sem resposta é
   * repetida com ela e com o corpo idêntico, e o Mercado Pago devolve a mesma order (nada
   * é cobrado duas vezes). Cartão recusado volta como pagamento `rejected`, sem lançar.
   * Erro com `status` 4xx: resposta do Mercado Pago. Erro sem `status`: não houve
   * resposta que se pudesse ler, e a order pode existir.
   * `meliSessionId`: identificação do aparelho (X-Meli-Session-Id); sem ela o pagamento segue.
   */
  createPayment(
    body: PaymentCreateRequest,
    idempotencyKey: string,
    opts?: { meliSessionId?: string },
  ): Promise<PaymentResponse>
  getPayment(id: string): Promise<PaymentResponse>
  /**
   * Cancela uma order ainda não paga (Pix pendente). Chave de idempotência nova a cada
   * chamada: cancelar duas vezes dá no mesmo, e uma chave repetida faria o MP devolver de
   * novo a falha passageira (5xx, 423) da 1ª tentativa. Por isso também não há repetição
   * automática: quem chama lê a order de novo.
   */
  cancelPayment(id: string): Promise<PaymentResponse>
  /** Orders da tentativa (`external_reference`), mesmo as que nunca responderam. */
  searchPayments(externalReference: string): Promise<PaymentSearchResult[]>
}

const ORDERS_URL = 'https://api.mercadopago.com/v1/orders'

/**
 * Criação: até 3 chamadas de 7 s, com 1 s e 2 s de espera entre elas (24 s; 25 s se um
 * 429 chegar no limite do tempo, porque a espera dele é de 2 s), e tudo, com a leitura de
 * uma recusa, em no máximo 25 s (`CREATE_BUDGET_MS`). Quem repete é o próprio SDK, sempre
 * com a mesma chave e o mesmo corpo: falha de rede, tempo esgotado, 500, 502, 503, 504,
 * 429 (a espera pedida pelo Mercado Pago é encurtada para caber no teto) e 423 (a chave
 * ainda travada pela chamada anterior, que estourou o tempo).
 */
const CREATE_TIMEOUT_MS = 7_000
const CREATE_OPTIONS: Options = {
  timeout: CREATE_TIMEOUT_MS,
  maxRetries: 2,
  initialDelay: 1_000,
  maxDelay: 2_000,
  retryOn: [423, 429, 500, 502, 503, 504],
}
const CREATE_BUDGET_MS = 25_000
/**
 * Ler e buscar: uma repetição (10 s + 1 s + 10 s = 21 s), para caber nos 22 s que o
 * Mercado Pago dá ao webhook para responder. `maxDelay`: a espera de um 429 também é de 1 s.
 */
const READ_OPTIONS: Options = {
  timeout: 10_000,
  maxRetries: 1,
  initialDelay: 1_000,
  maxDelay: 1_000,
}
const CANCEL_OPTIONS: Options = { timeout: 10_000, maxRetries: 0 }

const DAY_MS = 86_400_000
/** A busca exige uma janela de datas de no máximo 30 dias: 29 dias atrás até amanhã. */
const SEARCH_BACK_MS = 29 * DAY_MS
const SEARCH_AHEAD_MS = DAY_MS

/**
 * A criação terminou sem uma resposta que se pudesse ler (estourou o teto, ou veio um
 * sucesso sem o id da order). Sem `status`: para quem chama, a order pode existir.
 */
class UnconfirmedOrderError extends Error {
  override name = 'UnconfirmedOrderError'
}

/**
 * Cliente da API de Orders, só no servidor. O Access Token é lido na hora da
 * chamada (o app sobe sem ele) e nunca vai para mensagem de erro nem log.
 * Nunca `NEXT_PUBLIC_`: o Next não envia ao navegador variável sem esse prefixo.
 */
export function mercadoPagoGateway(): MercadoPagoGateway {
  const accessToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()
  if (!accessToken) throw new PaymentError('Pagamento indisponível no momento.', 503)
  // Um cliente novo por operação: o SDK guarda no cliente as opções da chamada anterior
  // (chave de idempotência, identificação do aparelho), e elas iriam na chamada seguinte.
  const orders = (options: Options) => new Order(new MercadoPagoConfig({ accessToken, options }))

  const create = async (
    input: PaymentCreateRequest,
    idempotencyKey: string,
    meliSessionId: string | undefined,
  ): Promise<GatewayPayment> => {
    const body = toOrderBody(input)
    const startedAt = Date.now()
    const session = meliSessionId ? { meliSessionId } : {}
    // Estourado o teto, a chamada do SDK é abandonada, mas o laço de repetição dele segue
    // vivo: o `onRetry` o encerra, para nenhum POST sair quando a tentativa já pode ter sido
    // resolvida de outro jeito.
    let gaveUp = false
    const options: Options = {
      ...CREATE_OPTIONS,
      onRetry: () => {
        if (gaveUp) throw new UnconfirmedOrderError('Criação da order abandonada no teto.')
      },
    }
    let payment: GatewayPayment
    try {
      payment = fromOrder(
        await within(
          CREATE_BUDGET_MS,
          orders(options).create({ body, requestOptions: { idempotencyKey, ...session } }),
          () => {
            gaveUp = true
          },
        ),
      )
    } catch (error) {
      // 402: o Mercado Pago criou a order e recusou o pagamento. O SDK descarta o corpo da
      // resposta (o id da order e o motivo), então a mesma chamada é repetida para lê-lo.
      if ((error as { status?: unknown })?.status !== 402) throw error
      const refused = await readRefusal({
        accessToken,
        body: JSON.stringify(body),
        idempotencyKey,
        meliSessionId,
        // O que sobra do teto (no limite exato, 1 ms: a leitura é abortada e segue o 402).
        timeoutMs: Math.max(
          1,
          Math.min(CREATE_TIMEOUT_MS, CREATE_BUDGET_MS - (Date.now() - startedAt)),
        ),
      })
      // Sem conseguir ler: o pagamento foi recusado, mas sem o id da order nem o motivo.
      // Segue o erro 402.
      if (!refused) throw error
      return refused
    }
    // Sucesso sem o id (corpo cortado ou ilegível): não há o que gravar nem como ler depois.
    if (!payment.id) throw new UnconfirmedOrderError('Order criada sem id na resposta.')
    return payment
  }

  return {
    createPayment: (input, idempotencyKey, { meliSessionId } = {}) =>
      create(input, idempotencyKey, meliSessionId),
    getPayment: async (id) => fromOrder(await orders(READ_OPTIONS).get({ id })),
    cancelPayment: async (id) =>
      fromOrder(
        await orders(CANCEL_OPTIONS).cancel({
          id,
          requestOptions: { idempotencyKey: crypto.randomUUID() },
        }),
      ),
    searchPayments: async (external_reference) => {
      const now = Date.now()
      const found = await orders(READ_OPTIONS).search({
        options: {
          external_reference,
          begin_date: new Date(now - SEARCH_BACK_MS).toISOString(),
          end_date: new Date(now + SEARCH_AHEAD_MS).toISOString(),
        },
      })
      return (found.data ?? []).map(fromOrder)
    },
  }
}

/**
 * O teto da chamada do SDK na criação. O tempo limite dele só vale até os cabeçalhos da
 * resposta chegarem; uma resposta que trava no meio do corpo ficaria sem limite. Estourou:
 * avisa quem chamou (`onTimeout`), lança sem `status` (a order pode existir) e abandona a
 * chamada. A leitura de uma recusa vem depois e tem o seu próprio limite, com o que
 * sobrar do teto.
 */
function within<T>(ms: number, work: Promise<T>, onTimeout: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      onTimeout()
      reject(new UnconfirmedOrderError('Criação da order sem resposta no tempo.'))
    }, ms)
  })
  // A chamada abandonada pode falhar depois: sem isto, viraria uma rejeição solta.
  work.catch(() => undefined)
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer))
}

/**
 * Repete a criação recusada, com a mesma chave e o mesmo corpo, só para ler a resposta: o
 * Mercado Pago devolve de novo o 402 com a order recusada (medido; nenhuma order nova é
 * criada). `null` se não deu para ler (rede, tempo, outra resposta): quem chama segue com
 * o erro 402 original.
 */
async function readRefusal(call: {
  accessToken: string
  body: string
  idempotencyKey: string
  meliSessionId: string | undefined
  timeoutMs: number
}): Promise<GatewayPayment | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), call.timeoutMs)
  try {
    const response = await fetch(ORDERS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${call.accessToken}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': call.idempotencyKey,
        ...(call.meliSessionId ? { 'X-Meli-Session-Id': call.meliSessionId } : {}),
      },
      body: call.body,
      signal: controller.signal,
    })
    if (response.status !== 402) return null
    return fromRefusalBody(await response.json())
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
