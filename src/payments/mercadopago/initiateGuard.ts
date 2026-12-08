import type { Config, Endpoint } from 'payload'

import { MAX_JSON_BODY_BYTES, readBody } from '@/lib/http/readBody'
import { consumeLimit, TOO_MANY_REQUESTS } from '@/lib/rateLimit'

const PATH = '/payments/mercadopago/initiate'
/** A mesma mensagem da entrada inválida do `initiatePayment`. */
const TOO_LARGE = 'Dados de pagamento inválidos.'

/**
 * Envelope do `POST /api/payments/mercadopago/initiate` do plugin, antes de ele ler o corpo:
 *
 * 1. Limite de pedidos por IP (`payment`, src/lib/rateLimit/): passou dele, 429 no formato de
 *    erro do pagamento, com `Retry-After`, sem ler o corpo nem chamar o Turnstile ou o MP.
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
    if (req.payloadAPI !== 'local' && req.headers) {
      const limit = await consumeLimit(req.payload, 'payment', req.headers)
      if (!limit.ok) {
        void req.body?.cancel().catch(() => undefined)
        return Response.json(
          { error: true, status: 429, message: TOO_MANY_REQUESTS },
          { status: 429, headers: { 'Retry-After': String(limit.retryAfter) } },
        )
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
