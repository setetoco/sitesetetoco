import { expect, test, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import type { CheckoutStatus } from '@/lib/checkout/contract'

import config from '../../src/payload.config.js'
import {
  asAccount,
  base,
  deleteCheckoutCatalog,
  expectCheckoutWithoutScripts,
  expectHydrated,
  expectNoAxeViolations,
  guideInCartPage,
  markCartPurchased,
  newCustomer,
  seedCheckoutCatalog,
  signInCustomer,
  waitForFiniteAnimations,
} from '../helpers/checkoutE2e'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { refreshPage } from '../helpers/devCache'
import { createPaidOrder } from '../helpers/paidOrder'
import { smallTouchTargets } from '../helpers/touch'

/**
 * Etapa 11, tarefa 18A: a Confirmação (spec docs/historico/superpowers/specs/2026-11-16-checkout-design.md,
 * "Telas" 11 e 17). O estado da compra (`GET /checkout/estado?ref=`) é respondido aqui pelo
 * `page.route`: a tela só mostra o que ele diz. Dados fictícios.
 */
const REF = '0b9d4c4e-3f43-4d6e-9d55-1f0c3f9b7a10'
const confirmacao = `/checkout/confirmacao/${REF}`

const PAGO: CheckoutStatus = {
  estado: 'pago',
  pedido: '7K4-P2Q9',
  resumo: {
    itens: [{ title: 'Vela de 7 dias', quantity: 2, unitCents: 3000 }],
    subtotalCents: 6000,
    freteCents: 2790,
    descontoCents: 300,
    jurosCents: 0,
    totalCents: 8490,
    forma: 'pix',
    primeiroNome: 'Maria',
    cidade: 'Rio de Janeiro',
    uf: 'RJ',
    prazoMin: 5,
    prazoMax: 7,
    chegaAte: '2026-12-10',
  },
}
/** O Pix pendente da tentativa (o QR é um PNG de 1 px). */
const PIX = {
  qrCode: '00020101021226850014br.gov.bcb.pix-codigo-e2e',
  qrCodeBase64:
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  expiresAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
  totalCents: 8490,
  primeiroNome: 'Maria',
  cidade: 'Rio de Janeiro',
  uf: 'RJ',
}
const RECUSADO: CheckoutStatus = {
  estado: 'recusado',
  recusa: 'limite',
  forma: 'card',
}

test.beforeAll(async ({ request }) => {
  // A 1ª chamada ao Payload neste processo sobe o schema; compila a rota no dev.
  test.setTimeout(120_000)
  expect(await refreshPage(request, confirmacao)).toBe(200)
})

/**
 * A Confirmação aberta com o estado que o servidor (falso) responde; termina com o título
 * dele. `hash`: a âncora no endereço (a do "Ir para o conteúdo"). `reloads`: o `pago` com o
 * carrinho comprado no navegador, cujo título só vem depois da recarga.
 */
async function openWith(
  page: Page,
  status: CheckoutStatus,
  heading: string,
  hash = '',
  reloads = false,
) {
  const asked: string[] = []
  await page.route('**/checkout/estado?ref=*', (route) => {
    asked.push(new URL(route.request().url()).searchParams.get('ref')!)
    return route.fulfill({ json: status, headers: { 'Cache-Control': 'no-store' } })
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  // Só abre com login (D-0093); quem já entrou segue com a conta dela.
  await signInCustomer(page)
  await page.goto(`${base}${confirmacao}${hash}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading, {
    timeout: reloads ? 15_000 : undefined,
  })
  expect(asked[0]).toBe(REF)
  return asked
}

/** axe nas duas larguras; em 320 px, toque de 44 px e sem rolagem lateral. */
async function expectAccessible(page: Page) {
  await expectNoAxeViolations(page)
  await page.setViewportSize({ width: 320, height: 800 })
  await waitForFiniteAnimations(page)
  await expectNoAxeViolations(page)
  expect(await smallTouchTargets(page)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
}

test.describe('Confirmação do checkout', () => {
  test('pago → o pedido, o resumo, "Ver meu pedido" e "Voltar à loja"; título da página; axe, toque e largura', async ({
    page,
  }) => {
    await openWith(page, PAGO, 'Pedido 7K4-P2Q9 confirmado')
    await expect(page).toHaveTitle(/^Pedido — Finalizar compra/)
    const main = page.getByRole('main')
    await expect(main).toContainText('Anote o número do pedido para falar com a loja.')
    await expect(main.getByRole('listitem')).toHaveText([/Vela de 7 dias.*Quantidade: 2.*60,00/])
    await expect(main).toContainText('Entrega para Maria — Rio de Janeiro/RJ')
    await expect(main).toContainText('5 a 7 dias úteis após a confirmação')
    await expect(main).toContainText('chega até qui., 10 de dez.')
    await expect(main.getByRole('link', { name: 'Voltar à loja' })).toHaveAttribute('href', '/')
    await expect(main.getByRole('link', { name: 'Ver meu pedido' })).toHaveAttribute(
      'href',
      '/orders/7K4-P2Q9',
    )
    // decisão 3 do dono (07/12/2026): o topo leva à loja, não ao carrinho já comprado
    const banner = page.getByRole('banner')
    await expect(banner.getByRole('link', { name: 'Continuar comprando' })).toHaveAttribute(
      'href',
      '/shop',
    )
    await expect(banner.getByRole('link', { name: 'Voltar ao carrinho' })).toHaveCount(0)
    await expectAccessible(page)
    // em 320 px, o título quebra entre as palavras, nunca no hífen do código
    const code = page.getByRole('heading', { level: 1 }).getByText('7K4-P2Q9', { exact: true })
    expect(await code.evaluate((el) => el.getClientRects().length)).toBe(1)
  })

  // Decisão 4 do dono (07/12/2026): a Confirmação aberta noutro aparelho (ou de novo, depois
  // de fechar a página) mostra o Pix pendente para pagar; cancelado (outro Pix gerado), ele sai.
  test('aguardando com Pix → o QR, o copia e cola e a validade; cancelado → o QR sai; axe, toque e largura', async ({
    page,
  }) => {
    let status: CheckoutStatus = { estado: 'aguardando', pix: PIX }
    await page.route('**/checkout/estado?ref=*', (route) =>
      route.fulfill({ json: status, headers: { 'Cache-Control': 'no-store' } }),
    )
    await page.setViewportSize({ width: 1440, height: 900 })
    await signInCustomer(page)
    await page.goto(`${base}${confirmacao}`)
    // com um Pix para pagar à vista (texto do dono, 17/12/2026)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Aguardando o pagamento do Pix',
    )
    const main = page.getByRole('main')
    await expect(main.getByRole('img', { name: 'QR Code do Pix de R$ 84,90' })).toBeVisible()
    await expect(main).toContainText('Pix de R$ 84,90')
    await expect(main).toContainText('Entrega para Maria — Rio de Janeiro/RJ')
    await expect(main.getByRole('textbox', { name: 'Código Pix copia e cola' })).toHaveValue(
      PIX.qrCode,
    )
    await expect(main.getByRole('button', { name: 'Copiar código' })).toBeVisible()
    await expect(main).toContainText(/Vale até \d{2}:\d{2} \(horário de Brasília\)/)
    await expectAccessible(page)
    // em 320 px, o código e o "Copiar código" cabem na coluna: nada passa da margem (14 px)
    const copy = (await main.getByRole('button', { name: 'Copiar código' }).boundingBox())!
    expect(copy.x + copy.width).toBeLessThanOrEqual(320 - 14)

    await page.setViewportSize({ width: 1440, height: 900 })
    status = { estado: 'cancelado' }
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pagamento cancelado', {
      timeout: 15_000,
    })
    await expect(main.getByRole('img', { name: /QR Code do Pix/ })).toHaveCount(0)
    await expect(main.getByRole('textbox', { name: 'Código Pix copia e cola' })).toHaveCount(0)
  })

  test('pago no cartão em 3x → as parcelas, o serviço de entrega e o subtotal do servidor; axe, toque e largura', async ({
    page,
  }) => {
    await openWith(
      page,
      {
        ...PAGO,
        resumo: {
          ...PAGO.resumo!,
          // O subtotal é o do servidor, mesmo que a soma dos itens dê outro (60,00).
          subtotalCents: 6100,
          descontoCents: 0,
          totalCents: 8890,
          forma: 'card',
          parcelas: 3,
          servico: 'sedex',
        },
      },
      'Pedido 7K4-P2Q9 confirmado',
    )
    const main = page.getByRole('main')
    await expect(main).toContainText('Cartão de crédito em 3x')
    await expect(main).toContainText('Correios SEDEX')
    await expect(main).toContainText(/Subtotal\s*R\$\s61,00/)
    await expectAccessible(page)
  })

  test('pedido com problema (sem estoque ou em dobro) → "Recebemos seu pagamento", sem a data de chegada', async ({
    page,
  }) => {
    await openWith(page, { ...PAGO, situacao: 'em_analise' }, 'Recebemos seu pagamento')
    const main = page.getByRole('main')
    await expect(main).toContainText('Estamos conferindo seu pedido e vamos falar com você.')
    await expect(main).not.toContainText('chega até')
    await expect(main.getByRole('link', { name: 'Ver meu pedido' })).toBeVisible()
    await expectAccessible(page)
  })

  // O Pix aberto no celular e pago com cartão no computador: o Pix fecha, e a tela abre a
  // Confirmação da compra que pagou, nunca o "pague de novo".
  test('Pix cancelado com a compra paga por outro caminho → abre a Confirmação dela', async ({
    page,
  }) => {
    const OTHER = '6f1e2d3c-4b5a-4c6d-8e7f-9a0b1c2d3e4f'
    await page.route('**/checkout/estado?ref=*', (route) => {
      const ref = new URL(route.request().url()).searchParams.get('ref')
      const json: CheckoutStatus = ref === OTHER ? PAGO : { estado: 'cancelado', compra: OTHER }
      return route.fulfill({ json, headers: { 'Cache-Control': 'no-store' } })
    })
    await page.setViewportSize({ width: 1440, height: 900 })
    await signInCustomer(page)
    await page.goto(`${base}${confirmacao}`)
    await expect(page).toHaveURL(`${base}/checkout/confirmacao/${OTHER}`, { timeout: 15_000 })
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pedido 7K4-P2Q9 confirmado', {
      timeout: 15_000,
    })
  })

  test('recusado → o motivo e "Voltar ao pagamento", que leva ao Pagamento; axe, toque e largura', async ({
    page,
  }) => {
    await openWith(page, RECUSADO, 'Pagamento não aprovado')
    await expect(page.getByRole('main')).toContainText(
      'O cartão não tem limite disponível para esta compra. Use outro cartão ou pague com Pix.',
    )
    await expectAccessible(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    // Sem carrinho, a guarda do Pagamento manda adiante: basta a navegação chegar a ele.
    const toPayment = page.waitForURL(`${base}/checkout/pagamento`)
    await page.getByRole('main').getByRole('link', { name: 'Voltar ao pagamento' }).click()
    await toPayment
  })

  test('sem JavaScript: o aviso, sem esqueleto; axe, toque e largura (1440 e 320 px)', async ({
    browser,
  }) => {
    await expectCheckoutWithoutScripts(browser, confirmacao, {
      title: 'Pedido',
      skeletonSlot: 'confirmation-skeleton',
      signedIn: true,
    })
  })
})

/** D-0093: de ponta a ponta, com a compra paga no banco e o estado respondido pela rota de verdade. */
test.describe('Confirmação — só a dona da compra', () => {
  const startedAt = new Date()
  const reference = crypto.randomUUID()
  const purchase = `/checkout/confirmacao/${reference}`
  /** O que a compra mostra de quem comprou e do que comprou. */
  const SECRETS = ['Vela de sete dias', '118,50', '"totalCents":11850', '"cidade"']
  let owner: Awaited<ReturnType<typeof newCustomer>>
  let stranger: Awaited<ReturnType<typeof newCustomer>>
  let code: string

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    owner = await newCustomer()
    stranger = await newCustomer()
    const payload = await getPayload({ config })
    const { docs } = await payload.find({
      collection: 'users',
      where: { email: { equals: owner.email } },
      depth: 0,
      limit: 1,
    })
    code = await createPaidOrder(payload, { customer: docs[0]!.id, reference })
  })
  test.afterAll(() => deleteDocsCreatedSince(startedAt))

  /** Entra pela tela "Entrar" à vista, como a cliente. */
  async function signInHere(page: Page, { email, password }: typeof owner) {
    const main = page.getByRole('main')
    const submit = main.getByRole('button', { name: 'Entrar', exact: true })
    await expectHydrated(submit)
    await main.getByLabel('E-mail').first().fill(email)
    await main.getByLabel('Senha', { exact: true }).first().fill(password)
    await submit.click()
  }
  /** Sem login: "Entrar", sem nada da compra na tela nem nas respostas do servidor. */
  async function openSignedOut(page: Page) {
    const bodies: Promise<string>[] = []
    page.on('response', (response) => {
      if (response.url().startsWith(base)) bodies.push(response.text().catch(() => ''))
    })
    await page.goto(`${base}${purchase}`)
    await expect(page).toHaveURL(`${base}/login?redirect=${encodeURIComponent(purchase)}`)
    const seen = [await page.locator('body').innerText(), ...(await Promise.all(bodies))].join('\n')
    for (const secret of [...SECRETS, code]) expect(seen).not.toContain(secret)
    const direct = await page.request.get(`${base}/checkout/estado?ref=${reference}`)
    expect(direct.status()).toBe(401)
    expect(await direct.text()).toBe('')
  }

  test('sem login → "Entrar", sem nada da compra; a dona entra → volta direto para a compra dela', async ({
    page,
  }) => {
    await openSignedOut(page)
    await signInHere(page, owner)
    await expect(page).toHaveURL(`${base}${purchase}`, { timeout: 15_000 })
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Pedido ${code} confirmado`, {
      timeout: 15_000,
    })
    await expect(page.getByRole('main')).toContainText('Vela de sete dias')
  })

  test('outra conta entra → "Pedido não encontrado", sem nada da compra', async ({ page }) => {
    await openSignedOut(page)
    await signInHere(page, stranger)
    await expect(page).toHaveURL(`${base}${purchase}`, { timeout: 15_000 })
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pedido não encontrado', {
      timeout: 15_000,
    })
    const main = await page.getByRole('main').innerText()
    for (const secret of [...SECRETS, code]) expect(main).not.toContain(secret)
  })

  // A volta do banco ou do aplicativo: um endereço aberto a partir de outro site leva o login junto.
  test('a dona logada que chega de outro site → a compra, sem passar por "Entrar"', async ({
    page,
  }) => {
    const login = await page.request.post(`${base}/api/users/login`, { data: owner })
    expect(login.status()).toBe(200)
    await page.route('https://banco.example/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<a href="${base}${purchase}">Voltar para a loja</a>`,
      }),
    )
    const visited: string[] = []
    page.on('framenavigated', (frame) => visited.push(new URL(frame.url()).pathname))
    await page.goto('https://banco.example/pago')
    await page.getByRole('link', { name: 'Voltar para a loja' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Pedido ${code} confirmado`, {
      timeout: 15_000,
    })
    expect(visited).not.toContain('/login')
  })
})

/**
 * Tarefa 18B: no `pago`, o carrinho comprado sai só do navegador (spec "Telas" 17), e só
 * ele: a mesma Confirmação aberta de novo, ou aberta noutro aparelho, não mexe no carrinho
 * que não foi comprado. Um carrinho de convidado de verdade (o 13 na Pequena, do catálogo
 * do e2e), para o plugin buscá-lo ao abrir a Confirmação como na loja, marcado como
 * comprado no banco como o webhook faz (`markCartPurchased`); o do banco fica. O
 * `beforeAll` grava o catálogo e compila a loja; o `afterAll` apaga os carrinhos da rodada
 * e o catálogo.
 */
test.describe('Confirmação — o carrinho comprado', () => {
  const startedAt = new Date()

  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000)
    await seedCheckoutCatalog(request)
    expect(await refreshPage(request, '/')).toBe(200)
  })

  test.afterAll(async ({ request }) => {
    test.setTimeout(120_000)
    await deleteCheckoutCatalog(request, startedAt)
  })

  const savedKeys = (page: Page) =>
    page.evaluate(() => [localStorage.getItem('cart'), localStorage.getItem('cart_secret')])
  /** O carrinho da conta no navegador: o id, sem segredo (só o convidado o tem; D-0036). */
  const ACCOUNT_CART = [expect.any(String), null]

  // O vigia do carrinho comprado vale para a loja inteira (`PurchasedCartWatch`), menos aqui:
  // o cliente que pagou vê o pedido, não o `/carrinho` com "Este carrinho já foi comprado.".
  test('pago → o pedido fica à vista (o /carrinho não toma o lugar), uma recarga, as chaves somem e o cabeçalho mostra o carrinho vazio; nenhum /api/carts/*/clear; o do banco fica', async ({
    page,
  }) => {
    await guideInCartPage(page)
    const keys = await savedKeys(page)
    expect(keys).toEqual(ACCOUNT_CART)
    const [cartID] = keys
    await markCartPurchased(cartID)

    const loads: string[] = []
    const cartWrites: string[] = []
    page.on('request', (request) => {
      const url = request.url()
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads.push(url)
      if (url.includes('/api/carts') && (request.method() !== 'GET' || /\/clear(\?|$)/.test(url))) {
        cartWrites.push(`${request.method()} ${url}`)
      }
    })

    const asked = await openWith(page, PAGO, 'Pedido 7K4-P2Q9 confirmado', '', true)
    // A recarga da própria Confirmação, que consulta o estado de novo.
    await expect.poll(() => loads).toEqual([`${base}${confirmacao}`, `${base}${confirmacao}`])
    await expect.poll(() => asked.length).toBeGreaterThanOrEqual(2)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pedido 7K4-P2Q9 confirmado')
    expect(await savedKeys(page)).toEqual([null, null])
    // A tela segue a da Confirmação, sem o aviso do carrinho comprado.
    await expect(page).toHaveURL(`${base}${confirmacao}`)
    const notice = page.locator('[data-sonner-toast]')
    await expect(notice).toHaveCount(0)

    const shop = page.getByRole('main').getByRole('link', { name: 'Voltar à loja' })
    await expectHydrated(shop)
    await shop.click()
    await expect(page).toHaveURL(`${base}/`)
    await expect(
      page.getByRole('banner').getByRole('button', { name: /^Carrinho, / }),
    ).toHaveAccessibleName('Carrinho, 0 itens')
    expect(await savedKeys(page)).toEqual([null, null])
    // Nem na volta à loja: o carrinho saiu pela Confirmação, sem aviso a mostrar.
    await expect(notice).toHaveCount(0)

    // Nenhuma 2ª recarga e nenhum carrinho apagado no servidor.
    expect(loads).toEqual([`${base}${confirmacao}`, `${base}${confirmacao}`])
    expect(cartWrites).toEqual([])
    // A dona lê o carrinho dela pela sessão.
    const kept = await asAccount(page, `/api/carts/${cartID}`)
    expect(kept.status()).toBe(200)
    expect((await kept.json()).items).toHaveLength(1)
  })

  test('a mesma Confirmação reaberta com um carrinho novo → as chaves novas ficam e o cabeçalho mostra o carrinho novo; com âncora no endereço, a 1ª visita recarrega de verdade', async ({
    page,
  }) => {
    await guideInCartPage(page)
    const bought = await savedKeys(page)
    await markCartPurchased(bought[0])

    /** As cargas da Confirmação (o endereço chega sem a âncora). */
    const loads: string[] = []
    page.on('request', (request) => {
      if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) return
      if (new URL(request.url()).pathname === confirmacao) loads.push(request.url())
    })

    // A compra paga, aberta com a âncora: a carga e a recarga, e o carrinho comprado sai.
    await openWith(page, PAGO, 'Pedido 7K4-P2Q9 confirmado', '#conteudo', true)
    await expect.poll(() => loads).toHaveLength(2)
    await expect(page).toHaveURL(`${base}${confirmacao}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pedido 7K4-P2Q9 confirmado')
    expect(await savedKeys(page)).toEqual([null, null])

    // Um carrinho novo, ainda não comprado.
    await guideInCartPage(page)
    const fresh = await savedKeys(page)
    expect(fresh).toEqual(ACCOUNT_CART)
    expect(fresh[0]).not.toBe(bought[0])

    // A mesma Confirmação de novo (o servidor segue dizendo `pago`).
    await openWith(page, PAGO, 'Pedido 7K4-P2Q9 confirmado')
    const shop = page.getByRole('main').getByRole('link', { name: 'Voltar à loja' })
    await expectHydrated(shop)
    await shop.click()
    await expect(page).toHaveURL(`${base}/`)
    await expect(
      page.getByRole('banner').getByRole('button', { name: /^Carrinho, / }),
    ).toHaveAccessibleName('Carrinho, 1 item')
    // No dev, o plugin apaga as chaves ao montar e as regrava quando a leitura do carrinho volta.
    await expect.poll(() => savedKeys(page)).toEqual(fresh)
    // As 2 da compra e a da volta: nenhuma recarga na volta.
    expect(loads).toHaveLength(3)
  })

  // O COMUM da revisão da rodada 11D: a referência paga apagava o carrinho do navegador
  // mesmo que fosse outro (o link da Confirmação aberto noutro aparelho).
  test('pago de outro carrinho (o link aberto noutro aparelho) → o carrinho do navegador, que não foi comprado, fica; sem recarga', async ({
    page,
  }) => {
    await guideInCartPage(page)
    const kept = await savedKeys(page)
    expect(kept).toEqual(ACCOUNT_CART)

    const loads: string[] = []
    page.on('request', (request) => {
      if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) return
      if (new URL(request.url()).pathname === confirmacao) loads.push(request.url())
    })
    /** As leituras do carrinho pela Confirmação: a do carrinho salvo e a conferência no `pago`. */
    const reads: Promise<{ purchasedAt?: string | null }>[] = []
    page.on('response', (response) => {
      const read = response.request().method() === 'GET'
      if (read && new URL(response.url()).pathname === `/api/carts/${kept[0]}`) {
        reads.push(response.json())
      }
    })
    await openWith(page, PAGO, 'Pedido 7K4-P2Q9 confirmado')
    // A tela confere no servidor se o carrinho do navegador é o comprado: não é.
    await expect.poll(() => reads.length).toBeGreaterThanOrEqual(2)
    for (const cart of await Promise.all(reads)) expect(cart.purchasedAt ?? null).toBeNull()

    const shop = page.getByRole('main').getByRole('link', { name: 'Voltar à loja' })
    await expectHydrated(shop)
    await shop.click()
    await expect(page).toHaveURL(`${base}/`)
    await expect(
      page.getByRole('banner').getByRole('button', { name: /^Carrinho, / }),
    ).toHaveAccessibleName('Carrinho, 1 item')
    // No dev, o plugin apaga as chaves ao montar e as regrava quando a leitura do carrinho volta.
    await expect.poll(() => savedKeys(page)).toEqual(kept)
    expect(loads).toHaveLength(1)
  })
})
