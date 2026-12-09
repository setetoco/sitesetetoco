import { expect, test, type APIResponse } from '@playwright/test'

import { securityHeaders } from '../../securityHeaders'
import { STORE_URL } from '../helpers/storeUrl'

/**
 * Cabeçalhos de segurança no build de produção (`pnpm test:perf`): só aqui o HSTS aparece
 * (securityHeaders.ts). Vale para a loja, o painel, a API do Payload, o 404, o
 * redirecionamento feito por página (sem seguir: o cabeçalho é o da própria resposta) e o JS
 * do Next. Os redirecionamentos do `redirects.ts` saem sem eles: o Next não aplica o `headers()`
 * a eles (visto no PC em 09/12/2026); a resposta não tem corpo, e o HSTS vem nas outras.
 */
const expected = securityHeaders(true)

function expectSecurityHeaders(response: APIResponse, label: string) {
  const headers = response.headers()
  for (const { key, value } of expected)
    expect(headers[key.toLowerCase()], `${label} ${key}`).toBe(value)
  expect(headers, label).not.toHaveProperty('x-powered-by')
}

test('toda resposta leva os cabeçalhos de segurança e não diz o que roda por trás', async ({
  request,
}) => {
  expect(expected.map(({ key }) => key)).toContain('Strict-Transport-Security')
  const pages = [
    ['/', 200],
    ['/carrinho', 200],
    ['/admin/login', 200],
    ['/api/users/me', 200],
    ['/endereco-que-nao-existe', 404],
    // redirecionamento feito pela página do checkout
    ['/checkout', 307],
  ] as const
  let script: string | undefined
  for (const [path, status] of pages) {
    const response = await request.get(`${STORE_URL}${path}`, { maxRedirects: 0 })
    expect(response.status(), path).toBe(status)
    expectSecurityHeaders(response, path)
    if (path === '/') script = /src="(\/_next\/static\/[^"]+\.js)"/.exec(await response.text())?.[1]
  }
  // Redirecionamento do `redirects.ts`: só o destino e nada do que roda por trás.
  const old = await request.get(`${STORE_URL}/home`, { maxRedirects: 0 })
  expect(old.status(), '/home').toBe(308)
  expect(new URL(old.headers().location ?? '', STORE_URL).pathname, '/home').toBe('/')
  expect(old.headers(), '/home').not.toHaveProperty('x-powered-by')
  // O `nosniff` importa mais no JS: o arquivo da home, servido pelo Next.
  expect(script, 'JS da home').toBeDefined()
  const js = await request.get(`${STORE_URL}${script}`)
  expect(js.status()).toBe(200)
  expectSecurityHeaders(js, script!)
})
