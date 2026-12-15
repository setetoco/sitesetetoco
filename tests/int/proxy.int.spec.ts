// @vitest-environment node
import { NextRequest } from 'next/server'
import { describe, expect, test } from 'vitest'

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

  test('só roda no painel', () => {
    expect(config.matcher).toEqual(['/admin/:path*'])
  })
})
