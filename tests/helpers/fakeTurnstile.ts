import type { Page } from '@playwright/test'

/** De onde a Cloudflare serve o Turnstile (o script e o desafio). */
export const TURNSTILE_HOST = 'challenges.cloudflare.com'

/**
 * O token que o `siteverify` aceita com a chave secreta de teste da Cloudflare
 * ("sempre passa"), a que o servidor usa fora de produção.
 */
const FAKE_TURNSTILE_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX'

/**
 * A API `window.turnstile` falsa, na parte que `useTurnstile` usa: `render` guarda o
 * widget, `execute` devolve o token de teste e `remove` o tira. `fake` diz ao teste
 * que é esta, não a da Cloudflare.
 */
const SCRIPT = `(() => {
  let next = 0
  const widgets = new Map()
  window.turnstile = {
    fake: true,
    render(_container, options) {
      const id = 'fake-' + ++next
      widgets.set(id, options)
      return id
    },
    execute(id) {
      const options = widgets.get(id)
      if (options) setTimeout(() => options.callback(${JSON.stringify(FAKE_TURNSTILE_TOKEN)}), 0)
    },
    remove(id) {
      widgets.delete(id)
    },
  }
})()`

/**
 * Troca o Turnstile da Cloudflare pelo falso nesta página (spec do checkout, Escolhas
 * 5: e2e sem rede de terceiros): todo pedido ao host dela é respondido aqui, com o
 * script falso, e nada sai do navegador. `served` lista o que foi respondido.
 */
export async function fakeTurnstile(page: Page): Promise<{ served: string[] }> {
  const served: string[] = []
  await page.route(`https://${TURNSTILE_HOST}/**`, (route) => {
    served.push(route.request().url())
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: SCRIPT })
  })
  return { served }
}
