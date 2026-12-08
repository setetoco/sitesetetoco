import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { z } from 'zod'

import { cepSchema } from '@/lib/brFields'
import { MAX_DB_ID, MAX_STOCK_IDS } from '@/lib/cart/rules'
import { MAX_JSON_BODY_BYTES, readBody } from '@/lib/http/readBody'
import { melhorEnvioEnv, viaCepBaseUrl } from '@/lib/shipping/env'
import { quoteCart } from '@/lib/shipping/quote'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { limitRoute } from '@/lib/rateLimit/route'

/**
 * Cotação do frete do carrinho: `POST /carrinho/frete` com
 * `{ cep, itens: [{ produto, variacao?, quantidade }] }`. A regra está em
 * `quoteCart` (src/lib/shipping/quote.ts); aqui só a validação do pedido e o
 * status de cada resposta. Só POST, sempre sem cache. Limite de pedidos por
 * IP: `limitRoute`.
 */

const id = z.number().int().min(1).max(MAX_DB_ID)

/** CEP com ou sem o hífen da máscara e espaços nas pontas; o resto vai ao `cepSchema`. */
const cep = z
  .string()
  .transform((value) => value.trim().replace(/^(\d{5})-(\d{3})$/, '$1$2'))
  .pipe(cepSchema)

const itens = z
  .array(z.object({ produto: id, variacao: id.optional(), quantidade: z.number().int().min(1) }))
  .min(1)
  .max(MAX_STOCK_IDS)

const requestSchema = z.object({ cep, itens })

const noStore = { 'Cache-Control': 'no-store' }

const STATUS = { itens: 400, naoEncontrado: 404, indisponivel: 503 } as const

const fail = (erro: 'cep' | keyof typeof STATUS) =>
  Response.json({ erro }, { status: erro === 'cep' ? 400 : STATUS[erro], headers: noStore })

export async function POST(request: Request): Promise<Response> {
  const limited = await limitRoute('shipping', request)
  if (limited) return limited
  let body: unknown
  try {
    // O maior pedido válido (CEP e `MAX_STOCK_IDS` itens) cabe com folga no teto.
    const text = await readBody(request, MAX_JSON_BODY_BYTES)
    if (text === null) return fail('itens')
    body = JSON.parse(text)
  } catch {
    return fail('itens')
  }
  const parsed = requestSchema.safeParse(body)
  if (!parsed.success) {
    // CEP primeiro: é o campo que o cliente corrige na tela.
    return fail(parsed.error.issues.some(({ path }) => path[0] === 'cep') ? 'cep' : 'itens')
  }

  try {
    const result = await quoteCart(await getPayload({ config: configPromise }), parsed.data, {
      fetch,
      melhorEnvio: melhorEnvioEnv(),
      viaCepBaseUrl: viaCepBaseUrl(),
      now: new Date(),
    })
    if (!result.ok) return fail(result.erro)
    return Response.json(result.body, { headers: noStore })
  } catch (error) {
    // Erro do banco ou variável faltando (só o nome dela): nada do pedido do cliente.
    console.error('Frete: cotação falhou', safeErrorFields(error))
    return fail('indisponivel')
  }
}
