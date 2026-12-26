import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { expect, test, type Page, type Response } from '@playwright/test'
import { getPayload } from 'payload'

import { LOGOUT_COPY } from '../../src/app/(app)/logout/LogoutPage'
import config from '../../src/payload.config.js'
import { createFullAccount, deleteFullAccount, signInFromNewIp } from '../helpers/fullAccount'

/**
 * Depois de sair da conta, o navegador não guarda nenhuma resposta com dado da cliente, e o "Voltar" não
 * mostra nada dela, nem com a página demorando a carregar. No Chromium e no Firefox, na loja de produção:
 * o dev manda `no-store` em tudo. Aqui a memória de voltar fica desligada, como a de um aparelho que já
 * descartou a página; ligada, é o `sign-out-back.prod.spec.ts`.
 */
// A imagem lenta vem de outra porta, que a CSP da loja barraria.
test.use({ bypassCSP: true })

const EMAIL = `guardado-${Date.now()}@example.com`
const PASSWORD = 'senha-do-teste-do-guardado'
const NAME = 'Zuleica'
const STREET = 'Rua do Endereço Salvo, 77'
const reference = crypto.randomUUID()
let code: string
let secrets: string[]
/** Segura a carga da página: a imagem que ela espera demora. */
let slow: Server | undefined
const SLOW_MS = 2_000

test.beforeAll(async () => {
  test.setTimeout(120_000)
  const account = { email: EMAIL, password: PASSWORD, name: `${NAME} Teste` }
  code = await createFullAccount(await getPayload({ config }), {
    ...account,
    street: STREET,
    reference,
  })
  secrets = [NAME, EMAIL, STREET, code, 'Avenida Paulista']
  slow = createServer((_, response) => {
    setTimeout(() => response.writeHead(404).end(), SLOW_MS)
  }).listen(0)
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  slow?.close()
  await deleteFullAccount(await getPayload({ config }), EMAIL)
})

const found = (text: string) => secrets.filter((secret) => text.includes(secret))

/**
 * Anota toda leitura da loja que traz um dado da cliente, ou o carrinho dela, até `stop`. Só `GET`: o
 * navegador não guarda a resposta dos outros. O corpo que ele já largou (a troca de página cancela o que
 * estava a caminho) é pedido de novo, com o mesmo login.
 */
function collectPersonal(page: Page) {
  const reading: Promise<{ response: Response; leaked: string[] }>[] = []
  const bodyOf = (response: Response) =>
    response.text().catch(async () => (await page.request.fetch(response.request())).text())
  const read = (response: Response) => {
    const type = response.headers()['content-type'] ?? ''
    if (response.request().method() !== 'GET' || response.status() >= 300) return
    if (!/json|html|x-component|text\/plain/.test(type)) return
    const cart = new URL(response.url()).pathname.startsWith('/api/carts/') ? ['carrinho'] : []
    reading.push(bodyOf(response).then((body) => ({ response, leaked: [...found(body), ...cart] })))
  }
  page.on('response', read)
  return {
    answers: async () => (await Promise.all(reading)).filter(({ leaked }) => leaked.length > 0),
    stop: () => page.off('response', read),
  }
}

const cartCount = (page: Page) =>
  page.locator('header [aria-label^="Carrinho, "]').first().getAttribute('aria-label')

/** O HTML da página e o que está nos campos: o que se vê e o que está escondido. */
const pageData = (page: Page) =>
  page.evaluate(() =>
    [
      document.documentElement.outerHTML,
      ...[...document.querySelectorAll('input')].map(({ value }) => value),
    ].join('\n'),
  )
/** O que o navegador responde só do que tem guardado, sem ir à loja. */
const storedOf = (page: Page, urls: string[]) =>
  page.evaluate(async (all) => {
    const kept: string[] = []
    for (const url of all) {
      const response = await fetch(url, { cache: 'only-if-cached', mode: 'same-origin' }).catch(
        () => null,
      )
      if (response?.ok) kept.push(new URL(url, location.origin).pathname)
    }
    return kept
  }, urls)

