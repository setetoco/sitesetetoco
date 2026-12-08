import configPromise from '@payload-config'
import { getPayload, type Payload } from 'payload'

import { consumeLimit, type LimitResult, TOO_MANY_REQUESTS } from '@/lib/rateLimit'
import { safeErrorFields } from '@/lib/safeErrorFields'

/** Teto do corpo em JSON da `/api`: o maior salvamento do painel (página com muitos blocos) cabe. */
export const MAX_API_BODY_BYTES = 1_048_576
/** Teto do upload (multipart): uma foto do produto com folga. */
export const MAX_UPLOAD_BYTES = 10 * 1_048_576

/** Sem corpo e sem escrita: seguem direto. */
const READS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * O `initiate` tem guarda próprio (src/payments/mercadopago/initiateGuard.ts): conta o limite
 * do pagamento antes de ler o corpo e corta em 16 KB. Aqui ele seguiria lendo até 1 MB antes.
 */
const OWN_GUARD = '/api/payments/mercadopago/initiate'
/**
 * `POST` com estes cabeçalhos vira `GET` no Payload (`handleEndpoints`), que lê o corpo antes:
 * o guarda do `initiate` (só no `POST`) nem roda. Esse pedido passa pelo guarda geral.
 */
const METHOD_OVERRIDES = ['x-payload-http-method-override', 'x-http-method-override']
const hasOverride = (request: Request) => METHOD_OVERRIDES.some((name) => request.headers.has(name))
/** O aviso do Mercado Pago: assinatura e janela de tempo próprias; não divide o limite geral. */
const WEBHOOK = '/api/payments/mercadopago/webhooks'
/** Só as fotos recebem upload; o teto maior não vale em outra rota. */
const isUpload = (path: string, request: Request) =>
  (path === '/api/media' || path.startsWith('/api/media/')) &&
  /^multipart\/form-data\b/i.test(request.headers.get('content-type') ?? '')

type RouteHandler = (
  request: Request,
  args: { params: Promise<{ slug?: string[] }> },
) => Promise<Response>

/** O limite geral `api`. Payload sem subir (banco fora): segue sem contar, como no `limitRoute`. */
async function consumeApiLimit(request: Request): Promise<LimitResult> {
  let payload: Payload
  try {
    payload = await getPayload({ config: configPromise })
  } catch (error) {
    console.error('Limite de pedidos: Payload indisponível', safeErrorFields(error))
    return { ok: true }
  }
  return consumeLimit(payload, 'api', request.headers)
}

/** O corpo passa do teto? Pelo `Content-Length` e, como ele pode faltar ou mentir, contando. */
async function exceeds(request: Request, maxBytes: number): Promise<boolean> {
  if (Number(request.headers.get('content-length')) > maxBytes) return true
  if (!request.body) return false
  const reader = request.clone().body!.getReader()
  let bytes = 0
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    bytes += chunk.value.byteLength
    if (bytes > maxBytes) {
      void reader.cancel().catch(() => undefined)
      return true
    }
  }
  return false
}

/**
 * Na frente das escritas da `/api` do Payload (src/app/(payload)/api/[...slug]/route.ts):
 *
 * 1. Limite geral por IP (`api`, src/lib/rateLimit/): passou dele, 429 no formato de erro do
 *    Payload, com `Retry-After`. Os limites próprios (login, cadastro, contato, carrinho,
 *    pagamento) ficam nos hooks e endpoints de cada um. O webhook do Mercado Pago não conta.
 * 2. Teto de bytes no corpo, antes de o Payload ler: ele lê o corpo inteiro antes da rota (até
 *    num `POST` com `X-Payload-HTTP-Method-Override: GET`). Acima do teto, 413 sem corpo. O
 *    teto maior só no upload das fotos.
 *
 * O `initiate` do pagamento segue direto: o guarda dele faz as duas coisas, na ordem certa.
 */
export function withApiGuard(handler: RouteHandler): RouteHandler {
  return async (request, args) => {
    const path = new URL(request.url).pathname
    if (READS.has(request.method)) return handler(request, args)
    if (path === OWN_GUARD && !hasOverride(request)) return handler(request, args)
    if (path !== WEBHOOK) {
      const limit = await consumeApiLimit(request)
      if (!limit.ok) {
        void request.body?.cancel().catch(() => undefined)
        return Response.json(
          { errors: [{ message: TOO_MANY_REQUESTS }] },
          { status: 429, headers: { 'Retry-After': String(limit.retryAfter) } },
        )
      }
    }
    if (await exceeds(request, isUpload(path, request) ? MAX_UPLOAD_BYTES : MAX_API_BODY_BYTES)) {
      void request.body?.cancel().catch(() => undefined)
      return new Response(null, { status: 413 })
    }
    return handler(request, args)
  }
}
