import { type NextRequest, NextResponse } from 'next/server'

/**
 * Outro site não tira a cliente da conta (D-0052, D4). O `/admin/logout` (e o
 * `/admin/logout-inactivity`) do Payload é rota pública do painel e sai sozinho ao abrir, para
 * qualquer conta: um link de fora o abriria e a cliente sairia da conta sem querer. Vindo de
 * outro site (`Sec-Fetch-Site` diferente de `same-origin` e `none`), vai à `/logout` da loja, que
 * pergunta antes de sair. O próprio painel, o endereço digitado e o navegador sem o cabeçalho
 * seguem como antes. A `/logout` da loja e o `POST /conta/sair` se protegem sozinhos.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl
  const site = request.headers.get('sec-fetch-site')
  if (pathname.startsWith('/admin/logout') && site && site !== 'same-origin' && site !== 'none')
    return NextResponse.redirect(new URL('/logout', request.url))
  return NextResponse.next()
}

export const config = {
  matcher: ['/admin/:path*'],
}
