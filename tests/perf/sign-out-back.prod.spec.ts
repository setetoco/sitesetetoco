import { createServer, request as forward, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import { devices, expect, test, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import { LOGOUT_COPY } from '../../src/app/(app)/logout/LogoutPage'
import { ACCOUNT_NAV_COPY } from '../../src/components/AccountNav/copy'
import config from '../../src/payload.config.js'
import { DESKTOP, GUIDE, openCartWithGuide } from '../helpers/cartE2e'
import { createFullAccount, deleteFullAccount, signInFromNewIp } from '../helpers/fullAccount'

/**
 * Sair da conta e apertar "Voltar": nada da conta volta à tela, nem por um quadro. Na loja de
 * produção, porque o dev manda `no-store` em toda página, e com a memória de voltar do navegador
 * (bfcache) ligada, como no aparelho da cliente: o Playwright a desliga. O Firefox dele nem deixa
 * ligar; lá, só à mão.
 */
const desktop = devices['Desktop Chrome']
test.use({
  viewport: DESKTOP,
  userAgent: desktop.userAgent,
  deviceScaleFactor: desktop.deviceScaleFactor,
  isMobile: false,
  hasTouch: false,
  launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] },
})

const EMAIL = `voltar-${Date.now()}@example.com`
const PASSWORD = 'senha-do-teste-do-voltar'
/** Um nome que não aparece em nenhum outro lugar da loja. */
const NAME = 'Zenaide'
let code: string
const reference = crypto.randomUUID()

test.beforeAll(async () => {
  test.setTimeout(120_000)
  const payload = await getPayload({ config })
  const account = { email: EMAIL, password: PASSWORD, name: `${NAME} Teste`, reference }
  code = await createFullAccount(payload, account)
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  await deleteFullAccount(await getPayload({ config }), EMAIL)
})

/**
 * Põe o vigia em toda página: ligado (`watch`), cada quadro desenhado com dado da
 * conta à vista fica anotado. O `innerText` não traz o que está com `visibility: hidden`.
 */
async function addWatcher(page: Page, more: string[] = []) {
  await page.addInitScript(
    (secrets) => {
      const look = () => {
        // Na própria /logout, a conta segue aberta até a resposta: o cabeçalho ainda a mostra.
        if (location.pathname === '/logout') return
        if (!document.body || localStorage.getItem('vigia') !== '1') return
        if (getComputedStyle(document.documentElement).opacity === '0') return
        const fields = [...document.querySelectorAll('input')].filter((field) =>
          field.checkVisibility({ visibilityProperty: true }),
        )
        // Os campos da "Entrar" ficam de fora: quem os preenche é o navegador (P-1230).
        const typed = location.pathname === '/login' ? [] : fields.map(({ value }) => value)
        const text = [document.body.innerText, ...typed].join('\n')
        const leaked = secrets.filter((secret) => text.includes(secret))
        if (leaked.length) localStorage.setItem('vazou', `${location.pathname}: ${leaked}`)
      }
      // Antes do `pageshow` da loja: o que ele acha é o que a página guardada mostraria.
      addEventListener('pageshow', look)
      const frame = () => (look(), void requestAnimationFrame(frame))
      requestAnimationFrame(frame)
    },
    [NAME, EMAIL, code, 'Avenida Paulista', ...more],
  )
}

/** Entra na conta, com o vigia. */
async function signIn(page: Page) {
  await addWatcher(page)
  const response = await signInFromNewIp(page, EMAIL, PASSWORD)
  expect(response.status()).toBe(200)
}

const watch = (page: Page) => page.evaluate(() => localStorage.setItem('vigia', '1'))

/** Lê a página por fora do Playwright, que perde o fio quando ela volta da memória. */
async function read<T>(page: Page, expression: string): Promise<T> {
  const session = await page.context().newCDPSession(page)
  try {
    const { result } = await session.send('Runtime.evaluate', { expression, returnByValue: true })
    return result.value as T
  } finally {
    await session.detach().catch(() => {})
  }
}

