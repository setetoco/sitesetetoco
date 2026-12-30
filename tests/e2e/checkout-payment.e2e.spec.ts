import { expect, test, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { FIXTURE_PRODUCTS } from '../helpers/catalogFixtures'
import { BUYER_CPF } from '../helpers/checkoutData'
import {
  asAccount,
  base,
  CART_READ,
  cartSummary,
  cartToDelivery,
  CUSTOMER_PASSWORD,
  deleteCheckoutCatalog,
  entrega,
  expectCheckoutWithoutScripts,
  expectDeliveryReady,
  expectNoAxeViolations,
  guideInCartPage,
  seedCheckoutCatalog,
  waitForFiniteAnimations,
} from '../helpers/checkoutE2e'
import { refreshPage } from '../helpers/devCache'
import { FAKE_DEVICE_ID, fakeMercadoPagoSdk } from '../helpers/fakeMercadoPagoSdk'
import { fakeTurnstile, TURNSTILE_HOST } from '../helpers/fakeTurnstile'
import { overflowingRight, smallTouchTargets } from '../helpers/touch'

/**
 * A tela do Pagamento num navegador de verdade, sem nenhuma cobrança no Mercado Pago (spec
 * docs/historico/superpowers/specs/2026-11-16-checkout-design.md, "Telas" 11, 12, 14 e 15).
 * O Melhor Envio e o ViaCEP são o servidor falso da porta 3999
 * (tests/helpers/fakeShipping.ts): 20040-020 (Rio de Janeiro/RJ) tem PAC R$ 24,90
 * (5 a 7 dias úteis) e SEDEX R$ 39,90.
 *
 * Cada teste põe o 13 na Pequena no carrinho da conta de uma cliente nova (só compra quem
 * tem conta, D-0036), num contexto novo, grava a Entrega no `sessionStorage` (como um F5 depois de preenchê-la; o formulário em si
 * é provado em checkout-delivery.e2e.spec.ts), abre a Entrega pelo "Finalizar compra",
 * digita o CPF (nunca guardado) e segue pelo "Continuar". Dados fictícios. O Turnstile
 * da Cloudflare é o falso (tests/helpers/fakeTurnstile.ts): nada vai à rede dela. O SDK do
 * Mercado Pago e o script de segurança dele também (tests/helpers/fakeMercadoPagoSdk.ts): o
 * Cartão monta o Brick falso, com a marcação do real, e a identificação do aparelho é a falsa.
 */
const pagamento = `${base}/checkout/pagamento`

/** A Entrega gravada; o e-mail é o da conta (só leitura na Entrega), posto no `openPayment`. */
const BUYER = {
  contact: { name: 'Maria da Silva', phone: '11987654321' },
  delivery: {
    postalCode: '20040020',
    street: 'Avenida Rio Branco',
    number: '156',
    complement: 'Sala 3',
    district: 'Centro',
    city: 'Rio de Janeiro',
    state: 'RJ',
  },
}
const PAC = 'Correios PAC, 5 a 7 dias úteis, R$ 24,90'

const startedAt = new Date()

test.beforeAll(async ({ request }) => {
  // A 1ª chamada ao Payload neste processo sobe o schema: pode passar de 30 s.
  test.setTimeout(120_000)
  await seedCheckoutCatalog(request)
  // Compila no dev as rotas que só este spec usa (o GET da cotação só compila a rota: 405).
  expect(await refreshPage(request, '/checkout/pagamento')).toBe(200)
  expect(await refreshPage(request, '/carrinho/frete')).toBe(405)
  // A rota do Pix aberto, que o Pagamento chama ao abrir (só POST: o GET só compila).
  expect(await refreshPage(request, '/checkout/pix-aberto')).toBe(405)
})

test.afterAll(async ({ request }) => {
  test.setTimeout(120_000)
  await deleteCheckoutCatalog(request, startedAt)
})

const recap = (page: Page) => page.locator('[data-slot="delivery-recap"]')
const methods = (page: Page) => page.getByRole('radiogroup', { name: 'Forma de pagamento' })
const cpfField = (page: Page) =>
  page.locator('main form').getByRole('textbox', { name: 'CPF', exact: true })
const pacOption = (page: Page) =>
  page.getByRole('radiogroup', { name: 'Opções de entrega' }).getByRole('radio', { name: PAC })
/** A linha "Entrega" do resumo do pedido (a partir de `lg`, à vista). */
const summaryShipping = (page: Page) =>
  cartSummary(page)
    .locator('p')
    .filter({ hasText: /^Entrega/ })
/**
 * Em px na página (com a rolagem), com as fontes já carregadas: o topo do rodapé e a base
 * da coluna da tarefa (o resumo da Entrega e as formas, também no esqueleto).
 */
const heights = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready
    const bottom = (el: Element | null | undefined) =>
      el!.getBoundingClientRect().bottom + window.scrollY
    const footer = document.querySelector('footer')!
    return {
      footer: footer.getBoundingClientRect().top + window.scrollY,
      task: bottom(document.querySelector('[data-slot="payment-task"]')),
    }
  })

/** Os produtos simples à venda do catálogo do e2e (o 01 ao 12): uma linha de cada. */
const SIMPLE_ON_SALE = FIXTURE_PRODUCTS.filter(
  ({ variants, draft, inventory }) => !variants && !draft && inventory > 0,
)

/**
 * Uma linha de cada produto simples à venda (`SIMPLE_ON_SALE`) no carrinho da conta, pela API
 * local (fora do Next, como o `markCartPurchased`). O navegador só as vê na carga nova seguinte
 * (o "Finalizar compra" abre a Entrega numa carga nova).
 */
async function addSimpleLines(page: Page) {
  const payload = await getPayload({ config })
  const cartID = Number(await page.evaluate(() => localStorage.getItem('cart')))
  const { docs } = await payload.find({
    collection: 'products',
    where: { slug: { in: SIMPLE_ON_SALE.map(({ slug }) => slug) } },
    depth: 0,
    limit: SIMPLE_ON_SALE.length,
    pagination: false,
  })
  expect(docs).toHaveLength(SIMPLE_ON_SALE.length)
  const cart = await payload.findByID({ collection: 'carts', id: cartID, depth: 0 })
  await payload.update({
    collection: 'carts',
    id: cartID,
    data: {
      items: [...(cart.items ?? []), ...docs.map(({ id }) => ({ product: id, quantity: 1 }))],
    },
    context: { disableRevalidate: true },
  })
}

/**
 * Do `/carrinho` ao Pagamento: a Entrega gravada (o PAC; o dia de chegada a cotação da
 * Entrega troca), o CPF digitado e "Continuar para o pagamento". Termina com a tela pronta.
 * `manyLines`: antes da Entrega, as linhas dos produtos simples também (`addSimpleLines`).
 * Devolve o Turnstile falso, já no lugar do da Cloudflare (`served`: o que ele respondeu),
 * e o SDK do Mercado Pago falso (`mercadoPago.served`).
 */
async function openPayment(page: Page, { manyLines = false } = {}) {
  const turnstile = await fakeTurnstile(page)
  const mercadoPago = await fakeMercadoPagoSdk(page)
  const email = await guideInCartPage(page)
  if (manyLines) await addSimpleLines(page)
  await page.evaluate(
    async (buyer) => {
      const me = (await (await fetch('/api/users/me')).json()) as { user: { id: number } }
      const shipping = {
        service: 'pac',
        seenCents: 2490,
        minDays: 5,
        maxDays: 7,
        chegaAte: '2026-01-01',
      }
      sessionStorage.setItem(
        'checkout',
        JSON.stringify({ version: 3, account: me.user.id, ...buyer, shipping }),
      )
    },
    { ...BUYER, email },
  )
  await cartToDelivery(page)
  await expect(pacOption(page)).toBeChecked()
  await cpfField(page).click()
  await cpfField(page).pressSequentially(BUYER_CPF)
  await page.getByRole('button', { name: 'Continuar para o pagamento' }).click()
  await expect(page).toHaveURL(pagamento)
  await expect(methods(page)).toBeVisible()
  return { served: turnstile.served, mercadoPago }
}

/** O `initiate` do pagamento: nos testes do cartão, respondido aqui (nada vai ao Mercado Pago). */
const INITIATE = '**/api/payments/mercadopago/initiate'

