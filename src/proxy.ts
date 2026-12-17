import { type NextRequest, NextResponse } from 'next/server'

import { CSP_HEADER, contentSecurityPolicy, isStrictPath } from '@/lib/csp'

/**
 * - Outro site não tira a cliente da conta (D-0052, D4). O `/admin/logout` do Payload é rota
 *   pública do painel e sai sozinho ao abrir, para qualquer conta (o `/admin/logout-inactivity`
 *   leva ao login do painel, que segue o `?redirect=` até a saída): um link de fora o abriria e a
 *   cliente sairia da conta sem querer. Vindo de
 *   outro site (`Sec-Fetch-Site` diferente de `same-origin` e `none`), vai à `/logout` da loja,
 *   que pergunta antes de sair. O próprio painel, o endereço digitado e o navegador sem o
 *   cabeçalho seguem como antes. A `/logout` da loja e o `POST /conta/sair` se protegem sozinhos.
 * - A CSP de cada página da loja (`src/lib/csp.ts`, passo 4.7): no checkout e na conta, a rígida,
 *   com um nonce novo a cada pedido, que vai também ao Next pelo cabeçalho do pedido (ele o põe
 *   nos scripts dele; guia de CSP do Next); no resto, a básica. O painel fica com a dele.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl
  const site = request.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin' && site !== 'none' && isPanelLogout(pathname))
    return NextResponse.redirect(new URL('/logout', request.url))
  if (/^\/admin(?:\/|$)/.test(pathname)) return NextResponse.next()
  const dev = process.env.NODE_ENV === 'development'
  if (!isStrict(pathname)) {
    const response = NextResponse.next()
    response.headers.set(CSP_HEADER, contentSecurityPolicy({ dev }))
    return response
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const policy = contentSecurityPolicy({ nonce, dev })
  const requestHeaders = new Headers(request.headers)
  // O Next lê o nonce da CSP do pedido e prefere a `Content-Security-Policy` à Report-Only: uma
  // enviada pelo navegador não pode escolher o nonce que vai nos scripts.
  requestHeaders.delete('content-security-policy')
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set(CSP_HEADER, policy)
  const response = NextResponse.next({ request: { headers: requestHeaders } })
  response.headers.set(CSP_HEADER, policy)
  return response
}

/**
 * As telas do painel que levam à saída (`admin.routes` do Payload, sem mudança). O `[/#?]?` é
 * folga de propósito: o Next deixa `%3F`, `%23` e `%2F` codificados no segmento, e o Payload não
 * casa `logout%3F` (medido na revisão, 17/12/2026); se um dia casar, a trava já pega.
 */
const PANEL_LOGOUT = /^logout(?:-inactivity)?[/#?]?$/

/**
 * O `pathname` chega ainda codificado, e o Next decodifica o segmento do `[[...segments]]` antes
 * do Payload, que casa a rota sem ligar para maiúsculas: `/admin/%6Cogout` e `/admin/LOGOUT`
 * abrem a mesma tela (Claude Security, P-1725). Por isso a conferência é no caminho decodificado,
 * em minúsculas e sem segmentos vazios, e pega qualquer segmento depois de `admin` (o Payload só
 * abre a saída com 1 segmento). Também é folga: `/%61dmin/logout` dá 404 no Next, e `//` ou a
 * barra no fim levam 308 antes do proxy (a volta é conferida de novo). Decodificação inválida num
 * caminho que começa como o do painel: trata como saída, por segurança.
 */
function isPanelLogout(pathname: string): boolean {
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return /^\/+admin(?:\/|$)/i.test(pathname)
  }
  const [first, ...rest] = decoded.toLowerCase().split('/').filter(Boolean)
  return first === 'admin' && rest.some((segment) => PANEL_LOGOUT.test(segment))
}

/**
 * O `pathname` chega ainda codificado (`/%63heckout` é o `/checkout` para o Next): a rígida vale se
 * o caminho, cru ou decodificado, é da zona rígida. Decodificação inválida: rígida, por segurança.
 */
function isStrict(pathname: string): boolean {
  if (isStrictPath(pathname)) return true
  try {
    return isStrictPath(decodeURIComponent(pathname))
  } catch {
    return true
  }
}

/**
 * Fica de fora só o prefetch do `Link` (`next-router-prefetch`, dados do roteador: a navegação do
 * Next não troca a política do documento). O pré-carregamento do navegador (`Purpose: prefetch`)
 * passa: ele traz o documento que a navegação usa, que precisa da CSP e, na zona rígida, do nonce
 * (P-1192).
 */
export const config = {
  matcher: [
    '/admin/:path*',
    {
      source: '/((?!api(?:/|$)|admin(?:/|$)|_next/static|_next/image|favicon.ico).*)',
      missing: [{ type: 'header', key: 'next-router-prefetch' }],
    },
  ],
}