/**
 * No meio do "Voltar", a página que troca derruba a leitura: é "ainda não", e o `expect.poll`
 * tenta de novo (ele não repete quando a função lança).
 */
const readWhileLeaving = (page: Page, expression: string) =>
  read<boolean>(page, expression).catch((error: unknown) => {
    if (error instanceof Error && /navigated or closed|context was destroyed/i.test(error.message))
      return false
    throw error
  })

/** "Voltar": a página que vem da memória não avisa o Playwright, que esperaria até o fim do prazo. */
async function goBack(page: Page) {
  await page.evaluate(() => ((window as unknown as { deixada: boolean }).deixada = true))
  void page.goBack({ waitUntil: 'commit' }).catch(() => {})
  // Outra página, e não outro endereço: com a saída aberta, o servidor leva de novo à /logout.
  await expect
    .poll(() => readWhileLeaving(page, `document.readyState !== 'loading' && !window.deixada`))
    .toBe(true)
}

/** A tela de agora, parada, sem nada da conta; e nada dela apareceu desde o `watch`. */
async function expectNothingOfTheAccount(page: Page, path: string | RegExp) {
  await expect.poll(() => read<string>(page, 'location.pathname')).toMatch(path)
  await expect
    .poll(() => read<boolean>(page, `!!document.querySelector('header a[href="/login"]')`))
    .toBe(true)
  await expect.poll(() => read<string>(page, 'document.documentElement.style.visibility')).toBe('')
  expect(await read(page, `localStorage.getItem('vazou')`)).toBeNull()
}

/** Voltou antes de a saída terminar: a loja a conclui na /logout, e não sobra nem o login nem o pedido. */
async function expectSignedOutAtLast(page: Page) {
  await expect
    .poll(() => read<string>(page, `document.querySelector('main [role=status]')?.textContent`), {
      timeout: 10_000,
    })
    .toBe(LOGOUT_COPY.signedOut)
  await expectNothingOfTheAccount(page, /^\/logout$/)
  expect(await page.context().cookies()).toEqual([])
}

const signedOut = (page: Page) =>
  expect(page.getByRole('main').getByRole('status')).toHaveText(LOGOUT_COPY.signedOut)
const accountShown = (page: Page) =>
  expect(page.locator('header a[href="/account"]').first()).toBeAttached()

/** Entra pelo formulário da tela "Entrar", já aberta. */
async function submitSignIn(page: Page, email = EMAIL) {
  await page.getByLabel('E-mail').first().fill(email)
  await page.getByLabel('Senha', { exact: true }).first().fill(PASSWORD)
  await page.getByRole('main').getByRole('button', { name: 'Entrar', exact: true }).click()
  await page.waitForURL('**/account')
  await accountShown(page)
}

/** Sai pela tela aberta pelo endereço, que pergunta. */
async function signOutTyped(page: Page) {
  await page.goto('/logout')
  await page.getByRole('main').getByRole('button', { name: LOGOUT_COPY.confirm }).click()
}
/** Sai pelo "Sair" do menu da conta (`md` para cima) ou da gaveta (celular). */
async function signOutFromMenu(page: Page) {
  await page
    .getByRole('navigation', { name: ACCOUNT_NAV_COPY.settings })
    .getByRole('button', { name: ACCOUNT_NAV_COPY.signOut })
    .locator('visible=true')
    .click()
}

for (const [path, reducedMotion] of [
  ['/', 'no-preference'],
  ['/carrinho', 'no-preference'],
  // Com menos movimento no aparelho, o CSS da loja põe uma transição curta em tudo: esconder não pode
  // esperar por ela.
  ['/', 'reduce'],
] as const) {
  test(`sai pelo endereço /logout e volta a ${path} (movimento: ${reducedMotion}): nada da conta`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion })
    await signIn(page)
    await page.goto(path)
    await accountShown(page)
    await signOutTyped(page)
    await signedOut(page)
    await watch(page)
    await goBack(page)
    await expectNothingOfTheAccount(page, new RegExp(`^${path}$`))
    // Veio da memória, e a proteção a recarregou: sem isso, o teste passaria sem provar nada.
    expect(await read(page, `performance.getEntriesByType('navigation')[0].type`)).toBe('reload')
  })
}

