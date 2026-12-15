import { type NextRequest, NextResponse } from 'next/server'

import { CSP_HEADER, contentSecurityPolicy, isStrictPath } from '@/lib/csp'

/**
 * - Outro site não tira a cliente da conta (D-0052, D4). O `/admin/logout` (e o
 *   `/admin/logout-inactivity`) do Payload é rota pública do painel e sai sozinho ao abrir, para
 *   qualquer conta: um link de fora o abriria e a cliente sairia da conta sem querer. Vindo de
 *   outro site (`Sec-Fetch-Site` diferente de `same-origin` e `none`), vai à `/logout` da loja,
 *   que pergunta antes de sair. O próprio painel, o endereço digitado e o navegador sem o
 *   cabeçalho seguem como antes. A `/logout` da loja e o `POST /conta/sair` se protegem sozinhos.
 * - A CSP de cada página da loja (`src/lib/csp.ts`, passo 4.7): no checkout e na conta, a rígida,
 *   com um nonce novo a cada pedido, que vai também ao Next pelo cabeçalho do pedido (ele o põe
 *   nos scripts dele; guia de CSP do Next); no resto, a básica. O painel fica com a dele.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl
  if (pathname.startsWith('/admin')) {
    const site = request.headers.get('sec-fetch-site')
    if (pathname.startsWith('/admin/logout') && site && site !== 'same-origin' && site !== 'none')
      return NextResponse.redirect(new URL('/logout', request.url))
    return NextResponse.next()
  }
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

export const config = {
  matcher: [
    '/admin/:path*',
    {
      source: '/((?!api(?:/|$)|admin(?:/|$)|_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
}
