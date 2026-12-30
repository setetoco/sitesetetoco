import configPromise from '@payload-config'
import { getPayload, type Payload } from 'payload'

import { checkRole } from '@/access/utilities'
import { consumeLimit, type LimitResult, NO_CLIENT_IP, TOO_MANY_REQUESTS } from '@/lib/rateLimit'
import { clientIp } from '@/lib/rateLimit/clientIp'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { hasCronSecret } from '@/payments/jobs/access'
import type { User } from '@/payload-types'

/** Teto do corpo em JSON da `/api`: o maior salvamento do painel (página com muitos blocos) cabe. */
export const MAX_API_BODY_BYTES = 1_048_576
/** Teto do upload (multipart): uma foto do produto com folga. */
export const MAX_UPLOAD_BYTES = 10 * 1_048_576
/**
 * Teto do corpo nas escritas do carrinho: o maior que a loja manda (o carrinho novo com o 1º
 * item, as rotas de item do plugin) tem menos de 1 KB; 50 linhas cabem com folga.
 */
export const MAX_CART_BODY_BYTES = 16_384

/** Sem corpo e sem escrita: só o limite de leitura (`apiRead`). */
const READS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * O `initiate` tem guarda próprio (src/payments/mercadopago/initiateGuard.ts): conta um limite
 * antes de ler o corpo (sem login, o contador de fora do `paymentPix`; com login, este `api`) e
 * corta em 16 KB. Aqui ele seguiria lendo até 1 MB antes.
 */
const OWN_GUARD = '/api/payments/mercadopago/initiate'
/**
 * `POST` com estes cabeçalhos vira `GET` no Payload (`handleEndpoints`), que lê o corpo antes:
 * o guarda do `initiate` (só no `POST`) nem roda. Esse pedido passa pelo guarda geral.
 */
const METHOD_OVERRIDES = ['x-payload-http-method-override', 'x-http-method-override']
const hasOverride = (request: Request) => METHOD_OVERRIDES.some((name) => request.headers.has(name))
/** O `POST` que o Payload lê como `GET` (o valor exato, como em `handleEndpoints`): é leitura. */
const isReadOverride = (request: Request) =>
  request.method === 'POST' && METHOD_OVERRIDES.some((name) => request.headers.get(name) === 'GET')
/**
 * As rotas que rodam a fila. O agendador da hospedagem as chama a cada minuto com o
 * `CRON_SECRET`: com ele, não gasta o limite de leitura (o IP do agendador pode ser o de muitos
 * clientes). Sem ele, contam como qualquer leitura.
 */
const JOBS_ROUTES = new Set(['/api/payload-jobs/run', '/api/payload-jobs/handle-schedules'])
const isCronRun = (path: string, request: Request) =>
  JOBS_ROUTES.has(path.replace(/\/$/, '')) && hasCronSecret(request.headers)
/** O aviso do Mercado Pago: assinatura e janela de tempo próprias; não divide o limite geral. */
const WEBHOOK = '/api/payments/mercadopago/webhooks'
/**
 * O carrinho (`/api/carts` e tudo abaixo: criar, `PATCH`, as rotas de item do plugin): o limite
 * dele (`cart`) no lugar do geral, contado aqui, pelo IP do pedido. Dentro do Payload, as rotas
 * de item do plugin recriam o pedido sem os cabeçalhos quando o convidado manda o segredo no
 * corpo, e todos os convidados caíam numa chave só (`sem-ip`, P-1134).
 */
const isCart = async (args: { params: Promise<{ slug?: string[] }> }) =>
  // Pelo 1º segmento que o Next já decodificou (como o Payload acha a coleção): `/api/%63arts`
  // também é o carrinho.
  (await args.params).slug?.[0] === 'carts'
/** Os arquivos das fotos da loja: públicos, iguais para todos. */
const MEDIA_FILES = '/api/media/file/'
/**
 * A leitura de um arquivo de mídia sem o IP do cliente: é o otimizador de imagem do Next buscando
 * a foto no próprio servidor (o pedido interno vai sem cabeçalhos), o que só acontece fora de
 * produção: na loja no ar o otimizador não busca nada aqui (P-1718). Segue sem contar e sem a
 * recusa do pedido sem IP (P-1136); com IP, conta como qualquer leitura.
 */
const isInternalMediaRead = (path: string, request: Request) =>
  path.startsWith(MEDIA_FILES) && !clientIp(request.headers)
/**
 * Só as fotos recebem upload, e só o admin as envia: o teto maior não vale em outra rota nem para
 * quem não é admin (sem isso, qualquer um prende 10 MB de memória por pedido antes de o Payload
 * recusar; revisão de segurança da parte 6). A conta vem do próprio Payload (`payload.auth`: o
 * token assinado do cookie ou do cabeçalho, conferido como em toda rota), só no multipart das
 * fotos; token falso ou vencido, cliente ou falha: o teto geral.
 */