// O carrinho e o CEP de antes do login passam à conta: depois de sair, a página de antes, ainda guardada,
// não pode mostrá-los.
test('monta o carrinho, entra, sai e volta à página de antes do login: nada dela', async ({
  page,
}) => {
  await addWatcher(page, [GUIDE.title])
  await openCartWithGuide(page)
  // Numa carga nova, como quem digita o endereço: é a que o navegador guarda.
  await page.goto('/carrinho')
  await expect(page.getByRole('main').getByRole('link', { name: GUIDE.title })).toBeVisible()
  await page.goto('/login')
  await submitSignIn(page)
  await signOutTyped(page)
  await signedOut(page)
  await watch(page)
  for (let i = 0; i < 4 && !/\/carrinho$/.test(await read(page, 'location.href')); i++)
    await goBack(page)
  await expectNothingOfTheAccount(page, /^\/carrinho$/)
  expect(await read(page, `performance.getEntriesByType('navigation')[0].type`)).toBe('reload')
})

test('sai pelo menu da conta e volta: "Entrar", nunca Minha conta nem o pedido', async ({
  page,
}) => {
  await signIn(page)
  await page.goto('/account')
  await page.getByRole('link', { name: `Ver pedido ${code}` }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Pedido ${code}`)
  await signOutFromMenu(page)
  await signedOut(page)
  await watch(page)
  // As 2 telas estavam na memória do Next.
  for (let i = 0; i < 2; i++) {
    await goBack(page)
    await expectNothingOfTheAccount(page, /^\/login$/)
  }
})

// A referência no endereço não basta para ver a compra (D-0093).
test('sai com a Confirmação de uma compra aberta e volta: "Entrar", nunca a compra', async ({
  page,
}) => {
  await signIn(page)
  await page.goto(`/checkout/confirmacao/${reference}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Pedido ${code} confirmado`)
  await signOutTyped(page)
  await signedOut(page)
  await watch(page)
  await goBack(page)
  await expectNothingOfTheAccount(page, /^\/login$/)
})

test('sai pela gaveta do celular e volta: nada da conta', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await signIn(page)
  await page.goto('/')
  await accountShown(page)
  await page.getByRole('banner').getByRole('button', { name: /menu/i }).click()
  await page.getByRole('dialog').getByRole('button', { name: ACCOUNT_NAV_COPY.signOut }).click()
  await signedOut(page)
  await watch(page)
  await goBack(page)
  await expectNothingOfTheAccount(page, /^\/$/)
})

test('internet lenta, "Voltar" antes de a saída terminar: a saída se conclui, sem nada da conta', async ({
  page,
}) => {
  await signIn(page)
  await page.goto('/orders')
  await page.getByRole('link', { name: `Ver pedido ${code}` }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Pedido ${code}`)
  // A resposta da saída demora 3 s: o servidor já tirou a conta, e a tela ainda não sabe.
  await page.route('**/conta/sair', async (route) => {
    const response = await route.fetch()
    await new Promise((resolve) => setTimeout(resolve, 3_000))
    await route.fulfill({ response }).catch(() => {})
  })
  await signOutFromMenu(page)
  await expect(page.getByRole('main').getByRole('status')).toHaveText(LOGOUT_COPY.leaving)
  await watch(page)
  await goBack(page)
  await expectSignedOutAtLast(page)
})

test('internet lenta, "Voltar" antes de o pedido de sair chegar ao servidor: a saída se conclui', async ({
  page,
}) => {
  await signIn(page)
  await page.goto('/account')
  await page.goto('/orders')
  await expect(page.getByRole('link', { name: `Ver pedido ${code}` })).toBeVisible()
  await page.route('**/conta/sair', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2_000))
    await route.continue().catch(() => {})
  })
  await signOutFromMenu(page)
  await expect(page.getByRole('main').getByRole('status')).toHaveText(LOGOUT_COPY.leaving)
  await watch(page)
  await goBack(page)
  await expectSignedOutAtLast(page)
})

