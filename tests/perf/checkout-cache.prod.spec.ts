import { expect, test, type APIResponse } from '@playwright/test'
import { STORE_URL } from '../helpers/storeUrl'

/**
 * Checkout sem cache no build de produção (`pnpm test:perf`; spec
 * docs/historico/superpowers/specs/2026-11-16-checkout-design.md, "Telas" 11). Só o build
 * mostra a regra do `next.config.ts`: no dev o Next já manda `no-store` em toda
 * página. No build, as telas do checkout saem a cada pedido (`force-dynamic` no layout) e, sem
 * a regra, com o cabeçalho do Next, não com o dela; uma que voltasse a ser gerada no build
 * sairia com `s-maxage`. A Confirmação (`/checkout/confirmacao/<referência>`, um nível abaixo)
 * também é da regra, e sem login leva a "Entrar" (D-0093).
 */
const base = STORE_URL
/** Uma referência no formato da tentativa (UUID). */
const REF = '7c1e2a52-5d0b-4c8e-9f7a-2b6f1d3e4a10'
const cacheControl = (response: APIResponse) => response.headers()['cache-control']

test('toda página do checkout responde com Cache-Control: no-store', async ({ request }) => {
  // `/checkout` é o 307 para a Entrega, e a Confirmação sem login, para "Entrar" (sem seguir: o
  // cabeçalho é o do próprio redirecionamento).
  for (const [path, status] of [
    ['/checkout', 307],
    ['/checkout/entrega', 200],
    ['/checkout/pagamento', 200],
    [`/checkout/confirmacao/${REF}`, 307],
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