const isUpload = async (path: string, request: Request): Promise<boolean> => {
  const photos = path === '/api/media' || path.startsWith('/api/media/')
  if (!photos || !/^multipart\/form-data\b/i.test(request.headers.get('content-type') ?? '')) {
    return false
  }
  try {
    const payload = await getPayload({ config: configPromise })
    const { user } = await payload.auth({ headers: request.headers })
    return checkRole(['admin'], user as User | null)
  } catch {
    return false
  }
}

type RouteHandler = (
  request: Request,
  args: { params: Promise<{ slug?: string[] }> },
) => Promise<Response>

/**
 * O limite da `/api` (`api`, `apiRead` ou `cart`). Payload sem subir (banco fora): segue sem
 * contar, como no `limitRoute`.
 */
async function consumeApiLimit(
  request: Request,
  name: 'api' | 'apiRead' | 'cart',
): Promise<LimitResult> {
  let payload: Payload
  try {
    payload = await getPayload({ config: configPromise })
  } catch (error) {
    console.error('Limite de pedidos: Payload indisponível', safeErrorFields(error))
    return { ok: true }
  }
  return consumeLimit(payload, name, request.headers)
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
 * O navegador não guarda a resposta (D-0096): sem isto, o "Voltar" depois de sair da conta traz de volta
 * o nome, o carrinho e o endereço dela, que ele guardou. Em toda a `/api`, também nos erros e por cima do
 * que a rota disse: o Payload responde sem `Cache-Control`. Só a foto que veio (ou não mudou, 304) fica
 * como está. Numa resposta nova, porque a de um redirecionamento não aceita mudança.
 */
function neverStored(path: string, response: Response): Response {
  if (path.startsWith(MEDIA_FILES) && (response.ok || response.status === 304)) return response
  const headers = new Headers(response.headers)
  headers.set('Cache-Control', 'no-store')
  const { body, status, statusText } = response
  return new Response(body, { headers, status, statusText })
}

/**
 * Na frente de toda a `/api` do Payload (src/app/(payload)/api/[...slug]/route.ts):
 *
 * 1. Limite por IP: o de leitura (`apiRead`) no GET, HEAD, OPTIONS e no `POST` que vira `GET`;
 *    nas escritas, o geral (`api`, src/lib/rateLimit/), ou o do carrinho (`cart`) em
 *    `/api/carts`, no lugar dele. Passou do limite, 429 no formato de erro do Payload, com
 *    `Retry-After` e sem cache. Os outros limites próprios (login, cadastro, contato, pagamento)
 *    ficam nos hooks e endpoints de cada um. O webhook do Mercado Pago e o agendador da fila
 *    com o segredo não contam. Os tetos da leitura (`limit`, `depth`...) ficam dentro do Payload
 *    (src/lib/http/readCaps.ts), que monta a busca do pedido.
 * 2. Teto de bytes no corpo, antes de o Payload ler: ele lê o corpo inteiro antes da rota (até
 *    num `POST` com `X-Payload-HTTP-Method-Override: GET`). Acima do teto, 413 sem corpo. O
 *    teto maior só no upload das fotos; o menor, no carrinho.
 *
 * O `initiate` do pagamento segue direto: o guarda dele faz as duas coisas, na ordem certa.
 *
 * Nenhuma resposta fica guardada no navegador, menos as fotos (`neverStored`).
 */
export function withApiGuard(handler: RouteHandler): RouteHandler {
  const answer: RouteHandler = async (request, args) => {
    const path = new URL(request.url).pathname
    const read = READS.has(request.method)
    // Só o `POST` de verdade: outro método no mesmo caminho é um 404 do Payload, e conta.
    const post = request.method === 'POST' && !hasOverride(request)
    if (path === OWN_GUARD && post) return handler(request, args)
    const cart = await isCart(args)
    // O aviso do MP (só o `POST` de verdade, sem troca de método) e o agendador com o segredo
    // não contam.
    const exempt = read
      ? isCronRun(path, request) || isInternalMediaRead(path, request)
      : path === WEBHOOK && post
    if (!exempt) {
      const name = read || isReadOverride(request) ? 'apiRead' : cart ? 'cart' : 'api'
      const limit = await consumeApiLimit(request, name)
      if (!limit.ok) {
        void request.body?.cancel().catch(() => undefined)
        return Response.json(
          { errors: [{ message: limit.noIp ? NO_CLIENT_IP : TOO_MANY_REQUESTS }] },
          {
            status: limit.noIp ? 503 : 429,
            headers: { 'Cache-Control': 'no-store', 'Retry-After': String(limit.retryAfter) },
          },
        )
      }
    }
    if (read) return handler(request, args)
    const maxBytes = cart
      ? MAX_CART_BODY_BYTES
      : (await isUpload(path, request))
        ? MAX_UPLOAD_BYTES
        : MAX_API_BODY_BYTES
    if (await exceeds(request, maxBytes)) {
      void request.body?.cancel().catch(() => undefined)
      return new Response(null, { status: 413 })
    }
    return handler(request, args)
  }
  return async (request, args) =>
    neverStored(new URL(request.url).pathname, await answer(request, args))
}