// A página já aberta numa aba, com a conta saindo em outra (P-2075).
for (const [name, leave] of [
  ['pelo menu', signOutFromMenu],
  ['pelo endereço /logout', signOutTyped],
] as const) {
  test(`sai ${name} em outra aba: a página aberta desta sai da vista, e pede para entrar`, async ({
    page,
    context,
  }) => {
    await signIn(page)
    const purchase = await context.newPage()
    await addWatcher(purchase)
    await purchase.goto(`/checkout/confirmacao/${reference}`)
    await expect(purchase.getByRole('heading', { level: 1 })).toHaveText(
      `Pedido ${code} confirmado`,
    )
    await page.goto('/account')
    await leave(page)
    await signedOut(page)
    await expectNothingOfTheAccount(purchase, /^\/login$/)
  })
}

/** Internet ruim só nesta aba: o servidor mandou a página da conta, e o navegador não consegue ler quem é. */
async function openOrdersWithoutAnswer(page: Page) {
  let failed = 0
  await page.route('**/api/users/me', (route) => {
    failed++
    return route.fulfill({ status: 429, body: '{}' })
  })
  await page.goto('/orders')
  await expect(page.getByRole('link', { name: `Ver pedido ${code}` })).toBeVisible()
  // A leitura e as 2 novas tentativas: daqui em diante, a aba acha que é de uma visitante.
  await expect.poll(() => failed, { timeout: 15_000 }).toBeGreaterThanOrEqual(3)
  await expect(page.locator('header a[href="/login"]').first()).toBeAttached()
}

test('internet ruim numa aba, e a conta sai em outra: os pedidos somem da vista', async ({
  page,
  context,
}) => {
  await signIn(page)
  const orders = await context.newPage()
  await addWatcher(orders)
  await openOrdersWithoutAnswer(orders)
  await orders.unroute('**/api/users/me')
  await page.goto('/account')
  await signOutFromMenu(page)
  await signedOut(page)
  await watch(page)
  await expectNothingOfTheAccount(orders, /^\/login$/)
})

test('internet ruim numa aba, e ninguém sai: a página segue como estava, e os links funcionam', async ({
  page,
  context,
}) => {
  await signIn(page)
  const orders = await context.newPage()
  await openOrdersWithoutAnswer(orders)
  await orders.evaluate(() => ((window as unknown as { mesma: boolean }).mesma = true))
  // A cliente segue usando a outra aba, com a conta.
  await page.goto('/account')
  await accountShown(page)
  await page.goto('/carrinho')
  await accountShown(page)
  expect(await read(orders, 'document.documentElement.style.visibility')).toBe('')
  expect(await read(orders, 'window.mesma === true'), 'sem recarregar').toBe(true)
  await orders.getByRole('link', { name: `Ver pedido ${code}` }).click()
  await expect(orders.getByRole('heading', { level: 1 })).toHaveText(`Pedido ${code}`)
})

test('quem segue na conta volta à página como a deixou, sem recarregar', async ({ page }) => {
  await signIn(page)
  await page.goto('/carrinho')
  await accountShown(page)
  const cep = page.getByLabel('Calcular entrega')
  await cep.fill('0131')
  await page.evaluate(() => ((window as unknown as { mesma: boolean }).mesma = true))
  // Com o cursor num campo, o Chromium não guarda a página (`IgnoreEventAndEvict`): o foco num link.
  await page.locator('header a[href="/account"]').first().focus()
  await page.goto('/shop')
  await goBack(page)
  await expect.poll(() => read<string>(page, 'document.documentElement.style.visibility')).toBe('')
  expect(await read(page, 'window.mesma === true'), 'a mesma página, da memória').toBe(true)
  // O foco e o texto ficam onde estavam.
  expect(await read(page, `document.querySelector('main input').value`)).toMatch(/^0131/)
  expect(await read(page, `document.activeElement.getAttribute('href')`)).toBe('/account')
})