// Cada página com o dado dela que tem de estar lá antes de sair: sem ele, o teste não provaria nada.
for (const [name, path, shown] of [
  ['a home', () => '/', () => NAME],
  ['a loja', () => '/shop', () => NAME],
  ['o carrinho', () => '/carrinho', () => NAME],
  ['Minha conta', () => '/account', () => code],
  ['Meus pedidos', () => '/orders', () => code],
  ['o pedido', () => `/orders/${code}`, () => 'Avenida Paulista'],
  ['a Entrega', () => '/checkout/entrega', () => EMAIL],
  ['a Confirmação', () => `/checkout/confirmacao/${reference}`, () => code],
] as const) {
  test(`sai da conta com ${name} na tela: nada dela guardado, nem no "Voltar" lento`, async ({
    page,
  }) => {
    const personal = collectPersonal(page)
    expect((await signInFromNewIp(page, EMAIL, PASSWORD)).status()).toBe(200)
    await page.goto(path())
    await expect.poll(() => pageData(page)).toContain(shown())
    // E os 3 pedidos que trazem dado dela em toda página.
    await expect(async () => {
      const names = (await personal.answers()).map(
        ({ response }) => new URL(response.url()).pathname,
      )
      expect(names).toContain('/api/users/me')
      expect(names).toContain('/api/addresses')
      expect(names).toContainEqual(expect.stringContaining('/api/carts/'))
    }).toPass()
    await page.goto('/logout')
    await page.getByRole('main').getByRole('button', { name: LOGOUT_COPY.confirm }).click()
    await expect(page.getByRole('main').getByRole('status')).toHaveText(LOGOUT_COPY.signedOut)
    personal.stop()

    // 1. Toda resposta com dado dela, da `/api` ou não, mandou o navegador não guardar.
    const answers = await personal.answers()
    const kept = answers.filter(
      ({ response }) => !/\bno-store\b/.test(response.headers()['cache-control'] ?? ''),
    )
    expect
      .soft(
        kept.map(({ response, leaked }) => `${new URL(response.url()).pathname}: ${leaked}`),
        'respostas com dado da cliente sem `no-store`',
      )
      .toEqual([])
    // 2. E ele não guardou: pedida só do que está guardado, nenhuma delas responde.
    const urls = [...new Set(answers.map(({ response }) => response.url()))]
    expect.soft(await storedOf(page, urls), 'respostas da conta guardadas no navegador').toEqual([])
    // A prova de que a pergunta acima acha o que está guardado: a busca da loja, que pode ficar. As partes
    // de página do Next (RSC) ela não acha, porque variam por cabeçalho: quem as cobre é o item 1.
    const search = '/busca/sugestoes?q=vela'
    await page.evaluate(async (url) => (await fetch(url)).text(), search)
    expect(await storedOf(page, [search])).toEqual(['/busca/sugestoes'])

    // 3. "Voltar", com a página demorando a carregar: nada dela, na tela nem escondido no HTML.
    const { port } = slow!.address() as AddressInfo
    await page.addInitScript((url) => {
      new Image().src = url
    }, `http://localhost:${port}/lenta.gif`)
    await page.goBack({ waitUntil: 'load' })
    await expect(page.locator('body')).toBeVisible()
    const timing = await page.evaluate(() => {
      const [navigation] = performance.getEntriesByType(
        'navigation',
      ) as PerformanceNavigationTiming[]
      const me = performance
        .getEntriesByType('resource')
        .find(({ name }) => name.includes('/api/users/me'))
      return { type: navigation!.type, load: navigation!.loadEventStart, me: me?.startTime }
    })
    // Sem isto, o teste passaria sem ter provocado o caso: a volta, com a conta lida antes do fim da carga.
    expect(timing.type).toBe('back_forward')
    expect(timing.me).toBeLessThan(timing.load)
    const html = await pageData(page)
    // O código do pedido no endereço que ela mesma abriu fica no destino do "Entrar": não veio da loja.
    const address = decodeURIComponent(page.url())
    expect(
      found(html).filter((secret) => !address.includes(secret)),
      'dado da cliente na página depois de sair',
    ).toEqual([])
    if (!path().startsWith('/checkout'))
      expect(await cartCount(page)).not.toMatch(/Carrinho, [1-9]/)

    // 4. Nem no resto do que o navegador guarda da loja.
    const state = JSON.stringify([
      await page.context().storageState({ indexedDB: true }),
      await page.evaluate(async () => [{ ...sessionStorage }, await caches.keys()]),
    ])
    expect(found(state), 'dado da cliente no armazenamento').toEqual([])
    expect(await page.context().cookies()).toEqual([])
  })
}
