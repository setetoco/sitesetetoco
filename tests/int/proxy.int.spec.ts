// @vitest-environment node
import { NextRequest } from 'next/server'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { describe, expect, test } from 'vitest'

import { CSP_HEADER, contentSecurityPolicy } from '@/lib/csp'
import { config, proxy } from '@/proxy'

/**
 * D-0052 (lote da parte 3, D4): outro site não tira a cliente da conta. O `/admin/logout` do
 * Payload é rota pública do painel e sai sozinho ao abrir: um link de fora para ele vai à
 * `/logout` da loja, que pergunta.
 */
const visit = (path: string, site?: string) =>
  proxy(
    new NextRequest(`http://localhost:3000${path}`, {
      headers: site ? { 'Sec-Fetch-Site': site } : {},
    }),
  )

describe('proxy', () => {
  test.each(['/admin/logout', '/admin/logout-inactivity', '/admin/logout?redirect=/x'])(
    '%s vindo de outro site: vai à /logout da loja',
    (path) => {
      for (const site of ['cross-site', 'same-site']) {
        const res = visit(path, site)
        expect(res.status).toBe(307)
        expect(new URL(res.headers.get('location')!).pathname).toBe('/logout')
      }
    },
  )

  // O Next decodifica o segmento antes do Payload, e o Payload casa a rota sem ligar para
  // maiúsculas: estes abrem a tela que sai da conta (Claude Security, P-1725).
  test.each([
    '/admin/%6Cogout',
    '/admin/%6c%6fgout-inactivity',
    '/admin/LOGOUT',
    '/admin/Logout-Inactivity',
  ])('%s (disfarçado) vindo de outro site: vai à /logout da loja', (path) => {
    const res = visit(path, 'cross-site')
    expect(res.status).toBe(307)
    expect(new URL(res.headers.get('location')!).pathname).toBe('/logout')
  })

  // Folga de propósito: hoje o Next ou o Payload já barram estes (404, 308 ou rota que não casa),
  // mas a trava não depende disso.
  test.each([
    '/%61dmin/logout',
    '/admin//logout',
    '/admin/%2Flogout',
    '/admin/logout%3F',
    '/admin/logout%23',
    '/admin/logout-inactivity%3F',
    '/admin/logout%2F',
  ])('%s vindo de outro site: também vai à /logout (folga)', (path) => {
    const res = visit(path, 'cross-site')
    expect(res.status).toBe(307)
    expect(new URL(res.headers.get('location')!).pathname).toBe('/logout')
  })

  test('caminho do painel com codificação inválida, de outro site: vai à /logout (na dúvida)', () => {
    const res = visit('/admin/%E0%A4%A', 'cross-site')
    expect(new URL(res.headers.get('location')!).pathname).toBe('/logout')
  })

  test('caminho da loja com codificação inválida, de outro site: segue (ganha a CSP)', () => {
    const res = visit('/produto/%E0%A4%A', 'cross-site')
    expect(res.headers.get('location')).toBeNull()
    expect(res.headers.get(CSP_HEADER)).not.toBeNull()
  })

  test.each(['/logout', '/produto/logout', '/admin/collections/logout-x'])(
    '%s de outro site: não é a saída do painel',
    (path) => {
      expect(visit(path, 'cross-site').headers.get('location')).toBeNull()
    },
  )

  test.each([
    ['o próprio painel', 'same-origin'],
    ['endereço digitado ou favorito', 'none'],
    ['navegador sem Sec-Fetch-Site', undefined],
  ])('%s: segue para o painel', (_, site) => {
    const res = visit('/admin/logout', site)
    expect(res.headers.get('location')).toBeNull()
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })

  test('o resto do painel não passa por ele', () => {
    const res = visit('/admin/collections/products', 'cross-site')
    expect(res.headers.get('location')).toBeNull()
  })

  test('o painel não ganha a CSP da loja (o Payload tem a dele)', () => {
    expect(visit('/admin/collections/products').headers.get(CSP_HEADER)).toBeNull()
  })

  test.each(['/administracao', '/admin-x'])('%s não é o painel: ganha a CSP da loja', (path) => {
    expect(visit(path).headers.get(CSP_HEADER)).not.toBeNull()
  })

  test.each([
    ['/admin/collections/products', true],
    ['/', true],
    ['/checkout/pagamento', true],
    ['/apito', true],
    ['/administracao', true],
    ['/api/users/me', false],
    ['/api', false],
    ['/_next/static/chunks/a.js', false],
    ['/_next/image', false],
    ['/favicon.ico', false],
  ])('%s: passa pelo proxy? %s', (path, expected) => {
    expect(unstable_doesMiddlewareMatch({ config, url: path })).toBe(expected)
  })

  // P-1192: o pré-carregamento do navegador (`Purpose: prefetch`) traz o documento que a
  // navegação usa; sem o proxy, ele saía sem a CSP (e, na zona rígida, sem nonce).
  test.each(['/checkout/pagamento', '/account', '/produto/vela'])(
    '%s: o pré-carregamento do navegador passa pelo proxy (o documento sai com a CSP)',
    (path) => {
      expect(
        unstable_doesMiddlewareMatch({ config, url: path, headers: { purpose: 'prefetch' } }),
      ).toBe(true)
    },
  )

  test('o prefetch do `Link` não passa (não precisa da CSP)', () => {
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: '/produto/vela',
        headers: { 'next-router-prefetch': '1' },
      }),
    ).toBe(false)
  })
})

