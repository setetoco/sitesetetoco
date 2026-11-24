import type { Config, Endpoint } from 'payload'

import { MAX_JSON_BODY_BYTES, readBody } from '@/lib/http/readBody'

const PATH = '/payments/mercadopago/initiate'
/** A mesma mensagem da entrada inválida do `initiatePayment`. */
const TOO_LARGE = 'Dados de pagamento inválidos.'

/**
 * Envelope do `POST /api/payments/mercadopago/initiate` do plugin: o handler dele lê
 * o corpo inteiro (`addDataAndFileToRequest`) antes do nosso Zod, então o teto de
 * bytes vem antes. Lê uma cópia do corpo só até o teto (`readBody`: recusa pelo
 * `Content-Length` e conta os bytes, porque ele pode faltar ou mentir); acima dele,
 * 413 no formato de erro do pagamento, sem chamar o plugin. Dentro do teto, o
 * original segue inteiro para o plugin. Pedido da Local API (sem corpo de rede) passa.
 */
const withBodyCap = (endpoint: Endpoint): Endpoint => ({
  ...endpoint,
  custom: { ...endpoint.custom, maxBodyBytes: MAX_JSON_BODY_BYTES },
  handler: async (req) => {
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
 * Plugin do Payload, depois do e-commerce (que cria o endpoint): põe o envelope do
 * teto no initiate do Mercado Pago. Para na subida se o endpoint não existir: sem o
 * envelope, o corpo voltaria a ser lido sem teto.
 */
export function capInitiateBody(config: Config): Config {
  const initiate = config.endpoints?.find((e) => e.path === PATH && e.method === 'post')
  if (!config.endpoints || !initiate) {
    throw new Error(`Endpoint POST ${PATH} do plugin de e-commerce não encontrado.`)
  }
  return {
    ...config,
    endpoints: config.endpoints.map((e) => (e === initiate ? withBodyCap(e) : e)),
  }
}