/** O lugar do Brick no painel do Cartão (o falso desenha a marcação do real dentro). */
const brick = (page: Page) => page.locator('[data-slot="card-brick"]')
/** O Cartão marcado, com o Brick (falso) pronto: o esqueleto saiu e o "Pagar" dele à vista. */
async function chooseCard(page: Page) {
  await methods(page).getByRole('radio', { name: 'Cartão de crédito' }).check()
  await expect(page.locator('[data-slot="card-skeleton"]')).toHaveCount(0)
  await expect(brick(page).getByRole('button', { name: 'Pagar' })).toBeVisible()
}

test.describe('Pagamento do checkout', () => {
  // Decisão do dono (07/12/2026): o segredo do carrinho de convidado nunca vai na URL (ficaria
  // no log da hospedagem); o provider do plugin, com o patch da loja, o manda no cabeçalho.
  // O convidado não paga mais (D-0036), mas ainda monta o carrinho e chega à Entrega (o bloco
  // da conta, com o resumo do carrinho): o caminho dele é esse, sem conta.
  test('carrinho de convidado, do produto à Entrega e numa carga nova do carrinho: nenhuma requisição leva o segredo do carrinho na URL; a leitura do carrinho o leva no cabeçalho', async ({
    page,
  }) => {
    const urls: string[] = []
    const headerSecrets: string[] = []
    page.on('request', (request) => {
      urls.push(request.url())
      const secret = request.headers()['x-cart-secret']
      if (secret) headerSecrets.push(secret)
    })
    await guideInCartPage(page, { guest: true })
    await page.goto(entrega)
    await expect(page.locator('[data-slot="account-gate"]')).toBeVisible()
    await expect(cartSummary(page)).toContainText('R$ 32,90')
    // Uma carga nova da página: o provider lê o carrinho salvo com o segredo do convidado
    const before = headerSecrets.length
    await page.goto(`${base}/carrinho`)
    await expect(cartSummary(page)).toBeVisible()
    await expect.poll(() => headerSecrets.length).toBeGreaterThan(before)
    const secret = await page.evaluate(() => localStorage.getItem('cart_secret'))
    expect(secret).toBeTruthy()
    expect(urls.filter((url) => url.includes(secret!) || /[?&]secret=/.test(url))).toEqual([])
    expect(headerSecrets).toContain(secret)
  })

  test('da Entrega ao Pagamento: o resumo da Entrega, nada marcado e o frete no resumo', async ({
    page,
  }) => {
    await openPayment(page)
    await expect(page).toHaveTitle(/^Pagamento — Finalizar compra/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pagamento')

    const lines = recap(page).locator('p')
    await expect(lines).toHaveText([
      'Entrega para Maria da Silva',
      'Avenida Rio Branco, 156, Sala 3 — Centro, Rio de Janeiro/RJ · CEP 20040-020',
      /^Correios PAC — 5 a 7 dias úteis · chega até \S+, \d{1,2} de \S+$/,
    ])
    // O dia de chegada é o da cotação da Entrega (o gravado antes dela era 01/01). Sem dígito
    // antes do 1: a cotação pode cair em 11, 21 ou 31 de janeiro.
    await expect(lines.nth(2)).not.toContainText(/(?<!\d)1 de jan\./)

    const radios = methods(page).getByRole('radio')
    await expect(radios).toHaveCount(2)
    await expect(methods(page).getByRole('radio', { name: 'Pix' })).not.toBeChecked()
    await expect(methods(page).getByRole('radio', { name: 'Cartão de crédito' })).not.toBeChecked()
    await expect(summaryShipping(page)).toHaveText('EntregaCorreios PAC R$ 24,90')
    await expect(cartSummary(page).getByText('Desconto Pix')).toHaveCount(0)

    // O rótulo inteiro marca a forma; com o Pix, o resumo dá o desconto.
    await methods(page).getByText('Aprovação na hora, direto no app do seu banco').click()
    await expect(methods(page).getByRole('radio', { name: 'Pix' })).toBeChecked()
    await expect(cartSummary(page).getByText('Desconto Pix')).toBeVisible()
  })

  test('"Alterar" volta à Entrega preenchida (o CPF também, ainda em memória)', async ({
    page,
  }) => {
    await openPayment(page)
    await recap(page).getByRole('link', { name: 'Alterar entrega' }).click()
    await expectDeliveryReady(page)
    await expect(pacOption(page)).toBeChecked()
    await expect(
      page.locator('main form').getByRole('textbox', { name: 'Rua / Avenida' }),
    ).toHaveValue(BUYER.delivery.street)
    await expect(cpfField(page)).toHaveValue('123.456.789-09')
  })

  test('o foco vai ao h1 da tela nova: Pagamento pelo "Continuar", Entrega pelo "Alterar"', async ({
    page,
  }) => {
    await openPayment(page)
    await expect(page.getByRole('heading', { level: 1, name: 'Pagamento' })).toBeFocused()
    await recap(page).getByRole('link', { name: 'Alterar entrega' }).click()
    await expect(page).toHaveURL(entrega)
    await expect(page.getByRole('heading', { level: 1, name: 'Entrega' })).toBeFocused()
  })

  test('sem JavaScript: o aviso, sem esqueleto; axe, toque e largura (1440 e 320 px)', async ({
    browser,
  }) => {
    await expectCheckoutWithoutScripts(browser, '/checkout/pagamento', {
      title: 'Pagamento',
      skeletonSlot: 'payment-skeleton',
    })
  })

  // G10c: a altura mínima da tela (o rodapé abaixo da 1ª tela) é para o resumo que cresce
  // quando o carrinho chega. Sem JavaScript nada chega: só o aviso, e o rodapé logo abaixo.
  test('sem JavaScript, em 1440 px, o rodapé fica à vista na 1ª tela', async ({ browser }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 1440, height: 900 },
    })
    try {
      const page = await context.newPage()
      await page.goto(pagamento)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pagamento')
      const footer = (await page.locator('footer').boundingBox())!
      // Inteiro na 1ª tela; com a página curta ele encosta no fim dela (o `body` ocupa a tela
      // toda e o `main` cresce: camada 5), então a borda de baixo pode ser a própria dobra.
      expect(footer.y).toBeLessThanOrEqual(900 - footer.height)
    } finally {
      await context.close()
    }
  })

  // G10c: a conta da altura mínima repete a altura do cabeçalho e das etapas do checkout
  // (`FOOTER_BELOW_FOLD`). Se uma delas mudar sem a conta, o rodapé sai da dobra: este teste acusa.
  test('em 1440 px, com a tela mais alta que o conteúdo, o rodapé começa na dobra', async ({
    page,
  }) => {
    await openPayment(page)
    await page.setViewportSize({ width: 1440, height: 1400 })
    await waitForFiniteAnimations(page)
    // O fim da tela (o `main`): a dobra mais 1 px da borda de baixo do cabeçalho, que a
    // conta não desconta. O rodapé vem depois da margem dele.
    const end = await page.evaluate(
      () => document.querySelector('main')!.getBoundingClientRect().bottom + window.scrollY,
    )
    expect(end).toBe(1400 + 1)
  })

  test('F5 no Pagamento (o CPF some): volta à Entrega com o foco no CPF', async ({ page }) => {
    await openPayment(page)
    await page.reload()
    await expectDeliveryReady(page)
    await expect(cpfField(page)).toBeFocused()
    await expect(cpfField(page)).toHaveValue('')
    // O resto da Entrega volta do `sessionStorage`.
    await expect(
      page.locator('main form').getByRole('textbox', { name: 'Rua / Avenida' }),
    ).toHaveValue(BUYER.delivery.street)
  })

  // A coluna da tarefa e o rodapé têm de bater nas duas larguras. No computador a tela
  // curta acabaria no resumo do pedido, e o esqueleto dele só reserva uma linha do pedido
  // com o nome numa linha (o carrinho ainda não chegou), enquanto o nome do produto do
  // e2e quebra em 4: por isso a tela tem altura mínima e o rodapé começa abaixo da 1ª
  // tela, onde nem um resumo mais alto que ela move algo à vista.
  for (const [width, height] of [
    [1440, 900],
    [320, 800],
  ]) {
    test(`o esqueleto reserva a altura da tela pronta (${width} px)`, async ({ page }) => {
      await openPayment(page)
      await page.setViewportSize({ width, height })
      await waitForFiniteAnimations(page)
      const ready = await heights(page)

      // F5 com a leitura do carrinho presa: a guarda espera e a tela fica no esqueleto, com o
      // resumo da Entrega já lido do `sessionStorage` (o mesmo texto, invisível).
      let release = () => {}
      const released = new Promise<void>((resolve) => (release = resolve))
      await page.route(CART_READ, async (route) => {
        if (route.request().method() === 'GET') await released
        await route.continue()
      })
      await page.reload()
      const skeleton = page.locator('[data-slot="payment-skeleton"]')
      await expect(skeleton).toBeVisible()
      await expect(skeleton).toContainText(BUYER.delivery.street)
      const loading = await heights(page)
      // Medido com o esqueleto ainda na tela.
      await expect(skeleton).toBeVisible()
      release()

      test.info().annotations.push({
        type: `alturas em ${width} px`,
        description: JSON.stringify({ esqueleto: loading, pronta: ready }),
      })
      const message = `esqueleto ${JSON.stringify(loading)}, pronta ${JSON.stringify(ready)}`
      expect(Math.abs(ready.task - loading.task), message).toBeLessThanOrEqual(2)
      expect(Math.abs(ready.footer - loading.footer), message).toBeLessThanOrEqual(2)
      if (width >= 1024) expect(loading.footer, message).toBeGreaterThanOrEqual(height)
    })
  }

  // O caso que o comentário acima promete (p:389): com muitos itens, o resumo pronto é bem mais
  // alto que o do esqueleto (que reserva uma linha), mas não passa da tela (rola por dentro), e o
  // rodapé, que ele empurra, segue abaixo da dobra nos dois. Nada à vista se move.
  test('em 1440 px, com muitos itens: o resumo pronto rola por dentro sem passar da tela; o rodapé fica abaixo da dobra no esqueleto e na tela pronta, e a coluna da tarefa não se move', async ({
    page,
  }) => {
    const [width, height] = [1440, 900]
    await openPayment(page, { manyLines: true })
    await page.setViewportSize({ width, height })
    await expect(cartSummary(page).getByRole('listitem')).toHaveCount(SIMPLE_ON_SALE.length + 1)
    await waitForFiniteAnimations(page)
    const ready = await heights(page)
    // O cartão do resumo (preso a 20 px do topo) e a caixa de dentro dele, a que rola.
    const summary = await cartSummary(page).evaluate((aside) => {
      const scroll = aside.firstElementChild!
      return {
        height: aside.getBoundingClientRect().height,
        scrolls: scroll.scrollHeight > scroll.clientHeight + 1,
      }
    })
    expect(summary.scrolls, 'o resumo rola por dentro (muitos itens)').toBe(true)
    expect(
      summary.height,
      'o resumo cabe na tela (menos 20 px em cima e embaixo)',
    ).toBeLessThanOrEqual(height - 40 + 1)

    // F5 com a leitura do carrinho presa: o esqueleto, como no teste acima.
    let release = () => {}
    const released = new Promise<void>((resolve) => (release = resolve))
    await page.route(CART_READ, async (route) => {
      if (route.request().method() === 'GET') await released
      await route.continue()
    })
    await page.reload()
    const skeleton = page.locator('[data-slot="payment-skeleton"]')
    await expect(skeleton).toBeVisible()
    const loading = await heights(page)
    // Medido com o esqueleto ainda na tela.
    await expect(skeleton).toBeVisible()
    release()

    const message = `esqueleto ${JSON.stringify(loading)}, pronta ${JSON.stringify(ready)}`
    expect(Math.abs(ready.task - loading.task), message).toBeLessThanOrEqual(2)
    expect(loading.footer, message).toBeGreaterThanOrEqual(height)
    expect(ready.footer, message).toBeGreaterThanOrEqual(height)
  })

  test('axe sem violações, sem forma, com o Pix e com o Cartão (1440 e 320 px)', async ({
    page,
  }) => {
    await openPayment(page)
    for (const choose of [null, 'Pix', 'Cartão de crédito']) {
      if (choose) {
        await page.setViewportSize({ width: 1440, height: 900 })
        await methods(page).getByRole('radio', { name: choose }).check()
      }
      await page.setViewportSize({ width: 1440, height: 900 })
      await expectNoAxeViolations(page)
      await page.setViewportSize({ width: 320, height: 800 })
      await expectNoAxeViolations(page)
    }
  })

  test('com o Pix, o Turnstile é o falso: nenhum pedido à Cloudflare sai do navegador', async ({
    page,
  }) => {
    const seen: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).host === TURNSTILE_HOST) seen.push(request.url())
    })
    const turnstile = await openPayment(page)
    await methods(page).getByRole('radio', { name: 'Pix' }).check()
    await expect(page.getByRole('button', { name: 'Gerar código Pix' })).toBeVisible()
    // o painel do Pix carregou o script: o falso, respondido aqui
    await expect
      .poll(() =>
        page.evaluate(() => (window as { turnstile?: { fake?: boolean } }).turnstile?.fake),
      )
      .toBe(true)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.filter((url) => !turnstile.served.includes(url))).toEqual([])
  })

  test('Cartão: o Brick (falso) aparece com o valor da tela; trocar para o Pix o desmonta; nada vai ao Mercado Pago', async ({
    page,
  }) => {
    const seen: string[] = []
    page.on('request', (request) => {
      if (/(^|\.)mercadopago\.com$|(^|\.)mlstatic\.com$/.test(new URL(request.url()).host)) {
        seen.push(request.url())
      }
    })
    const { mercadoPago } = await openPayment(page)
    await chooseCard(page)
    const bricks = () =>
      page.evaluate(() =>
        (
          window as unknown as {
            __fakeMercadoPago: {
              bricks: { settings: { initialization: { amount: number } }; unmounted: boolean }[]
            }
          }
        ).__fakeMercadoPago.bricks.map((b) => ({
          amount: b.settings.initialization.amount,
          unmounted: b.unmounted,
        })),
      )
    // R$ 32,90 do 13 na Pequena + PAC R$ 24,90: o Total do resumo
    await expect(cartSummary(page).getByText('R$ 57,80').first()).toBeAttached()
    expect(await bricks()).toEqual([{ amount: 57.8, unmounted: false }])
    await expect(brick(page).getByRole('textbox', { name: 'Número do cartão' })).toBeVisible()

    await methods(page).getByRole('radio', { name: 'Pix' }).check()
    await expect(brick(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Gerar código Pix' })).toBeVisible()
    expect(await bricks()).toEqual([{ amount: 57.8, unmounted: true }])
    expect(mercadoPago.served.length).toBeGreaterThan(0)
    expect(seen.filter((url) => !mercadoPago.served.includes(url))).toEqual([])
  })

  test('Cartão: "Pagar" aprovado → a Confirmação da tentativa, com o token e o CPF do titular, nunca o valor do Brick', async ({
    page,
  }) => {
    const bodies: Record<string, unknown>[] = []
    await page.route(INITIATE, (route) => {
      bodies.push(route.request().postDataJSON())
      return route.fulfill({
        json: { message: 'Pagamento iniciado.', reference: 'ref-e2e', status: 'approved' },
      })
    })
    await openPayment(page)
    await chooseCard(page)
    await brick(page).getByRole('button', { name: 'Pagar' }).click()
    // a Confirmação da tentativa (provada em checkout-confirmation.e2e.spec.ts): só a URL importa
    // aqui. 15 s: o `pnpm dev` pode compilar (ou recompilar) a rota na hora, e com a máquina
    // carregada isso passa dos 5 s.
    await expect(page).toHaveURL(`${base}/checkout/confirmacao/ref-e2e`, { timeout: 15_000 })
    expect(bodies).toHaveLength(1)
    expect(bodies[0]).toMatchObject({
      payment: {
        method: 'card',
        token: 'token-falso',
        paymentMethodID: 'master',
        installments: 1,
        holderCpf: BUYER_CPF,
      },
      payer: { cpf: BUYER_CPF },
      shipping: { service: 'pac', seenCents: 2490 },
      seenProductsCents: 3290,
    })
    expect(JSON.stringify(bodies[0])).not.toContain('57.8')
  })

  test('a identificação do aparelho (o script de segurança falso) vai no initiate do Pix e do Cartão', async ({
    page,
  }) => {
    const bodies: Record<string, unknown>[] = []
    await page.route(INITIATE, (route) => {
      bodies.push(route.request().postDataJSON())
      return route.fulfill({
        json: {
          error: true,
          status: 503,
          message:
            'Pagamento indisponível no momento. Nada foi cobrado. Tente de novo em alguns minutos.',
        },
      })
    })
    const { mercadoPago } = await openPayment(page)
    await methods(page).getByRole('radio', { name: 'Pix' }).check()
    // o painel baixou o script de segurança (o falso, respondido aqui), que criou a identificação
    await expect
      .poll(() =>
        page.evaluate(() => (window as { MP_DEVICE_SESSION_ID?: unknown }).MP_DEVICE_SESSION_ID),
      )
      .toBe(FAKE_DEVICE_ID)
    expect(mercadoPago.served.some((url) => new URL(url).host === 'www.mercadopago.com')).toBe(true)
    await page.getByRole('button', { name: 'Gerar código Pix' }).click()
    await expect.poll(() => bodies.length).toBe(1)

    await chooseCard(page)
    await brick(page).getByRole('button', { name: 'Pagar' }).click()
    await expect.poll(() => bodies.length).toBe(2)
    expect(
      bodies.map((body) => [(body.payment as { method: string }).method, body.deviceId]),
    ).toEqual([
      ['pix', FAKE_DEVICE_ID],
      ['card', FAKE_DEVICE_ID],
    ])
  })

  // Um pagamento por vez na tela (decisão do dono, 03/12/2026; G10a-1): com o "Pagar" do
  // Cartão sem resposta, o painel do Pix mostra o aviso do envio no lugar do botão de gerar.
  test('Cartão em envio, o Pix marcado: o aviso do envio no lugar do "Gerar código Pix"; axe 1440 e 320 px; recusado o cartão, o botão volta', async ({
    page,
  }, testInfo) => {
    const SENDING = 'Seu pagamento com cartão está sendo enviado. Aguarde a resposta.'
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route(INITIATE, async (route) => {
      await held
      await route.fulfill({
        json: {
          message: 'Pagamento iniciado.',
          reference: 'ref-e2e',
          status: 'rejected',
          recusa: 'banco',
        },
      })
    })
    await openPayment(page)
    await chooseCard(page)
    await brick(page).getByRole('button', { name: 'Pagar' }).click()
    await methods(page).getByRole('radio', { name: 'Pix' }).check()

    const pixPanel = page.locator('[data-slot="pix-panel"]')
    const notice = pixPanel.getByText(SENDING)
    await expect(notice).toBeVisible()
    // A região do "Ainda processando" do Pix, vazia, já na árvore de acessibilidade.
    await expect(page.getByRole('status').and(page.locator('[data-slot="pix-slow"]'))).toHaveCount(
      1,
    )
    await expect(pixPanel.getByRole('button', { name: 'Gerar código Pix' })).toHaveCount(0)

    for (const width of [1440, 320] as const) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 800 })
      await notice.scrollIntoViewIfNeeded()
      await waitForFiniteAnimations(page)
      await expectNoAxeViolations(page)
      expect(await smallTouchTargets(page, '[data-slot="pix-panel"]'), `${width} px`).toEqual([])
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        `rolagem lateral em ${width} px`,
      ).toBeLessThanOrEqual(0)
      await page.screenshot({ path: testInfo.outputPath(`pix-cartao-em-envio-${width}.png`) })
    }

    release()
    await expect(notice).toHaveCount(0)
    await expect(pixPanel.getByRole('button', { name: 'Gerar código Pix' })).toBeVisible()
  })

  // G10a-2 (decisões do dono de 03, 06 e 07/12/2026): o "Pagar" cuja resposta se perde. A
  // tela nunca diz "tente de novo" no cartão: "Conferir" pergunta pela tentativa do clique.
  test('Cartão: envio lento → "Ainda processando"; resposta perdida → a mensagem e "Conferir", sem o Brick; a tentativa ainda não gravada → segue conferindo; achou → a Confirmação; axe 1440 e 320 px', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000)
    const LOST = 'Não conseguimos confirmar se o pagamento passou. Não pague de novo.'
    const STILL = 'Ainda processando. Não feche esta página.'
    const clicks: string[] = []
    // Sem resposta por 14 s e então a conexão cai (o aviso dos 10 s aparece no meio).
    await page.route(INITIATE, async (route) => {
      clicks.push(route.request().postDataJSON().click)
      await new Promise((resolve) => setTimeout(resolve, 14_000))
      await route.abort('failed')
    })
    let attempt: Record<string, unknown> = { estado: 'nenhuma' }
    const asked: Record<string, unknown>[] = []
    await page.route('**/checkout/tentativa', (route) => {
      asked.push(route.request().postDataJSON())
      return route.fulfill({ json: attempt })
    })
    await page.route('**/checkout/estado?ref=ref-perdida', (route) =>
      route.fulfill({ json: { estado: 'pago', pedido: '7' } }),
    )
    await openPayment(page)
    await chooseCard(page)
    const panel = page.locator('[data-slot="card-panel"]')

    /** axe, toque, rolagem lateral e a foto do estado, em 1440 e 320 px. */
    async function check(name: string) {
      for (const width of [1440, 320] as const) {
        await page.setViewportSize({ width, height: width === 1440 ? 900 : 800 })
        await panel.scrollIntoViewIfNeeded()
        await waitForFiniteAnimations(page)
        await expectNoAxeViolations(page)
        expect(await smallTouchTargets(page, '[data-slot="card-panel"]'), `${width} px`).toEqual([])
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
          `rolagem lateral em ${width} px`,
        ).toBeLessThanOrEqual(0)
        await page.screenshot({ path: testInfo.outputPath(`${name}-${width}.png`) })
      }
    }

    await page.setViewportSize({ width: 1440, height: 900 })
    // A região do aviso está na árvore de acessibilidade desde antes (vazia): só assim o texto
    // que entra nela é lido (docs/04-frontend/formularios.md, Formulários 6).
    const region = page.getByRole('status').and(page.locator('[data-slot="card-slow"]'))
    await expect(region).toHaveCount(1)
    await expect(region).toHaveText('')
    await brick(page).getByRole('button', { name: 'Pagar' }).click()
    const slow = panel.getByRole('status').filter({ hasText: STILL })
    await expect(slow).toBeVisible({ timeout: 12_000 })
    await page.screenshot({ path: testInfo.outputPath('cartao-envio-lento-1440.png') })
    await page.setViewportSize({ width: 320, height: 800 })
    await slow.scrollIntoViewIfNeeded()
    await page.screenshot({ path: testInfo.outputPath('cartao-envio-lento-320.png') })

    await expect(panel.getByText(LOST)).toBeVisible({ timeout: 10_000 })
    await expect(brick(page)).toHaveCount(0)
    const conferir = panel.getByRole('button', { name: 'Conferir' })
    await expect(conferir).toBeVisible()
    await check('cartao-resposta-perdida')

    await conferir.click()
    // D-0049: sem marca no carrinho, a tela repete por até 10 s antes de concluir; a tentativa
    // gravada no meio disso é achada.
    await expect.poll(() => asked.length).toBeGreaterThan(0)
    expect(asked[0]).toMatchObject({ click: clicks[0] })

    attempt = { estado: 'encontrada', reference: 'ref-perdida' }
    await expect(page).toHaveURL(`${base}/checkout/confirmacao/ref-perdida`, { timeout: 15_000 })
    expect(clicks).toHaveLength(1)
  })

  test('frete recusado ao pagar → a Entrega, com a mensagem no cartão do envio e o foco nela; axe, toque e largura (1440 e 320 px)', async ({
    page,
  }) => {
    const GONE = 'Esta forma de envio não está mais disponível para o seu CEP. Escolha outra.'
    await page.route(INITIATE, (route) =>
      route.fulfill({
        json: { error: true, status: 409, code: 'frete_indisponivel', message: GONE },
      }),
    )
    await openPayment(page)
    await methods(page).getByRole('radio', { name: 'Pix' }).check()
    await page.getByRole('button', { name: 'Gerar código Pix' }).click()
    await expect(page).toHaveURL(entrega)
    // o aviso do cartão "Forma de envio" recebe o foco pelo código (fora do Tab)
    const message = page.locator('main form').locator('p[tabindex="-1"]').filter({ hasText: GONE })
    await expect(message).toBeVisible()
    await expect(message).toBeFocused()
    // o serviço guardado não volta marcado: ela escolhe de novo
    await expect(page.locator('main form').getByRole('radio', { checked: true })).toHaveCount(0)

    await page.setViewportSize({ width: 1440, height: 900 })
    await expectNoAxeViolations(page)
    await page.setViewportSize({ width: 320, height: 800 })
    await expectNoAxeViolations(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    expect(await smallTouchTargets(page, 'main form')).toEqual([])
  })

  test('Cartão: recusado → a mensagem do banco com o foco e o Brick pronto; axe 1440 e 320 px', async ({
    page,
  }) => {
    await page.route(INITIATE, (route) =>
      route.fulfill({
        json: {
          message: 'Pagamento iniciado.',
          reference: 'ref-e2e',
          status: 'rejected',
          recusa: 'limite',
        },
      }),
    )
    await openPayment(page)
    await chooseCard(page)
    await brick(page).getByRole('button', { name: 'Pagar' }).click()
    const message = page.locator('[data-slot="card-panel"] p[tabindex="-1"]')
    await expect(message).toHaveText(
      'O cartão não tem limite disponível para esta compra. Use outro cartão ou pague com Pix.',
    )
    await expect(message).toBeFocused()
    await expect(page).toHaveURL(pagamento)
    // o Brick volta ao formulário (a Promise do "Pagar" rejeitada), montado
    await expect
      .poll(() =>
        page.evaluate(() =>
          (
            window as unknown as {
              __fakeMercadoPago: { bricks: { submits: string[]; unmounted: boolean }[] }
            }
          ).__fakeMercadoPago.bricks.map((b) => ({ submits: b.submits, unmounted: b.unmounted })),
        ),
      )
      .toEqual([{ submits: ['rejeitou'], unmounted: false }])
    await expect(brick(page).getByRole('button', { name: 'Pagar' })).toBeVisible()

    await page.setViewportSize({ width: 1440, height: 900 })
    await expectNoAxeViolations(page)
    await page.setViewportSize({ width: 320, height: 800 })
    await expectNoAxeViolations(page)
  })

  test('Cartão de um tipo que a loja não aceita (débito, pré-pago): o aviso da loja, com o Brick na tela; axe e sem rolagem lateral em 1440 e 320 px', async ({
    page,
  }, testInfo) => {
    await openPayment(page)
    await chooseCard(page)
    // O que o Brick real avisa para o tipo excluído (tests/net/card-brick.net.spec.ts).
    await page.evaluate(() =>
      (
        window as unknown as {
          __fakeMercadoPago: {
            bricks: { settings: { callbacks: { onError: (error: unknown) => void } } }[]
          }
        }
      ).__fakeMercadoPago.bricks[0]!.settings.callbacks.onError({
        type: 'non_critical',
        cause: 'missing_payment_information',
        message: 'payment_method_not_in_allowed_types',
      }),
    )
    const notice = page
      .locator('[data-slot="card-panel"]')
      .getByText('Aceitamos só cartão de crédito. Use um cartão de crédito ou pague com Pix.')
    await expect(notice).toBeVisible()
    await expect(brick(page).getByRole('button', { name: 'Pagar' })).toBeVisible()

    for (const width of [1440, 320] as const) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 800 })
      await notice.scrollIntoViewIfNeeded()
      await expectNoAxeViolations(page)
      expect(await overflowingRight(page.locator('[data-slot="card-panel"]')), `${width} px`).toBe(
        0,
      )
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        `rolagem lateral em ${width} px`,
      ).toBeLessThanOrEqual(0)
      await page.screenshot({ path: testInfo.outputPath(`cartao-so-credito-${width}.png`) })
    }
  })

  test('Cartão: "sendo confirmado" → o Brick sai, sem "Pagar", e a tela espera a tentativa do servidor; axe 1440 e 320 px; confirmada → a Confirmação dela', async ({
    page,
  }) => {
    const CONFIRMING = 'Seu pagamento está sendo confirmado. Não pague de novo.'
    const ONGOING = 'ref-em-curso'
    await page.route(INITIATE, (route) =>
      route.fulfill({
        json: {
          error: true,
          status: 409,
          code: 'confirmando',
          message: CONFIRMING,
          details: { reference: ONGOING },
        },
      }),
    )
    // O estado da compra: "aguardando" até o teste dizer que a tentativa foi paga.
    let paid = false
    const asked: string[] = []
    await page.route(
      (url) => url.pathname === '/checkout/estado',
      (route) => {
        asked.push(new URL(route.request().url()).searchParams.get('ref') ?? '')
        return route.fulfill({ json: { estado: paid ? 'pago' : 'aguardando' } })
      },
    )
    await openPayment(page)
    await chooseCard(page)
    await brick(page).getByRole('button', { name: 'Pagar' }).click()

    const panel = page.locator('[data-slot="card-panel"]')
    const message = panel.locator('p[tabindex="-1"]')
    await expect(message).toHaveText(CONFIRMING)
    await expect(message).toBeFocused()
    await expect(brick(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Pagar' })).toHaveCount(0)
    await expect(panel.getByRole('button')).toHaveCount(0)
    await expect.poll(() => asked).toContain(ONGOING)
    await expect(page).toHaveURL(pagamento)

    await page.setViewportSize({ width: 1440, height: 900 })
    await expectNoAxeViolations(page)
    await page.setViewportSize({ width: 320, height: 800 })
    await expectNoAxeViolations(page)

    paid = true
    // a próxima consulta (a cada 5 s) vê a tentativa paga
    await expect(page).toHaveURL(`${base}/checkout/confirmacao/${ONGOING}`, { timeout: 15_000 })
    expect(new Set(asked)).toEqual(new Set([ONGOING]))
  })

  // P-1112 (opção 1 do dono): o 503 da tentativa anterior não confirmada; a tela pergunta à rota
  // `/checkout/anterior`, sem o Brick nem botão de pagar.
  test('Cartão: 503 `conferindo_anterior` → a mensagem, sem o Brick nem botão, e a tela pergunta pelo pagamento anterior; axe 1440 e 320 px; `livre` → "Tentar de novo" traz o Brick', async ({
    page,
  }) => {
    const PREVIOUS =
      'Estamos conferindo seu pagamento anterior. Não pague de novo. Se precisar, fale com a gente pelos contatos no fim da página.'
    const FREE = 'O pagamento anterior não foi concluído. Você pode pagar com o cartão ou com Pix.'
    await page.route(INITIATE, (route) =>
      route.fulfill({
        json: { error: true, status: 503, code: 'conferindo_anterior', message: PREVIOUS },
      }),
    )
    // O pagamento anterior: "conferindo" até o teste dizer que ele não cobra mais.
    let free = false
    const asked: unknown[] = []
    await page.route('**/checkout/anterior', (route) => {
      asked.push(route.request().postDataJSON())
      return route.fulfill({ json: { estado: free ? 'livre' : 'conferindo' } })
    })
    await openPayment(page)
    await chooseCard(page)
    await brick(page).getByRole('button', { name: 'Pagar' }).click()

    const panel = page.locator('[data-slot="card-panel"]')
    const message = panel.locator('p[tabindex="-1"]')
    await expect(message).toHaveText(PREVIOUS)
    await expect(message).toBeFocused()
    await expect(brick(page)).toHaveCount(0)
    await expect(panel.getByRole('button')).toHaveCount(0)
    await expect.poll(() => asked.length).toBeGreaterThan(0)
    expect(asked[0]).toEqual({ cartID: expect.any(Number) })

    await page.setViewportSize({ width: 1440, height: 900 })
    await expectNoAxeViolations(page)
    await page.setViewportSize({ width: 320, height: 800 })
    await expectNoAxeViolations(page)

    free = true
    // a próxima pergunta (a cada 5 s) vê o pagamento anterior livre
    await expect(message).toHaveText(FREE, { timeout: 15_000 })
    await panel.getByRole('button', { name: 'Tentar de novo' }).click()
    await expect(brick(page).getByRole('button', { name: 'Pagar' })).toBeVisible()
    await expect(page).toHaveURL(pagamento)
  })

  // T4 do item 5 da revisão da etapa 11: o cartão pausado pelo teto de recusas (D-0057), no
  // "Pagar" durante a pausa e na recusa que a atingiu: a frase da pausa, sem o Brick, e o Pix
  // segue; axe, toque e largura em 1440 e 320 px.
  for (const [name, answer, text] of [
    [
      'o "Pagar" durante a pausa (429 `cartao_pausado`)',
      {
        status: 429,
        json: {
          error: true,
          status: 429,
          code: 'cartao_pausado',
          message:
            'Por segurança, pausamos o pagamento com cartão depois de algumas tentativas recusadas. Pague com Pix ou tente o cartão mais tarde.',
        },
      },
      'Por segurança, pausamos o pagamento com cartão depois de algumas tentativas recusadas. Pague com Pix ou tente o cartão mais tarde.',
    ],
    [
      'a recusa que atingiu o teto, que pode ter cobrado (`conferir`)',
      {
        status: 200,
        json: {
          message: 'Pagamento iniciado.',
          reference: 'ref-e2e',
          status: 'rejected',
          recusa: 'conferir',
          cartaoPausado: true,
        },
      },
      'Antes de pagar de novo, confira no app do seu cartão se a compra foi aprovada. Por segurança, pausamos o pagamento com cartão depois de algumas tentativas recusadas. Se precisar, pague com Pix.',
    ],
  ] as const) {
    test(`Cartão pausado, ${name}: a frase da pausa com o foco, sem o Brick; o Pix segue; axe, toque e largura 1440 e 320 px`, async ({
      page,
    }) => {
      await page.route(INITIATE, (route) =>
        route.fulfill({ status: answer.status, json: answer.json }),
      )
      await openPayment(page)
      await chooseCard(page)
      await brick(page).getByRole('button', { name: 'Pagar' }).click()
      const panel = page.locator('[data-slot="card-panel"]')
      const message = panel.locator('p[tabindex="-1"]')
      await expect(message).toHaveText(text)
      await expect(message).toBeFocused()
      await expect(brick(page)).toHaveCount(0)
      await expect(panel.getByRole('button', { name: /tentar/i })).toHaveCount(0)
      await expect(page).toHaveURL(pagamento)
      for (const [width, height] of [
        [1440, 900],
        [320, 800],
      ] as const) {
        await page.setViewportSize({ width, height })
        await waitForFiniteAnimations(page)
        await expectNoAxeViolations(page)
        expect(await smallTouchTargets(page)).toEqual([])
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        )
      }
      await methods(page).getByRole('radio', { name: 'Pix' }).check()
      await expect(page.getByRole('button', { name: 'Gerar código Pix' })).toBeEnabled()
    })
  }

  // T1 do item 5 da revisão da etapa 11 (A2): o F5 no Pagamento com o cartão desta compra. A rota
  // de verdade tem os testes dela (`checkout-pix-open`); aqui, a tela com cada resposta.
  test('F5 com o cartão em curso ou já aprovado (a rota manda acompanhar) → a Confirmação dele', async ({
    page,
  }) => {
    await answerEstado(page, () => ({ estado: 'aguardando' }))
    await openPayment(page)
    await page.route('**/checkout/pix-aberto', (route) =>
      route.fulfill({
        json: { reference: 'ref-cartao-em-curso', acompanhar: true },
        headers: { 'Cache-Control': 'no-store' },
      }),
    )
    await page.reload()
    await expect(page).toHaveURL(`${base}/checkout/confirmacao/ref-cartao-em-curso`)
  })

  test('F5 com o desafio do banco ainda aberto → o Cartão marcado, "sendo confirmado" sem o Brick nem "Pagar"; axe 1440 e 320 px; pago → a Confirmação', async ({
    page,
  }) => {
    let paid = false
    const asked: string[] = []
    await page.route(
      (url) => url.pathname === '/checkout/estado',
      (route) => {
        asked.push(new URL(route.request().url()).searchParams.get('ref') ?? '')
        return route.fulfill({
          json: paid ? { estado: 'pago' } : { estado: 'aguardando', forma: 'card' },
          headers: { 'Cache-Control': 'no-store' },
        })
      },
    )
    await openPayment(page)
    await page.route('**/checkout/pix-aberto', (route) =>
      route.fulfill({
        json: {
          reference: 'ref-desafio',
          cartao: 'desafio',
          ate: new Date(Date.now() + 30 * 60_000).toISOString(),
        },
        headers: { 'Cache-Control': 'no-store' },
      }),
    )
    await page.reload()
    await expect(methods(page).getByRole('radio', { name: 'Cartão de crédito' })).toBeChecked()
    const panel = page.locator('[data-slot="card-panel"]')
    await expect(panel.locator('p[tabindex="-1"]')).toHaveText(
      'Seu pagamento está sendo confirmado. Não pague de novo.',
    )
    await expect(brick(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Pagar' })).toHaveCount(0)
    // a espera do desafio confere a cada 5 s, a primeira também (`now: false` no `CardChallenge`)
    await expect.poll(() => asked, { timeout: 15_000 }).toContain('ref-desafio')
    await page.setViewportSize({ width: 1440, height: 900 })
    await expectNoAxeViolations(page)
    await page.setViewportSize({ width: 320, height: 800 })
    await expectNoAxeViolations(page)
    paid = true
    await expect(page).toHaveURL(`${base}/checkout/confirmacao/ref-desafio`, { timeout: 15_000 })
  })

  // Sem nada a acompanhar, o F5 (o CPF some) volta à Entrega, como sem Pix aberto; o Pagamento
  // pergunta de novo ao abrir, e o aviso aparece ali.
  test('F5 com o cartão em análise há mais de 48 h (liberado) → a Entrega pede o CPF; de volta ao Pagamento, o aviso acima das formas, e as formas livres; axe 1440 e 320 px', async ({
    page,
  }) => {
    await openPayment(page)
    await page.route('**/checkout/pix-aberto', (route) =>
      route.fulfill({
        json: { reference: null, cartaoLiberado: true },
        headers: { 'Cache-Control': 'no-store' },
      }),
    )
    await page.reload()
    await expectDeliveryReady(page)
    await expect(cpfField(page)).toBeFocused()
    await cpfField(page).pressSequentially(BUYER_CPF)
    await page.getByRole('button', { name: 'Continuar para o pagamento' }).click()
    await expect(page).toHaveURL(pagamento)
    await expect(page.locator('[data-slot="card-released"]')).toHaveText(
      'Seu pagamento com cartão ainda está em análise no Mercado Pago. Se pagar de outro jeito e os dois forem aprovados, devolvemos um deles.',
    )
    await methods(page).getByRole('radio', { name: 'Pix' }).check()
    await expect(page.getByRole('button', { name: 'Gerar código Pix' })).toBeEnabled()
    await chooseCard(page)
    await expect(brick(page).getByRole('button', { name: 'Pagar' })).toBeVisible()
    await page.setViewportSize({ width: 1440, height: 900 })
    await expectNoAxeViolations(page)
    await page.setViewportSize({ width: 320, height: 800 })
    await expectNoAxeViolations(page)
  })

  test('Cartão: nada cortado e sem rolagem lateral (320 px)', async ({ page }) => {
    await openPayment(page)
    await chooseCard(page)
    await page.setViewportSize({ width: 320, height: 800 })
    await waitForFiniteAnimations(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    // nada do Brick passa do painel do cartão (o formulário dele pede 282 px)
    expect(await overflowingRight(brick(page), '[data-slot="card-panel"]')).toBe(0)
  })

  test('Pix com o código (à espera e sem conferir): nada cortado pela caixa da forma nem pela tela, "Copiar código" inteiro e com 44 px, o campo do código com 64 px ou mais (1440 e 320 px)', async ({
    page,
  }) => {
    // Um copia e cola do tamanho do real (o campo encolhe; o valor nunca alarga o painel).
    const qrCode = `00020101021226850014br.gov.bcb.pix2563qr.mercadopago.com/instore/o/v2/${'a'.repeat(36)}5204000053039865802BR5925Loja7Toco6014Rio de Janeiro62070503***6304ABCD`
    await page.route(INITIATE, (route) =>
      route.fulfill({
        json: {
          message: 'Pagamento iniciado.',
          reference: 'ref-e2e',
          status: 'pending',
          pix: {
            qrCode,
            qrCodeBase64:
              'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
            expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
            // o total do Pix do resumo (R$ 32,90 − 5% + R$ 24,90): sem ele, nenhum QR
            totalCents: 5616,
          },
        },
      }),
    )
    // O estado da compra: à espera; depois, a referência que o servidor não conhece (o
    // código fica, com "Não foi possível conferir" e "Tentar de novo").
    let known = true
    await page.route(
      (url) => url.pathname === '/checkout/estado',
      (route) =>
        known
          ? route.fulfill({
              json: { estado: 'aguardando' },
              headers: { 'Cache-Control': 'no-store' },
            })
          : route.fulfill({ status: 404, json: { error: true } }),
    )
    await openPayment(page)
    await methods(page).getByRole('radio', { name: 'Pix' }).check()
    await page.getByRole('button', { name: 'Gerar código Pix' }).click()
    const panel = page.locator('[data-slot="payment-panel"]')
    const copyButton = panel.getByRole('button', { name: 'Copiar código' })
    const expire = panel.getByText(/Vale até \d{2}:\d{2} \(horário de Brasília\)/)
    await expect(copyButton).toBeVisible()
    await expect(expire).toBeVisible()

    /**
     * Medido de verdade, com as fontes carregadas: o que passa da área à vista do painel (a
     * borda de dentro dele, a caixa da forma, que corta a sobra sem rolagem lateral, e a
     * tela), o botão e a validade inteiros (nem cortados por dentro), o tamanho do botão e a
     * largura do campo do código (encolhido demais, o código some sem nada passar da borda).
     */
    const measure = () =>
      panel.evaluate(async (box) => {
        await document.fonts.ready
        const style = getComputedStyle(box)
        const rect = box.getBoundingClientRect()
        const method = box.closest('[data-slot="payment-method"]')!.getBoundingClientRect()
        const left = Math.max(rect.left + parseFloat(style.paddingLeft), method.left, 0)
        const right = Math.min(
          rect.right - parseFloat(style.paddingRight),
          method.right,
          window.innerWidth,
        )
        const out = (el: Element) => {
          const r = el.getBoundingClientRect()
          return r.width > 0 && (r.left < left - 1 || r.right > right + 1)
        }
        const clipped = (el: Element) => el.scrollWidth > el.clientWidth + 1
        const button = [...box.querySelectorAll('button')].find(
          (b) => b.textContent?.trim() === 'Copiar código',
        )!
        const expire = box.querySelector('[data-slot="pix-result"] p[id$="expire"]')!
        const field = box.querySelector('input[aria-label="Código Pix copia e cola"]')!
        return {
          outside: [...box.querySelectorAll('*')]
            .filter(out)
            .map((el) => `${el.tagName.toLowerCase()} ${el.textContent?.trim().slice(0, 20)}`),
          button: { out: out(button), clipped: clipped(button) },
          expire: { out: out(expire), clipped: clipped(expire) },
          buttonHeight: button.getBoundingClientRect().height,
          fieldWidth: field.getBoundingClientRect().width,
        }
      })
    const fits = {
      outside: [],
      button: { out: false, clipped: false },
      expire: { out: false, clipped: false },
    }
    for (const state of ['à espera', 'sem conferir']) {
      if (state === 'sem conferir') {
        known = false
        await expect(panel.getByRole('button', { name: 'Tentar de novo' })).toBeVisible({
          timeout: 15_000,
        })
      }
      for (const [width, height] of [
        [1440, 900],
        [320, 800],
      ]) {
        await page.setViewportSize({ width, height })
        await waitForFiniteAnimations(page)
        const measured = await measure()
        expect(measured, `${state}, ${width} px`).toMatchObject(fits)
        expect(measured.buttonHeight, `${state}, ${width} px`).toBeGreaterThanOrEqual(44)
        expect(measured.fieldWidth, `${state}, ${width} px`).toBeGreaterThanOrEqual(64)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        )
        expect(await smallTouchTargets(page)).toEqual([])
      }
    }
  })

  // Plano do checkout (11/12/2026), "casos ruins": a sessão que cai no meio da compra (o login
  // vencido, a saída noutra aba ou noutro aparelho). Nada é respondido aqui: o servidor de verdade
  // recusa o `initiate` sem login (401 `login`) antes do anti-robô e de qualquer ida ao Mercado
  // Pago, e a tela tira a conta da memória e volta à Entrega, que pede o login (P-1151).
  test('sessão vencida no Pagamento: "Gerar código Pix" → 401 do servidor → a Entrega pede o login, com o mesmo carrinho; entrar de novo volta ao formulário com o e-mail da conta', async ({
    page,
  }) => {
    await openPayment(page)
    const me = (await (await asAccount(page, '/api/users/me')).json()) as {
      user?: { email?: string } | null
    }
    const email = me.user?.email
    expect(email, 'a conta logada').toBeTruthy()
    const [cartID] = await page.evaluate(() => [localStorage.getItem('cart')])

    // A sessão cai com a tela aberta: a saída de todas as sessões da conta (como noutro aparelho)
    // revoga o login no servidor; a tela ainda acha que está logada.
    const logout = await page.request.post(`${base}/api/users/logout?allSessions=true`, {
      headers: { Origin: base },
    })
    expect(logout.ok(), 'a saída das sessões').toBe(true)
    await methods(page).getByRole('radio', { name: 'Pix' }).check()
    const initiate = page.waitForResponse(INITIATE)
    await page.getByRole('button', { name: 'Gerar código Pix' }).click()
    const refused = await initiate
    expect(refused.status()).toBe(401)
    expect(await refused.json()).toMatchObject({ code: 'login' })

    await expect(page).toHaveURL(entrega)
    const gate = page.locator('[data-slot="account-gate"]')
    await expect(gate.getByRole('heading', { level: 2, name: 'Entrar' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Continuar para o pagamento' })).toHaveCount(0)
    // o mesmo carrinho, no resumo e no aparelho
    await expect(cartSummary(page)).toContainText('R$ 32,90')
    expect(await page.evaluate(() => localStorage.getItem('cart'))).toBe(cartID)

    await gate.getByLabel('E-mail', { exact: true }).fill(email!)
    await gate.getByLabel('Senha', { exact: true }).fill(CUSTOMER_PASSWORD)
    await gate.getByRole('button', { name: 'Entrar', exact: true }).click()
    await expectDeliveryReady(page)
    await expect(gate).toHaveCount(0)
    await expect(
      page.locator('main form').getByRole('textbox', { name: 'E-mail', exact: true }),
    ).toHaveValue(email!)
    await expect(cartSummary(page)).toContainText('R$ 32,90')
  })

  /** Um código Pix como o real (base64 de 1 px), com o total do Pix do resumo e a validade dada. */
  const pixCode = (validForMs: number) => ({
    qrCode: `00020101021226850014br.gov.bcb.pix2563qr.mercadopago.com/instore/o/v2/${'b'.repeat(36)}5204000053039865802BR5925Loja7Toco6014Rio de Janeiro62070503***6304ABCD`,
    qrCodeBase64:
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    expiresAt: new Date(Date.now() + validForMs).toISOString(),
    // R$ 32,90 − 5% + R$ 24,90
    totalCents: 5616,
  })
  /** O estado da compra respondido aqui: o que `reply` disser a cada pergunta. */
  const answerEstado = (page: Page, reply: () => object) =>
    page.route(
      (url) => url.pathname === '/checkout/estado',
      (route) => route.fulfill({ json: reply(), headers: { 'Cache-Control': 'no-store' } }),
    )

  // P-1106 (plano v3, passo 6): o Pix criado sem código. Textos do dono (17/12/2026, D-0063).
  test('Pix criado sem código: "Gerando seu código Pix…" com o foco; o Cartão bloqueado com o aviso; o código chega → o QR e "Copiar código"; axe e fotos 1440 e 320 px', async ({
    page,
  }, testInfo) => {
    const GENERATING = 'Gerando seu código Pix. Isso leva alguns segundos. Não feche esta página.'
    const CARD_WAIT =
      'Seu código Pix ainda está sendo gerado. Aguarde um instante para pagar com cartão.'
    await page.route(INITIATE, (route) =>
      route.fulfill({
        json: {
          message: 'Pagamento iniciado.',
          reference: 'ref-gerando',
          status: 'in_process',
          pixGerando: true,
        },
      }),
    )
    let arrived = false
    await answerEstado(page, () =>
      arrived ? { estado: 'aguardando', pix: pixCode(30 * 60_000) } : { estado: 'gerando' },
    )
    await openPayment(page)
    await methods(page).getByRole('radio', { name: 'Pix' }).check()
    await page.getByRole('button', { name: 'Gerar código Pix' }).click()
    const pixPanel = page.locator('[data-slot="pix-panel"]')
    const notice = pixPanel.locator('[data-slot="pix-generating"]')
    await expect(notice).toHaveText(GENERATING)
    await expect(notice).toBeFocused()
    await expect(pixPanel.getByText('Não foi possível iniciar o pagamento')).toHaveCount(0)
    for (const width of [1440, 320] as const) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 800 })
      await expectNoAxeViolations(page)
      await page.screenshot({ path: testInfo.outputPath(`pix-gerando-${width}.png`) })
    }
    await page.setViewportSize({ width: 1440, height: 900 })

    await methods(page).getByRole('radio', { name: 'Cartão de crédito' }).check()
    const cardPanel = page.locator('[data-slot="card-panel"]')
    await expect(cardPanel).toHaveText(CARD_WAIT)
    await expect(brick(page)).toHaveCount(0)
    await expect(cardPanel.getByRole('button')).toHaveCount(0)
    await methods(page).getByRole('radio', { name: 'Pix' }).check()

    arrived = true
    await expect(pixPanel.getByRole('button', { name: 'Copiar código' })).toBeVisible({
      timeout: 15_000,
    })
    await expect(pixPanel.getByRole('img', { name: /^QR Code do Pix de/ })).toBeVisible()
    await expect(notice).toHaveCount(0)
    await expectNoAxeViolations(page)
    await expect(page).toHaveURL(pagamento)
  })

  test('Pix criado sem código e pago antes de o código chegar → a Confirmação dele', async ({
    page,
  }) => {
    await page.route(INITIATE, (route) =>
      route.fulfill({
        json: {
          message: 'Pagamento iniciado.',
          reference: 'ref-gerando-pago',
          status: 'in_process',
          pixGerando: true,
        },
      }),
    )
    let paid = false
    await answerEstado(page, () => (paid ? { estado: 'pago' } : { estado: 'gerando' }))
    await openPayment(page)
    await methods(page).getByRole('radio', { name: 'Pix' }).check()
    await page.getByRole('button', { name: 'Gerar código Pix' }).click()
    await expect(page.locator('[data-slot="pix-generating"]')).toBeVisible()
    paid = true
    await expect(page).toHaveURL(`${base}/checkout/confirmacao/ref-gerando-pago`, {
      timeout: 15_000,
    })
  })

  // Item 2.1 (texto do dono, 17/12/2026): o código que vence na tela segue conferido por 2 min.
  test('Pix vencido na tela: "venceu, se já pagou aparece aqui" com "Gerar novo código" e o foco; axe 1440 e 320 px; pago na folga → a Confirmação', async ({
    page,
  }) => {
    const OVERDUE =
      'Este código Pix venceu. Se você já pagou, a confirmação aparece aqui em instantes.'
    await page.route(INITIATE, (route) =>
      route.fulfill({
        json: {
          message: 'Pagamento iniciado.',
          reference: 'ref-vence',
          status: 'pending',
          pix: pixCode(8_000),
        },
      }),
    )
    let paid = false
    await answerEstado(page, () => (paid ? { estado: 'pago' } : { estado: 'aguardando' }))
    await openPayment(page)
    await methods(page).getByRole('radio', { name: 'Pix' }).check()
    await page.getByRole('button', { name: 'Gerar código Pix' }).click()
    const pixPanel = page.locator('[data-slot="pix-panel"]')
    await expect(pixPanel.getByRole('button', { name: 'Copiar código' })).toBeFocused()
    const message = pixPanel.locator('p[tabindex="-1"]')
    await expect(message).toHaveText(OVERDUE, { timeout: 15_000 })
    await expect(message).toBeFocused()
    await expect(pixPanel.getByRole('img')).toHaveCount(0)
    await expect(pixPanel.getByRole('button', { name: 'Gerar novo código' })).toBeVisible()
    for (const width of [1440, 320] as const) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 800 })
      await expectNoAxeViolations(page)
    }
    paid = true
    await expect(page).toHaveURL(`${base}/checkout/confirmacao/ref-vence`, { timeout: 15_000 })
  })

  // P-1213: o F5 nos 2 min da folga reabre o Pix já vencido (a rota o devolve, talvez pago no
  // último instante): nunca o código, o "venceu, se já pagou" no lugar; pago → a Confirmação.
  test('F5 com o Pix vencido na folga: sem o código, "venceu, se já pagou aparece aqui"; pago → a Confirmação', async ({
    page,
  }) => {
    const OVERDUE =
      'Este código Pix venceu. Se você já pagou, a confirmação aparece aqui em instantes.'
    let paid = false
    await answerEstado(page, () => (paid ? { estado: 'pago' } : { estado: 'aguardando' }))
    await openPayment(page)
    await page.route('**/checkout/pix-aberto', (route) =>
      route.fulfill({
        // O servidor diz `vencido` (P-1213); o relógio daqui ainda veria 30 s de validade, como o
        // de um aparelho atrasado: o código não aparece pela marca do servidor.
        json: { reference: 'ref-folga', pix: { ...pixCode(30_000), vencido: true } },
        headers: { 'Cache-Control': 'no-store' },
      }),
    )
    await page.reload()
    const pixPanel = page.locator('[data-slot="pix-panel"]')
    // A mensagem visível (o aviso para leitor de tela repete o texto num `sr-only`).
    await expect(pixPanel.locator('p[tabindex="-1"]')).toHaveText(OVERDUE)
    await expect(methods(page).getByRole('radio', { name: 'Pix' })).toBeChecked()
    await expect(pixPanel.getByRole('img')).toHaveCount(0)
    await expect(pixPanel.getByRole('textbox')).toHaveCount(0)
    await expectNoAxeViolations(page)
    paid = true
    await expect(page).toHaveURL(`${base}/checkout/confirmacao/ref-folga`, { timeout: 15_000 })
  })

  // T2: a recusa do Pix na tela (o frete que não se calculou agora), com o foco e o "Tentar de
  // novo"; o axe em 1440 e 320 px, como no código, no "venceu" e na espera do anterior.
  test('Pix recusado (503 `frete_fora`) → a mensagem com o foco e "Tentar de novo"; axe e largura 1440 e 320 px', async ({
    page,
  }) => {
    const OUTSIDE = 'Não foi possível calcular o frete agora. Tente de novo em instantes.'
    await page.route(INITIATE, (route) =>
      route.fulfill({ json: { error: true, status: 503, code: 'frete_fora', message: OUTSIDE } }),
    )
    await openPayment(page)
    await methods(page).getByRole('radio', { name: 'Pix' }).check()
    await page.getByRole('button', { name: 'Gerar código Pix' }).click()
    const pixPanel = page.locator('[data-slot="pix-panel"]')
    const message = pixPanel.locator('p[tabindex="-1"]')
    await expect(message).toHaveText(OUTSIDE)
    await expect(message).toBeFocused()
    await expect(pixPanel.getByRole('button', { name: 'Tentar de novo' })).toBeVisible()
    for (const width of [1440, 320] as const) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 800 })
      await expectNoAxeViolations(page)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      )
    }
  })

  // P-1112: o 503 do pagamento anterior também no Pix; `livre` → "Tentar de novo" gera.
  test('Pix: 503 `conferindo_anterior` → a mensagem, sem botão; `livre` → "Tentar de novo" gera o código', async ({
    page,
  }) => {
    const PREVIOUS =
      'Estamos conferindo seu pagamento anterior. Não pague de novo. Se precisar, fale com a gente pelos contatos no fim da página.'
    const FREE =
      'O pagamento anterior não foi concluído. Você pode gerar um código Pix ou pagar com o cartão.'
    let refuse = true
    await page.route(INITIATE, (route) =>
      route.fulfill({
        json: refuse
          ? { error: true, status: 503, code: 'conferindo_anterior', message: PREVIOUS }
          : {
              message: 'Pagamento iniciado.',
              reference: 'ref-depois',
              status: 'pending',
              pix: pixCode(30 * 60_000),
            },
      }),
    )
    let free = false
    await page.route('**/checkout/anterior', (route) =>
      route.fulfill({ json: { estado: free ? 'livre' : 'conferindo' } }),
    )
    await answerEstado(page, () => ({ estado: 'aguardando' }))
    await openPayment(page)
    await methods(page).getByRole('radio', { name: 'Pix' }).check()
    await page.getByRole('button', { name: 'Gerar código Pix' }).click()
    const pixPanel = page.locator('[data-slot="pix-panel"]')
    const message = pixPanel.locator('p[tabindex="-1"]')
    await expect(message).toHaveText(PREVIOUS)
    await expect(message).toBeFocused()
    await expect(pixPanel.getByRole('button')).toHaveCount(0)
    await expectNoAxeViolations(page)

    free = true
    refuse = false
    await expect(message).toHaveText(FREE, { timeout: 15_000 })
    await pixPanel.getByRole('button', { name: 'Tentar de novo' }).click()
    await expect(pixPanel.getByRole('button', { name: 'Copiar código' })).toBeVisible()
    await expect(pixPanel.getByText(FREE)).toHaveCount(0)
  })

  test('toque mínimo de 44 px e sem rolagem lateral (320 px)', async ({ page }) => {
    await openPayment(page)
    await page.setViewportSize({ width: 320, height: 800 })
    await waitForFiniteAnimations(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    expect(await smallTouchTargets(page)).toEqual([])
  })
})
