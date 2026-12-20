import { MercadoPagoConfig, Order, User } from 'mercadopago'
import type { Options } from 'mercadopago/dist/types'

import {
  fromOrder,
  fromRefusalBody,
  toOrderBody,
  type GatewayCreateInput,
  type GatewayPayment,
} from './orderMapping'
import { paymentUnavailable } from './unavailable'

export type { GatewayCreateInput }
/** O pagamento que a loja lê do Mercado Pago (hoje, uma order traduzida: orderMapping.ts). */
export type PaymentResponse = GatewayPayment
export type PaymentSearchResult = GatewayPayment

/** O que o adaptador usa do Mercado Pago (API de Orders). Trocável nos testes. */
export type MercadoPagoGateway = {
  /**
   * Cria a order. `idempotencyKey`: a referência da tentativa; a chamada sem resposta é
   * repetida com ela e com o corpo idêntico, e o Mercado Pago devolve a mesma order (nada
   * é cobrado duas vezes). Cartão recusado volta como pagamento `rejected`, sem lançar.
   * Erro com `status` de 400 a 499: o Mercado Pago respondeu, e nada foi cobrado lá,
   * salvo 409, 423 e 424 (a order pode existir). O 402 que chega como erro é o cartão
   * recusado cuja order não deu para ler. Erro com outro `status` (0, que o SDK dá à falha
   * de rede e ao tempo esgotado; 5xx) ou sem `status`: alguma chamada ficou sem resposta
   * definitiva, e a order pode existir, mesmo que a última chamada tenha sido recusada.
   * `meliSessionId`: identificação do aparelho (X-Meli-Session-Id); sem ela o pagamento segue.
   */
  createPayment(
    body: GatewayCreateInput,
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
  /**
   * Orders da tentativa (`external_reference`), mesmo as que nunca responderam.
   * `attemptCreatedAt`: quando a tentativa foi criada; a busca olha em volta dessa data.
   */
  searchPayments(
    externalReference: string,
    attemptCreatedAt: string | Date,
  ): Promise<PaymentSearchResult[]>
  /**
   * A conta dona do Access Token (`GET /users/me`), como veio: quem chama confere a forma
   * (`accountProblem`, account.ts). Traz dados pessoais da conta: nunca vai ao log.
   */
  getAccount(): Promise<unknown>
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
const CREATE_MAX_DELAY_MS = 2_000
const CREATE_OPTIONS: Options = {
  timeout: CREATE_TIMEOUT_MS,
  maxRetries: 2,
  initialDelay: 1_000,
  maxDelay: CREATE_MAX_DELAY_MS,
  retryOn: [423, 429, 500, 502, 503, 504],
}
/** O prazo da tela para o pagamento (`PAYMENT_DEADLINE_MS`, src/lib/checkout/deadline.ts) passa da soma dos tetos do servidor. */
export const CREATE_BUDGET_MS = 25_000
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
/** A leitura da conta (`GET /users/me`): uma chamada só, sem repetir, com teto próprio. */
const ACCOUNT_OPTIONS: Options = { timeout: 8_000, maxRetries: 0 }
/**
 * Tetos de ler/buscar e de cancelar: o tempo limite do SDK só vale até os cabeçalhos. O prazo
 * da tela para o pagamento (`PAYMENT_DEADLINE_MS`, src/lib/checkout/deadline.ts) conta com eles.
 */
export const READ_BUDGET_MS = 21_000
export const CANCEL_BUDGET_MS = 10_000
/**
 * Teto da leitura da conta (src/payments/mercadopago/account.ts): roda antes de tudo no 1º
 * pagamento de cada servidor, e o prazo da tela também conta com ele.
 */
export const ACCOUNT_BUDGET_MS = 8_000

const DAY_MS = 86_400_000
/**
 * A busca exige uma janela de datas de no máximo 30 dias (medido). Ela fica em volta da
 * data da tentativa, e não de hoje: a order nasce segundos depois da tentativa, e uma
 * tentativa antiga ficaria fora de uma janela contada de agora. 1 dia antes (folga para o
 * relógio) a 29 dias depois.
 */
const SEARCH_BEFORE_MS = DAY_MS
const SEARCH_AFTER_MS = 29 * DAY_MS

/**
 * A chamada terminou sem uma resposta definitiva. Na criação: estourou o teto (ou não havia
 * mais tempo para outra chamada), veio um sucesso sem o id da order, ou a última chamada
 * foi recusada depois de outra ter ficado sem resposta. Ao ler, buscar ou cancelar:
 * estourou o teto, ou veio um sucesso sem a order pedida. Sem `status`: para quem chama, a
 * order pode existir, e uma leitura que falhou não é um "não existe" (404).
 */
class UnconfirmedOrderError extends Error {
  override name = 'UnconfirmedOrderError'
}

/**
 * O Mercado Pago recusou o pedido e nada foi cobrado lá: erro com `status` de 400 a 499 (o 402 é
 * o cartão recusado cuja order o gateway não conseguiu ler). Fora da regra: 409, 423 e 424, que
 * vêm quando a repetição automática (mesma chave de idempotência) encontra uma order já criada ou
 * a chave travada: a order pode existir. Erro com outro `status` (0, que o SDK dá à falha de rede
 * e ao tempo esgotado; 5xx) ou sem `status`: alguma chamada ficou sem resposta definitiva (mesmo
 * que a última tenha sido recusada: a repetição do `createPayment`), e a order também pode
 * existir. Nos dois casos o `initiatePayment` deixa a tentativa `pending` no banco: é essa linha
 * que diz, a qualquer instância da loja, que não se pode cobrar de novo sem antes conferir no MP.
 */
const MAYBE_CREATED = new Set([409, 423, 424])
export function mercadoPagoRejected(error: unknown): boolean {
  const status = (error as { status?: unknown })?.status
  return typeof status === 'number' && status >= 400 && status < 500 && !MAYBE_CREATED.has(status)
}

/**
 * Cliente da API de Orders, só no servidor. O Access Token é lido na hora da
 * chamada (o app sobe sem ele) e nunca vai para mensagem de erro nem log.
 * Nunca `NEXT_PUBLIC_`: o Next não envia ao navegador variável sem esse prefixo.
 */
export function mercadoPagoGateway(): MercadoPagoGateway {
  const accessToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()
  if (!accessToken) throw paymentUnavailable()
  // Um cliente novo por operação: o SDK guarda no cliente as opções da chamada anterior
  // (chave de idempotência, identificação do aparelho), e elas iriam na chamada seguinte.
  const orders = (options: Options) => new Order(new MercadoPagoConfig({ accessToken, options }))

  const create = async (
    input: GatewayCreateInput,
    idempotencyKey: string,
    meliSessionId: string | undefined,
  ): Promise<GatewayPayment> => {
    const body = toOrderBody(input)
    const startedAt = Date.now()
    const session = meliSessionId ? { meliSessionId } : {}
    // Alguma chamada ficou sem uma resposta definitiva (rede, tempo, erro do servidor, chave
    // travada): ela pode ter criado a order. O 429 é definitivo: aquela chamada não foi
    // processada.
    let unanswered = false
    const options: Options = {
      ...CREATE_OPTIONS,
      onRetry: (_attempt, error) => {
        // O SDK chama isto antes de esperar e repetir. Sem tempo para a espera (até
        // `maxDelay`) dentro do teto, a repetição não sai: senão um POST iria depois de a
        // loja já ter respondido ao cliente (o SDK lê o corpo de um erro sem limite de tempo).
        if (Date.now() - startedAt + CREATE_MAX_DELAY_MS >= CREATE_BUDGET_MS) {
          throw new UnconfirmedOrderError('Criação da order sem tempo para outra chamada.')
        }
        if ((error as { status?: unknown }).status !== 429) unanswered = true
      },
    }
    let payment: GatewayPayment
    try {
      payment = fromOrder(
        await within(
          CREATE_BUDGET_MS,
          'Criação da order sem resposta no tempo.',
          orders(options).create({ body, requestOptions: { idempotencyKey, ...session } }),
        ),
      )
    } catch (error) {
      const status = (error as { status?: unknown })?.status
      // Uma recusa (4xx) na última chamada só diz que ELA não criou nada. Se uma chamada
      // anterior ficou sem resposta, a order pode existir: o erro sai sem `status`, e a loja
      // deixa a tentativa pendente em vez de fechá-la e cobrar de novo depois.
      if (
        unanswered &&
        typeof status === 'number' &&
        status >= 400 &&
        status < 500 &&
        status !== 402
      ) {
        throw new UnconfirmedOrderError(
          'Criação da order recusada depois de uma chamada sem resposta.',
        )
      }
      // 402: o Mercado Pago criou a order e recusou o pagamento. O SDK descarta o corpo da
      // resposta (o id da order e o motivo), então a mesma chamada é repetida para lê-lo.
      if (status !== 402) throw error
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
    getPayment: async (id) =>
      theOrder(
        id,
        await within(
          READ_BUDGET_MS,
          'Leitura da order sem resposta no tempo.',
          orders(READ_OPTIONS).get({ id }),
        ),
      ),
    cancelPayment: async (id) =>
      theOrder(
        id,
        await within(
          CANCEL_BUDGET_MS,
          'Cancelamento da order sem resposta no tempo.',
          orders(CANCEL_OPTIONS).cancel({
            id,
            requestOptions: { idempotencyKey: crypto.randomUUID() },
          }),
        ),
      ),
    getAccount: () =>
      within(
        ACCOUNT_BUDGET_MS,
        'Leitura da conta sem resposta no tempo.',
        new User(new MercadoPagoConfig({ accessToken, options: ACCOUNT_OPTIONS })).get(),
      ),
    searchPayments: async (external_reference, attemptCreatedAt) => {
      // Data ilegível: o `toISOString` abaixo lança (RangeError) antes de qualquer chamada.
      const createdAt = new Date(attemptCreatedAt).getTime()
      const found = await within(
        READ_BUDGET_MS,
        'Busca das orders sem resposta no tempo.',
        orders(READ_OPTIONS).search({
          options: {
            external_reference,
            begin_date: new Date(createdAt - SEARCH_BEFORE_MS).toISOString(),
            end_date: new Date(createdAt + SEARCH_AFTER_MS).toISOString(),
          },
        }),
      )
      // "Nada lá" fecha a tentativa como não cobrada: só a forma da busca vazia conta (medida
      // na conta de teste em 07/12/2026: `data: []` e `paging.total: "0"`). Um sucesso
      // ilegível (o SDK troca o corpo ruim por `{}`) é erro, sem `status`.
      if (Array.isArray(found.data) && found.data.length > 0) return found.data.map(fromOrder)
      const total: unknown = found.paging?.total
      const empty =
        (found.data === undefined || Array.isArray(found.data)) && (total === '0' || total === 0)
      if (empty) return []
      throw new UnconfirmedOrderError('Resposta da busca sem a lista de orders.')
    },
  }
}

/**
 * A order lida ou cancelada, traduzida. O SDK troca um corpo ilegível por `{}`: um sucesso
 * sem a order pedida não pode virar um pagamento sem id (o webhook o responderia com 200
 * "ignorado" e o Mercado Pago não reenviaria): é erro, sem `status`.
 */
function theOrder(id: string, order: Parameters<typeof fromOrder>[0]): GatewayPayment {
  const payment = fromOrder(order)
  // Sem diferenciar maiúsculas: o MP assina o aviso com o id em minúsculas, e um aviso pode
  // trazê-lo assim; a order lida vem com o dela (`ORD…`). Sem isso, 500 a cada reenvio.
  if (typeof payment.id !== 'string' || payment.id.toLowerCase() !== id.toLowerCase()) {
    throw new UnconfirmedOrderError('Resposta sem a order pedida.')
  }
  return payment
}

/**
 * O teto de uma chamada do SDK. O tempo limite dele só vale até os cabeçalhos da resposta
 * chegarem; uma resposta que trava no meio do corpo ficaria sem limite. Estourou: lança
 * sem `status` e abandona a chamada (na criação, a order pode existir, e o `onRetry` não
 * deixa sair outra chamada perto do teto; a leitura de uma recusa vem depois e tem o seu
 * próprio limite, com o que sobrar).
 */
function within<T>(ms: number, timedOut: string, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new UnconfirmedOrderError(timedOut)), ms)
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
