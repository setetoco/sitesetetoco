import { expect, test, type APIResponse } from '@playwright/test'
import { STORE_URL } from '../helpers/storeUrl'

/**
 * Checkout sem cache no build de produção (`pnpm test:perf`; spec
 * docs/historico/superpowers/specs/2026-11-16-checkout-design.md, "Telas" 11). Só o build
 * mostra a regra do `next.config.ts`: no dev o Next já manda `no-store` em toda
 * página, e no build a Entrega e o Pagamento são pré-renderizados (sem a regra, saem
 * com `s-maxage`).
 */
const base = STORE_URL
const cacheControl = (response: APIResponse) => response.headers()['cache-control']

test('toda página do checkout responde com Cache-Control: no-store', async ({ request }) => {
  // `/checkout` é o 307 para a Entrega (sem seguir: o cabeçalho é o do próprio redirecionamento).
  for (const [path, status] of [
    ['/checkout', 307],
    ['/checkout/entrega', 200],
    ['/checkout/pagamento', 200],
  ] as const) {
    const document = await request.get(`${base}${path}`, { maxRedirects: 0 })
    expect(document.status(), path).toBe(status)
    expect(cacheControl(document), path).toBe('no-store')
  }
  // A troca de tela dentro da loja busca o RSC do mesmo endereço.
  const rsc = await request.get(`${base}/checkout/entrega`, { headers: { RSC: '1' } })
  expect(rsc.headers()['content-type']).toContain('text/x-component')
  expect(cacheControl(rsc), 'RSC').toBe('no-store')
})

test('fora do checkout a regra não vale: o /carrinho segue com o cache dele', async ({
  request,
}) => {
  const response = await request.get(`${base}/carrinho`)
  expect(response.status()).toBe(200)
  expect(cacheControl(response)).not.toContain('no-store')
})
