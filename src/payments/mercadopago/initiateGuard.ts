import type { Config, Endpoint, PayloadRequest } from 'payload'

import { MAX_JSON_BODY_BYTES, readBody } from '@/lib/http/readBody'
import {
  consumeLimit,
  type LimitResult,
  NO_CLIENT_IP,
  OUTSIDE,
  TOO_MANY_REQUESTS,
} from '@/lib/rateLimit'
import type { User } from '@/payload-types'

import { LOGIN } from './initiate/attempt'

const PATH = '/payments/mercadopago/initiate'
/** A mesma mensagem da entrada inválida do `initiatePayment`. */
const TOO_LARGE = 'Dados de pagamento inválidos.'

const ARRIVAL_KEY = 'initiateArrivedAt'

/**
 * A chegada do pedido, marcada pelo envelope antes de qualquer leitura (corpo, limite, carrinho):
 * o corte da criação da tentativa (`ATTEMPT_CUTOFF_MS`) conta dela. Sem marca (Local API, que não
 * passa pelo envelope), vale `fallback`.
 */
export function arrivalOf(req: Pick<PayloadRequest, 'context'>, fallback: number): number {
  const at = req.context?.[ARRIVAL_KEY]
  return typeof at === 'number' && at <= fallback ? at : fallback
}

/** Marca a chegada do pedido (o envelope; os testes passam a hora). */
export function markArrival(req: Pick<PayloadRequest, 'context'>, at = Date.now()): void {
  ;(req.context ??= {})[ARRIVAL_KEY] = at
}

/**
 * A recusa de um limite do pagamento, no formato de erro dele: 429, ou 503 sem o IP do cliente na
 * loja no ar (P-1136, configuração da hospedagem), com `Retry-After` e sem cache.
 */
function limitedPayment(limit: Extract<LimitResult, { ok: false }>): Response {
  const status = limit.noIp ? 503 : 429
  return Response.json(
    { error: true, status, message: limit.noIp ? NO_CLIENT_IP : TOO_MANY_REQUESTS },
    {
      status,
      headers: { 'Cache-Control': 'no-store', 'Retry-After': String(limit.retryAfter) },
    },
  )
}

/**
 * Envelope do `POST /api/payments/mercadopago/initiate` do plugin, antes de ele ler o corpo:
 *
 * 0. Marca a chegada do pedido (`markArrival`): o corte da tentativa conta dela.
 * 1. Sem conta (a sessão caiu: o cookie vencido, a saída noutra aba ou noutro aparelho; ou o pedido
 *    de outro site, que o Payload lê sem o cookie), ou com o e-mail por confirmar: 401 `login` no
 *    formato do pagamento, sem ler o corpo. Só compra quem tem conta (D-0036); sem isto, o plugin
 *    nem acha o carrinho da conta (o `findByID` dele confere o acesso) e responde 403 fora do
 *    formato, e a tela pedia "Tente de novo" em vez do login. É a mesma regra do `buyerOf`, que
 *    segue valendo para a Local API. Esse pedido gasta só o contador de fora do limite por IP
 *    (`paymentPix` com `OUTSIDE`, P-2078): passou dele, 429 no formato de erro do pagamento, com
 *    `Retry-After` e sem cache; sem o IP do cliente na loja no ar, 503 (P-1136). O limite da
 *    cliente, por IP e por conta, conta depois, no `initiatePayment`, quando o meio é conhecido.
 *    Com login, o limite geral da `/api` (`api`) antes de ler o corpo, no mesmo formato.
 *    Pedido da Local API (servidor e testes) não conta.
 * 2. Teto de bytes: o handler do plugin lê o corpo inteiro (`addDataAndFileToRequest`) antes do
 *    nosso Zod. Lê uma cópia do corpo só até o teto (`readBody`: recusa pelo `Content-Length` e
 *    conta os bytes, porque ele pode faltar ou mentir); acima dele, 413, sem chamar o plugin.
 *    Dentro do teto, o original segue inteiro para o plugin. Pedido da Local API (sem corpo de
 *    rede) passa.
 */
const withGuard = (endpoint: Endpoint): Endpoint => ({
  ...endpoint,
  handler: async (req) => {
    markArrival(req)
    const user = req.user as User | null | undefined
    if (req.payloadAPI !== 'local' && (!user || user.emailUnconfirmed)) {
      void req.body?.cancel().catch(() => undefined)
      const limit = req.headers
        ? await consumeLimit(req.payload, 'paymentPix', req.headers, OUTSIDE)
        : ({ ok: true } as const)
      if (!limit.ok) return limitedPayment(limit)
      return Response.json(
        { error: true, status: 401, message: LOGIN, code: 'login' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } },
      )
    }
    // Logada, o limite geral da `/api` (`api`, que o `withApiGuard` deixa para este envelope)
    // antes de ler o corpo: o pedido que o plugin recusa antes do adaptador (corpo grande, carrinho
    // de outra conta, corpo torto) também conta. Os da cliente vêm depois, no `initiatePayment`.
    if (req.payloadAPI !== 'local' && req.headers) {
      const limit = await consumeLimit(req.payload, 'api', req.headers)
      if (!limit.ok) {
        void req.body?.cancel().catch(() => undefined)
        return limitedPayment(limit)
      }
    }
    const copy = req.clone?.()
    if (copy && (await readBody(copy, MAX_JSON_BODY_BYTES)) === null) {
      // Larga o resto do corpo sem ler nem esperar (a ponta travada pelo leitor recusa, e
      // tudo bem): a resposta não depende disso.
      void Promise.allSettled([copy.body?.cancel(), req.body?.cancel()])
      return Response.json({ error: true, status: 413, message: TOO_LARGE }, { status: 413 })
    }
    return endpoint.handler(req)
  },
})

/**
 * Plugin do Payload, depois do e-commerce (que cria o endpoint): põe o envelope (limite e
 * teto) no initiate do Mercado Pago. Para na subida se o endpoint não existir: sem o
 * envelope, o corpo voltaria a ser lido sem teto e sem limite.
 */
export function guardInitiate(config: Config): Config {
  const initiate = config.endpoints?.find((e) => e.path === PATH && e.method === 'post')
  if (!config.endpoints || !initiate) {
    throw new Error(`Endpoint POST ${PATH} do plugin de e-commerce não encontrado.`)
  }
  return {
    ...config,
    endpoints: config.endpoints.map((e) => (e === initiate ? withGuard(e) : e)),
  }
}
