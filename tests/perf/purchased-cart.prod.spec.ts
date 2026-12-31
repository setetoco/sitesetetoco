import { devices, expect, test, type Cookie, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import type { CheckoutStatus } from '@/lib/checkout/contract'

import config from '../../src/payload.config.js'
import { addToCart, DESKTOP, EMPTY_CART_TITLE, guideProduct, headerCart } from '../helpers/cartE2e'
import {
  asAccount,
  base,
  cartToDelivery,
  entrega,
  expectHydrated,
  guideInCartPage,
  holdCartReads,
  markCartPurchased,
  newCustomer,
  responseUsed,
} from '../helpers/checkoutE2e'

/**
 * O carrinho comprado na loja de produção (`pnpm test:perf`: `next build` + `next start`; P-1214).
 * O e2e roda só no `pnpm dev`, onde o StrictMode faz o plugin apagar a chave salva ao montar e
 * as telas esperam por ela (`useCartState`, o `devMountKey` da `ConfirmationView`); aqui essa
 * espera não existe, e é a chave salva que segura a tela até o carrinho chegar. Os mesmos casos
 * de `tests/e2e/checkout-confirmation.e2e.spec.ts` ("Confirmação — o carrinho comprado") e de
 * `tests/e2e/checkout.e2e.spec.ts` (o carrinho já comprado no banco, na Entrega e no produto).
 *
 * O catálogo do e2e é o que a subida do perf grava, uma vez (`playwright.perf.config.ts`): na
 * produção o cache do catálogo não se refaz pelo `no-cache` dos ajudantes do dev
 * (`tests/helpers/devCache.ts`), então nada aqui o regrava nem o apaga (o `globalTeardown` o
 * apaga no fim). O estado da compra é respondido pelo `page.route`; o carrinho é de verdade,
 * marcado como comprado no banco como o webhook faz (`markCartPurchased`). Nenhum precisa do
 * frete (não há frete falso no perf): o carrinho novo vai até a Entrega, não ao Pagamento.
 *
 * Um login só no arquivo (o limite na produção é de 5 entradas por conta no mesmo IP a cada 15 min, e vale na
 * tabela do banco de teste entre rodadas): uma cliente, logada no `beforeAll`, cujo cookie
 * entra em cada teste. Os carrinhos dela saem depois de cada teste (o plugin abriria o carrinho
 * aberto da conta no teste seguinte); ela e os carrinhos, no `afterAll`.
 */

// Os testes de origem são do computador (o projeto do e2e, em 1440 px); o celular do perf trocaria
// o cabeçalho e o toque, e a diferença de produção aqui não depende do aparelho.
const desktop = devices['Desktop Chrome']
test.use({
  viewport: DESKTOP,
  userAgent: desktop.userAgent,
  deviceScaleFactor: desktop.deviceScaleFactor,
  isMobile: false,
  hasTouch: false,
})

let customer: number | null = null
/** O e-mail da cliente do arquivo: cada teste confere que entrou com ela (nenhum login a mais). */
let customerEmail = ''
let session: Cookie[] = []

async function deleteCarts(where: 'all' | 'open') {
  if (customer === null) return
  const payload = await getPayload({ config })
  await payload.delete({
    collection: 'carts',
    where: {
      and: [
        { customer: { equals: customer } },
        ...(where === 'open' ? [{ purchasedAt: { exists: false } }] : []),
      ],
    },
    context: { disableRevalidate: true },
  })
}

test.beforeAll(async ({ browser, request }) => {
  // A 1ª chamada ao Payload neste processo sobe o schema.
  test.setTimeout(120_000)
  // O 13 na Pequena do catálogo que a subida gravou está à venda.
  expect((await request.get(guideProduct)).status(), 'o produto do catálogo do e2e').toBe(200)
  const { email, password } = await newCustomer()
  // O id antes do login: se o login falhar (ex.: o limite), o `afterAll` ainda apaga a cliente.
  const payload = await getPayload({ config })
  const { docs } = await payload.find({
    collection: 'users',
    where: { email: { equals: email } },
    depth: 0,
    limit: 1,
    pagination: false,
  })
  customer = docs[0]!.id
  customerEmail = email
  const context = await browser.newContext()
  try {
    const login = await context.request.post(`${base}/api/users/login`, {
      data: { email, password },
    })
    expect(login.status(), 'o login do arquivo').toBe(200)
    session = await context.cookies()
  } finally {
    await context.close()
  }
})

test.beforeEach(async ({ context }) => {
  await context.addCookies(session)
})

test.afterEach(async () => {
  await deleteCarts('open')
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  if (customer === null) return
  await deleteCarts('all')
  const payload = await getPayload({ config })
  await payload.delete({
    collection: 'users',
    id: customer,
    context: { disableRevalidate: true },
  })
})

const savedKeys = (page: Page) =>
  page.evaluate(() => [localStorage.getItem('cart'), localStorage.getItem('cart_secret')])
/** O carrinho da conta no navegador: o id, sem segredo (só o convidado o tem; D-0036). */
const ACCOUNT_CART = [expect.any(String), null]
/**
 * As chaves para o `expect.poll`, que não tenta de novo quando a leitura lança: a leitura que
 * cai na recarga da página (a saída do carrinho comprado recarrega de propósito) é "ainda não".
 */
const polledKeys = (page: Page) =>
  savedKeys(page).catch((error: unknown) => {
    if (String(error).includes('Execution context was destroyed')) return 'recarregando'
    throw error
  })
const notice = (page: Page) => page.locator('[data-sonner-toast]')

test.describe('Confirmação na produção — o carrinho comprado', () => {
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
  const PAID_TITLE = 'Pedido 7K4-P2Q9 confirmado'

  /**
   * A Confirmação aberta com o `pago` (o estado respondido aqui); termina com o título dele.
   * `hash`: a âncora no endereço. `holdCart`: a leitura do carrinho salvo fica presa até o
   * estado responder e a página usá-lo (o `pago` chega antes do carrinho, sem depender da
   * rede): na produção, quem segura o pedido até lá é a chave salva. O título vem só depois
   * da recarga da limpeza.
   */
  async function openPaid(page: Page, { hash = '', holdCart = false } = {}) {
    const asked: string[] = []
    await page.route('**/checkout/estado?ref=*', (route) => {
      asked.push(new URL(route.request().url()).searchParams.get('ref')!)
      return route.fulfill({ json: PAGO, headers: { 'Cache-Control': 'no-store' } })
    })
    const reads = holdCart ? await holdCartReads(page) : null
    const firstStatus = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/checkout/estado',
    )
    await page.goto(`${base}${confirmacao}${hash}`)
    if (reads) {
      await responseUsed(page, firstStatus)
      await expect
        .poll(() => reads.held(), { message: 'a leitura do carrinho presa' })
        .toBeGreaterThan(0)
      reads.release()
    }
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(PAID_TITLE, {
      timeout: 15_000,
    })
    expect(asked[0]).toBe(REF)
    return asked
  }

  /** A volta à loja pelo "Voltar à loja" da Confirmação; a contagem do cabeçalho depois. */
  async function backToStore(page: Page, count: string) {
    const shop = page.getByRole('main').getByRole('link', { name: 'Voltar à loja' })
    await expectHydrated(shop)
    await shop.click()
    await expect(page).toHaveURL(`${base}/`)
    await expect(headerCart(page)).toHaveAccessibleName(`Carrinho, ${count}`)
  }

  test('pago com o carrinho comprado ainda chegando → espera por ele, uma recarga, as chaves somem e o cabeçalho mostra o carrinho vazio; nenhum /api/carts/*/clear; o do banco fica', async ({
    page,
  }) => {
    expect(await guideInCartPage(page), 'a cliente do arquivo, sem login a mais').toBe(
      customerEmail,
    )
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

    const asked = await openPaid(page, { holdCart: true })
    // A recarga da própria Confirmação, que consulta o estado de novo.
    await expect.poll(() => loads).toEqual([`${base}${confirmacao}`, `${base}${confirmacao}`])
    await expect.poll(() => asked.length).toBeGreaterThanOrEqual(2)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(PAID_TITLE)
    expect(await savedKeys(page)).toEqual([null, null])
    await expect(page).toHaveURL(`${base}${confirmacao}`)
    await expect(notice(page)).toHaveCount(0)

    await backToStore(page, '0 itens')
    expect(await savedKeys(page)).toEqual([null, null])
    await expect(notice(page)).toHaveCount(0)

    // Nenhuma 2ª recarga e nenhum carrinho apagado no servidor.
    expect(loads).toEqual([`${base}${confirmacao}`, `${base}${confirmacao}`])
    expect(cartWrites).toEqual([])
    const kept = await asAccount(page, `/api/carts/${cartID}`)
    expect(kept.status()).toBe(200)
    expect((await kept.json()).items).toHaveLength(1)
  })

  test('a mesma Confirmação reaberta com um carrinho novo → as chaves novas ficam e o cabeçalho mostra o carrinho novo; com âncora no endereço, a 1ª visita recarrega de verdade', async ({
    page,
  }) => {
    expect(await guideInCartPage(page), 'a cliente do arquivo, sem login a mais').toBe(
      customerEmail,
    )
    const bought = await savedKeys(page)
    await markCartPurchased(bought[0])

    const loads: string[] = []
    page.on('request', (request) => {
      if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) return
      if (new URL(request.url()).pathname === confirmacao) loads.push(request.url())
    })

    await openPaid(page, { hash: '#conteudo', holdCart: true })
    await expect.poll(() => loads).toHaveLength(2)
    await expect(page).toHaveURL(`${base}${confirmacao}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(PAID_TITLE)
    expect(await savedKeys(page)).toEqual([null, null])

    // Um carrinho novo, ainda não comprado (a mesma conta: sem login de novo).
    expect(await guideInCartPage(page), 'a cliente do arquivo, sem login a mais').toBe(
      customerEmail,
    )
    const fresh = await savedKeys(page)
    expect(fresh).toEqual(ACCOUNT_CART)
    expect(fresh[0]).not.toBe(bought[0])

    // A mesma Confirmação de novo (o servidor segue dizendo `pago`).
    await openPaid(page)
    await backToStore(page, '1 item')
    // Na produção o plugin não apaga as chaves ao montar: elas nunca saíram.
    await expect.poll(() => savedKeys(page)).toEqual(fresh)
    // As 2 da compra e a da volta: nenhuma recarga na volta.
    expect(loads).toHaveLength(3)
  })

  test('pago de outro carrinho (o link aberto noutro aparelho) → o carrinho do navegador, que não foi comprado, fica; sem recarga', async ({
    page,
  }) => {
    expect(await guideInCartPage(page), 'a cliente do arquivo, sem login a mais').toBe(
      customerEmail,
    )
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
    await openPaid(page)
    // A tela confere no servidor se o carrinho do navegador é o comprado: não é.
    await expect.poll(() => reads.length).toBeGreaterThanOrEqual(2)
    for (const cart of await Promise.all(reads)) expect(cart.purchasedAt ?? null).toBeNull()

    await backToStore(page, '1 item')
    await expect.poll(() => savedKeys(page)).toEqual(kept)
    expect(loads).toHaveLength(1)
  })
})

test.describe('carrinho já comprado no banco, na produção', () => {
  test('a Entrega leva ao /carrinho vazio, com o aviso; um carrinho novo chega à Entrega', async ({
    page,
  }) => {
    expect(await guideInCartPage(page), 'a cliente do arquivo, sem login a mais').toBe(
      customerEmail,
    )
    const bought = await savedKeys(page)
    expect(bought).toEqual(ACCOUNT_CART)
    await markCartPurchased(bought[0])

    // A volta à loja, direto na Entrega (carga nova: o carrinho salvo é lido do servidor).
    await page.goto(entrega)
    await expect(page).toHaveURL(`${base}/carrinho`)
    const main = page.getByRole('main')
    await expect(main.getByRole('heading', { name: EMPTY_CART_TITLE })).toBeVisible()
    await expect(notice(page)).toHaveCount(1)
    await expect(notice(page).getByRole('alert')).toHaveText('Este carrinho já foi comprado.')
    await expect(
      page.getByRole('banner').getByRole('link', { name: 'Carrinho, você está nesta página' }),
    ).toBeVisible()
    await expect.poll(() => polledKeys(page)).toEqual([null, null])

    // O aviso vale uma vez: recarregar o /carrinho não o repete.
    await page.reload()
    await expect(main.getByRole('heading', { name: EMPTY_CART_TITLE })).toBeVisible()
    await expect(notice(page)).toHaveCount(0)

    // Um carrinho novo até a Entrega (o Pagamento pediria o frete); o comprado segue no banco.
    expect(await guideInCartPage(page), 'a cliente do arquivo, sem login a mais').toBe(
      customerEmail,
    )
    const fresh = await savedKeys(page)
    expect(fresh).toEqual(ACCOUNT_CART)
    expect(fresh[0]).not.toBe(bought[0])
    await cartToDelivery(page)
    const kept = await asAccount(page, `/api/carts/${bought[0]}`)
    expect(kept.status()).toBe(200)
    expect((await kept.json()).items).toHaveLength(1)
  })

  test('abrir um produto deixa o cliente nele, com o mini-carrinho vazio e o aviso; o "Adicionar" seguinte cria um carrinho novo', async ({
    page,
  }) => {
    expect(await guideInCartPage(page), 'a cliente do arquivo, sem login a mais').toBe(
      customerEmail,
    )
    const bought = await savedKeys(page)
    expect(bought).toEqual(ACCOUNT_CART)
    await markCartPurchased(bought[0])

    // A volta à loja, direto num produto (carga nova: o carrinho salvo é lido do servidor).
    await page.goto(guideProduct)
    await expect(notice(page)).toHaveCount(1)
    await expect(notice(page).getByRole('alert')).toHaveText('Este carrinho já foi comprado.')
    await expect(page).toHaveURL(guideProduct)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(headerCart(page)).toHaveAccessibleName('Carrinho, 0 itens')
    await expect.poll(() => polledKeys(page)).toEqual([null, null])

    await addToCart(page)
    await expect(headerCart(page)).toHaveAccessibleName('Carrinho, 1 item')
    const fresh = await savedKeys(page)
    expect(fresh).toEqual(ACCOUNT_CART)
    expect(fresh[0]).not.toBe(bought[0])
    const kept = await asAccount(page, `/api/carts/${bought[0]}`)
    expect(kept.status()).toBe(200)
    expect((await kept.json()).items).toHaveLength(1)

    // O aviso vale uma vez: recarregar o produto não o repete, e o carrinho novo fica.
    await page.reload()
    await expect(headerCart(page)).toHaveAccessibleName('Carrinho, 1 item')
    await expect(notice(page)).toHaveCount(0)
  })
})
