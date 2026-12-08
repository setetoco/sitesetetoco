import configPromise from '@payload-config'
import { getPayload } from 'payload'

import { consumeLimit, TOO_MANY_REQUESTS } from '@/lib/rateLimit'

/** Teto do corpo em JSON da `/api`: o maior salvamento do painel (página com muitos blocos) cabe. */
export const MAX_API_BODY_BYTES = 1_048_576
/** Teto do upload (multipart): uma foto do produto com folga. */
export const MAX_UPLOAD_BYTES = 10 * 1_048_576

/** Sem corpo e sem escrita: seguem direto. */
const READS = new Set(['GET', 'HEAD', 'OPTIONS'])

type RouteHandler = (
  request: Request,
  args: { params: Promise<{ slug?: string[] }> },
) => Promise<Response>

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
 *    pagamento) ficam nos hooks e endpoints de cada um.
 * 2. Teto de bytes no corpo, antes de o Payload ler: ele lê o corpo inteiro antes da rota (até
 *    num `POST` com `X-Payload-HTTP-Method-Override: GET`). Acima do teto, 413 sem corpo.
 */
export function withApiGuard(handler: RouteHandler): RouteHandler {
  return async (request, args) => {
    if (READS.has(request.method)) return handler(request, args)
    const payload = await getPayload({ config: configPromise })
    const limit = await consumeLimit(payload, 'api', request.headers)
    if (!limit.ok) {
      void request.body?.cancel().catch(() => undefined)
      return Response.json(
        { errors: [{ message: TOO_MANY_REQUESTS }] },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfter) } },
      )
    }
    const upload = request.headers.get('content-type')?.startsWith('multipart/form-data')
    if (await exceeds(request, upload ? MAX_UPLOAD_BYTES : MAX_API_BODY_BYTES)) {
      void request.body?.cancel().catch(() => undefined)
      return new Response(null, { status: 413 })
    }
    return handler(request, args)
  }
}
