import { expect, test, type APIResponse } from '@playwright/test'

import { CSP_HEADER, contentSecurityPolicy } from '../../src/lib/csp'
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

/**
 * Passo 4.7: a CSP no build de produção. No checkout e na conta, um nonce novo a cada pedido, e
 * todo `<script>` da página com ele (o Next o põe sozinho na página feita na hora); na vitrine, a
 * básica, sem nonce.
 */
test('CSP: rígida com nonce em todo script no checkout e na conta; básica na vitrine', async ({
  request,
}) => {
  const header = CSP_HEADER.toLowerCase()
  for (const path of [
    '/checkout/entrega',
    '/login',
    '/forgot-password',
    '/reset-password',
    '/logout',
  ]) {
    const response = await request.get(`${STORE_URL}${path}`, { maxRedirects: 0 })
    expect(response.status(), path).toBe(200)
    const policy = response.headers()[header]
    const nonce = /'nonce-([^']+)'/.exec(policy ?? '')?.[1]
    expect(nonce, path).toBeDefined()
    expect(policy, path).toBe(contentSecurityPolicy({ nonce, dev: false }))
    const scripts = (await response.text()).match(/<script\b[^>]*>/g) ?? []
    expect(scripts.length, path).toBeGreaterThan(0)
    for (const tag of scripts) expect(tag, path).toContain(`nonce="${nonce}"`)
    const again = await request.get(`${STORE_URL}${path}`, { maxRedirects: 0 })
    expect(again.headers()[header], path).not.toBe(policy)
  }
  // O caminho codificado também é da zona rígida (o Next o decodifica).
  const encoded = await request.get(`${STORE_URL}/%63heckout/entrega`, { maxRedirects: 0 })
  expect(encoded.headers()[header]).toMatch(/'nonce-[^']+'/)
  for (const path of ['/', '/carrinho']) {
    const response = await request.get(`${STORE_URL}${path}`)
    expect(response.headers()[header], path).toBe(contentSecurityPolicy({ dev: false }))
  }
})

/**
 * P-1192: o 404 de endereço sem rota dentro da zona rígida leva o nonce em todo script (antes,
 * estático, nenhum: a política bloqueava todos); e o pré-carregamento do navegador
 * (`Purpose: prefetch`) sai com a CSP, porque o documento dele é o que a navegação usa.
 */
test('CSP: o 404 da zona rígida com nonce em todo script; o pré-carregamento com a CSP', async ({
  request,
}) => {
  const header = CSP_HEADER.toLowerCase()
  for (const path of ['/checkout/nao-existe', '/conta/nao-existe']) {
    const response = await request.get(`${STORE_URL}${path}`, { maxRedirects: 0 })
    expect(response.status(), path).toBe(404)
    const nonce = /'nonce-([^']+)'/.exec(response.headers()[header] ?? '')?.[1]
    expect(nonce, path).toBeDefined()
    const scripts = (await response.text()).match(/<script\b[^>]*>/g) ?? []
    expect(scripts.length, path).toBeGreaterThan(0)
    for (const tag of scripts) expect(tag, path).toContain(`nonce="${nonce}"`)
  }
  for (const path of ['/checkout/entrega', '/']) {
    const response = await request.get(`${STORE_URL}${path}`, {
      maxRedirects: 0,
      headers: { Purpose: 'prefetch' },
    })
    expect(response.headers()[header], path).toBeDefined()
  }
})