/** Um proxy na frente da loja que segura a resposta do 1º `POST /conta/sair`, como uma internet ruim. */
async function holdFirstSignOut() {
  let held: { reply: () => void; client: ServerResponse } | undefined
  let seen = 0
  const server = createServer((req, client) => {
    const first = req.method === 'POST' && req.url!.endsWith('/conta/sair') && ++seen === 1
    const store = forward(req.url!, { method: req.method, headers: req.headers }, (res) => {
      const reply = () => {
        client.writeHead(res.statusCode!, res.headers)
        res.pipe(client)
      }
      if (first) held = { reply, client }
      else reply()
    })
    store.on('error', () => client.destroy())
    req.pipe(store)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    isHeld: () => held !== undefined,
    /** Solta a resposta e espera ela chegar inteira ao navegador. */
    release: () =>
      new Promise<void>((resolve, reject) => {
        held!.client.once('finish', resolve)
        held!.client.once('close', () => reject(new Error('o navegador desistiu da resposta')))
        held!.reply()
      }),
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

// O pedido que o "Sair" adianta segue no ar depois de a página fechar: a resposta dele pode chegar com a
// cliente já de volta à conta.
test('a resposta atrasada da 1ª saída não tira quem já entrou de novo', async ({ browser }) => {
  const proxy = await holdFirstSignOut()
  const context = await browser.newContext({ proxy: { server: proxy.address } })
  try {
    const page = await context.newPage()
    await page.goto('/login')
    await submitSignIn(page)
    await signOutFromMenu(page)
    await signedOut(page)
    expect(proxy.isHeld()).toBe(true)
    await page.getByRole('main').getByRole('link', { name: LOGOUT_COPY.signIn }).click()
    await submitSignIn(page)
    await proxy.release()
    await page.reload()
    expect(new URL(page.url()).pathname).toBe('/account')
    await accountShown(page)
  } finally {
    await context.close()
    proxy.close()
  }
})

// A aba que a loja abriu para uma visitante também pode ter dados da conta que entrou em outra.
test.describe('a conta entra em outra aba, e depois sai', () => {
  // As entradas daqui não gastam o limite por IP e e-mail das de cima (5 em 15 minutos).
  const block = Math.floor(Math.random() * 0xffff).toString(16)
  test.use({ extraHTTPHeaders: { 'x-forwarded-for': `2001:db8:${block}::2` } })

  /** Uma aba aberta antes do login, em `path`, já confirmada como de visitante. */
  async function openAsVisitor(page: Page, path: string) {
    const answered = page.waitForResponse('**/api/users/me')
    await page.goto(path)
    await (await answered).finished()
    await expect(page.locator('header a[href="/login"]').first()).toBeAttached()
  }

  test('esta chegou a Minha conta por um link: some, e pede para entrar', async ({
    page,
    context,
  }) => {
    const other = await context.newPage()
    await addWatcher(other)
    await openAsVisitor(other, '/login')
    await page.goto('/login')
    await submitSignIn(page)
    await other.getByRole('main').getByRole('link', { name: /criar/i }).first().click()
    await expect(other.getByText(`O e-mail da conta é ${EMAIL}.`)).toBeVisible()
    await signOutFromMenu(page)
    await signedOut(page)
    await watch(page)
    await expectNothingOfTheAccount(other, /^\/login$/)
  })

  test('esta mostrava o carrinho de antes do login: some', async ({ page, context }) => {
    await openCartWithGuide(page)
    const other = await context.newPage()
    await addWatcher(other, [GUIDE.title])
    await openAsVisitor(other, '/carrinho')
    const line = other.getByRole('main').getByRole('link', { name: GUIDE.title })
    await expect(line).toBeVisible()
    await page.goto('/login')
    await submitSignIn(page)
    await signOutFromMenu(page)
    await signedOut(page)
    await expect(line).toHaveCount(0)
    await watch(page)
    await expectNothingOfTheAccount(other, /^\/carrinho$/)
  })

  test('esta só tem um formulário: quem entra em outra aba não apaga o que foi digitado', async ({
    page,
    context,
  }) => {
    const other = await context.newPage()
    await openAsVisitor(other, '/create-account')
    const name = other.getByRole('main').getByLabel('Nome completo')
    await name.fill('Maria das Dores')
    await page.goto('/login')
    await submitSignIn(page)
    await expect(name).toHaveValue('Maria das Dores')
    expect(await read(other, 'document.documentElement.style.visibility')).toBe('')
  })
})

for (const [name, fails] of [
  ['internet lenta', false],
  ['internet que falha e depois volta', true],
] as const) {
  test(`${name}: a conta sai em outra aba antes de os pedidos desta terminarem de abrir`, async ({
    page,
    context,
  }) => {
    await signIn(page)
    await page.goto('/account')
    const orders = await context.newPage()
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await orders.route('**/_next/static/**/*.js*', async (route) => {
      await held
      await route.continue().catch(() => {})
    })
    let failed = 0
    if (fails)
      await orders.route('**/api/users/me', (route) => {
        failed++
        return route.fulfill({ status: 429, body: '{}' })
      })
    await orders.goto('/orders', { waitUntil: 'commit' })
    await expect(orders.getByRole('link', { name: `Ver pedido ${code}` })).toBeVisible()
    await signOutFromMenu(page)
    await signedOut(page)
    release()
    if (fails) {
      // A leitura e as 2 novas tentativas.
      await expect.poll(() => failed, { timeout: 15_000 }).toBeGreaterThanOrEqual(3)
      await orders.unroute('**/api/users/me')
      await orders.waitForURL('**/login?**', { timeout: 15_000 })
    }
    await expectNothingOfTheAccount(orders, /^\/login$/)
  })
}

/** A Entrega da conta, com um nome digitado e ainda não enviado. */
async function typeDelivery(page: Page) {
  await page.goto('/checkout/entrega')
  const name = page.getByRole('main').getByLabel('Nome completo')
  await name.fill('Maria das Dores')
  await expect.poll(() => read<string>(page, DRAFT)).toContain('Maria das Dores')
  return name
}
const DRAFT = `sessionStorage.getItem('checkout_entrega')`

for (const [name, leaves] of [
  ['a conta sai enquanto esta aba está em outro site: o que foi digitado na Entrega sai', true],
  ['ninguém sai: o que foi digitado na Entrega continua', false],
] as const) {
  test(name, async ({ page, context }) => {
    await signIn(page)
    await page.goto('/account')
    const delivery = await context.newPage()
    const field = await typeDelivery(delivery)
    await delivery.goto('about:blank')
    if (leaves) {
      await signOutFromMenu(page)
      await signedOut(page)
      await delivery.goto('/')
      await expect.poll(() => read(delivery, DRAFT)).toBeNull()
    } else {
      await page.goto('/carrinho')
      await accountShown(page)
      await delivery.goto('/checkout/entrega')
      await expect(field).toHaveValue('Maria das Dores')
    }
  })
}

test('outra conta entra em outra aba: os pedidos desta passam a ser os dela', async ({
  page,
  context,
}) => {
  const payload = await getPayload({ config })
  const second = `segunda-${Date.now()}@example.com`
  try {
    const hers = await createFullAccount(payload, {
      email: second,
      password: PASSWORD,
      name: 'Belmira Teste',
    })
    await signIn(page)
    const orders = await context.newPage()
    await orders.goto('/orders')
    await expect(orders.getByRole('link', { name: `Ver pedido ${code}` })).toBeVisible()
    await accountShown(orders)
    await page.goto('/account')
    await signOutFromMenu(page)
    await signedOut(page)
    await page.getByRole('main').getByRole('link', { name: LOGOUT_COPY.signIn }).click()
    await submitSignIn(page, second)
    await expect(orders.getByRole('link', { name: `Ver pedido ${code}` })).toHaveCount(0)
    await orders.goto('/orders')
    await expect(orders.getByRole('link', { name: `Ver pedido ${hers}` })).toBeVisible()
  } finally {
    await deleteFullAccount(payload, second)
  }
})