/** Passo 4.7: a CSP de cada página (rígida no checkout e na conta; básica na vitrine). */
describe('proxy: CSP', () => {
  const nonceOf = (policy: string | null) => /'nonce-([^']+)'/.exec(policy ?? '')?.[1]

  test.each(['/checkout/pagamento', '/account', '/login'])(
    '%s: a política rígida com um nonce novo, que vai também ao Next pelo pedido',
    (path) => {
      const first = visit(path)
      const policy = first.headers.get(CSP_HEADER)
      const nonce = nonceOf(policy)
      expect(nonce).toMatch(/^[A-Za-z0-9+/]{32,}={0,2}$/)
      expect(policy).toBe(contentSecurityPolicy({ nonce, dev: false }))
      // O Next lê o nonce do cabeçalho do pedido (NextResponse.next com `request.headers`).
      expect(first.headers.get(`x-middleware-request-${CSP_HEADER.toLowerCase()}`)).toBe(policy)
      expect(first.headers.get('x-middleware-request-x-nonce')).toBe(nonce)
      expect(nonceOf(visit(path).headers.get(CSP_HEADER))).not.toBe(nonce)
    },
  )

  // O endereço com letras codificadas (`%63` é "c") abre a mesma página: nunca com a básica.
  test.each(['/%63heckout/entrega', '/%61ccount', '/checkout%2Fpagamento', '/%E0%A4%A'])(
    '%s: codificado (ou que não decodifica) → a política rígida',
    (path) => {
      expect(visit(path).headers.get(CSP_HEADER)).toContain("'nonce-")
    },
  )

  test('o cabeçalho de CSP que vem no pedido não chega ao Next (o nonce é só o da loja)', () => {
    const res = proxy(
      new NextRequest('http://localhost:3000/checkout/pagamento', {
        headers: { 'Content-Security-Policy': "script-src 'nonce-do-cliente'" },
      }),
    )
    const forwarded = res.headers.get('x-middleware-request-content-security-policy')
    expect(forwarded ?? '').not.toContain('nonce-do-cliente')
    expect(res.headers.get('x-middleware-override-headers')).toContain('content-security-policy')
  })

  test.each(['/', '/produto/vela', '/carrinho'])('%s: a política básica, sem nonce', (path) => {
    const res = visit(path)
    expect(res.headers.get(CSP_HEADER)).toBe(contentSecurityPolicy({ dev: false }))
    expect(res.headers.get('x-middleware-request-x-nonce')).toBeNull()
  })
})
