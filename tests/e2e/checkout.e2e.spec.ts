import { expect, test, type Locator, type Page, type Request } from '@playwright/test'

import type { CheckoutStatus } from '@/lib/checkout/contract'
import { formatBRL } from '@/lib/locale'

import { BUYER_CPF } from '../helpers/checkoutData'
import {
  addToCart,
  asAccount,
  base,
  CART_READ,
  cartSummary,
  cartToDelivery,
  deleteCheckoutCatalog,
  entrega,
  expectDeliveryReady,
  expectHydrated,
  expectNoAxeViolations,
  guideInCartPage,
  guideProduct,
  headerCart,
  markCartPurchased,
  openDelivery,
  seedCheckoutCatalog,
} from '../helpers/checkoutE2e'
import { refreshPage } from '../helpers/devCache'
import { fakeMercadoPagoSdk } from '../helpers/fakeMercadoPagoSdk'
import { fakeTurnstile } from '../helpers/fakeTurnstile'
import { smallTouchTargets } from '../helpers/touch'

/**
 * Etapa 11, tarefa 9: moldura do checkout. Em `/checkout*` o cabeçalho, as
 * etapas e o rodapé são os do checkout (sem menu, busca nem mini-carrinho);
 * `/checkout` leva à Entrega.
 *
 * A Entrega só abre com um carrinho que pode ser comprado (a guarda leva o
 * carrinho vazio ao `/carrinho`; tarefa 13D). Cada teste põe o 13 na Pequena no
 * carrinho (contexto novo, carrinho de convidado) e chega à Entrega pelo
 * "Finalizar compra" do `/carrinho` ou pelo endereço (no dev, o StrictMode faz o
 * plugin apagar a chave do carrinho ao montar até a leitura dele voltar: a tela
 * espera o carrinho; tarefa 13D1B). O `beforeAll` grava o catálogo do e2e; o
 * `afterAll` apaga os carrinhos da rodada e o catálogo.
 */

const startedAt = new Date()

test.beforeAll(async ({ request }) => {
  // A 1ª chamada ao Payload neste processo sobe o schema: pode passar de 30 s.
  test.setTimeout(120_000)
  await seedCheckoutCatalog(request)
})

test.afterAll(async ({ request }) => {
  test.setTimeout(120_000)
  await deleteCheckoutCatalog(request, startedAt)
})

/** O `GET /api/users/me` do login da loja (`src/providers/Auth`), sem consulta. */
const LOGIN_READ = `${base}/api/users/me`

/**
 * A ordem da rede lenta, garantida: a leitura do carrinho salvo (`GET
 * /api/carts/<id>`) fica presa até a do login daquela navegação responder e a
 * página terminar de usar a resposta (ociosa: o login já está na tela). Cada
 * navegação tem o próprio marcador (o login de uma página anterior não conta).
 * Sem a resposta do login, o carrinho nunca chega: o teste falha no prazo, nunca
 * passa sem a corrida. `held()`: quantas leituras a navegação atual prendeu.
 */
async function holdCartReadsUntilLogin(page: Page) {
  const newNavigation = () => {
    let release = () => {}
    const loginUsed = new Promise<void>((resolve) => {
      release = resolve
    })
    return { loginUsed, release, held: 0 }
  }
  let navigation = newNavigation()
  /** De qual navegação é cada leitura do login. */
  const loginReads = new WeakMap<Request, ReturnType<typeof newNavigation>>()
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      navigation = newNavigation()
    } else if (request.url() === LOGIN_READ) {
      loginReads.set(request, navigation)
    }
  })
  page.on('response', async (response) => {
    const from = loginReads.get(response.request())
    if (!from) return
    await response.finished()
    // A página saiu no meio (outra navegação): o marcador dela já é outro.
    await page
      .evaluate(() => new Promise<void>((resolve) => requestIdleCallback(() => resolve())))
      .catch(() => {})
    from.release()
  })
  await page.route(CART_READ, async (route) => {
    if (route.request().method() === 'GET') {
      const from = navigation
      from.held += 1
      await from.loginUsed
    }
    await route.continue()
  })
  return { held: () => navigation.held }
}

/**
 * As ilustrações presas na tela dentro do `<main>` (a marca-d'água do checkout), com a
 * página rolada até o fim: se estão fora do leitor de tela e o que fica no canto de baixo
 * à direita delas (o que o clique acharia ali, por cima do rodapé).
 */
const watermarks = async (page: Page) => {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  return page.locator('main [data-slot="illustration"]').evaluateAll((drawings) =>
    drawings
      .filter((drawing) => getComputedStyle(drawing).position === 'fixed')
      .map((drawing) => {
        const box = drawing.getBoundingClientRect()
        const hit = document.elementFromPoint(
          Math.min(box.right, window.innerWidth) - 8,
          Math.min(box.bottom, window.innerHeight) - 8,
        )
        return {
          hidden: drawing.getAttribute('aria-hidden') === 'true',
          corner: !hit
            ? null
            : drawing.contains(hit)
              ? 'desenho'
              : hit.closest('footer')
                ? 'rodapé'
                : hit.tagName,
        }
      }),
  )
}

// O caminho do dinheiro: a 1ª tentativa que falha guarda a gravação (a repetição costuma passar e
// a falha sumia sem prova; "Pix do começo ao fim", 17/12/2026, P-2046). Só neste arquivo: no e2e
// inteiro a gravação pesa na máquina. No topo: a gravação vale para o processo inteiro.
test.use({ trace: 'retain-on-first-failure' })

test.describe('moldura do checkout', () => {
  test("marca-d'água do heptagrama só no checkout, fora do leitor e sem clique", async ({
    page,
  }) => {
    await guideInCartPage(page)
    expect(await watermarks(page), '/carrinho').toEqual([])
    await cartToDelivery(page)
    expect(await watermarks(page)).toEqual([{ hidden: true, corner: 'rodapé' }])
  })

  test('/checkout redireciona para a Entrega', async ({ page }) => {
    await guideInCartPage(page)
    await page.goto(`${base}/checkout`)
    await expect(page).toHaveURL(entrega)
    await expect(page.getByRole('heading', { level: 1, name: 'Entrega' })).toBeAttached()
    await expect(page).toHaveTitle(/^Entrega — Finalizar compra/)
  })

  // Spec, "Telas" 11 e 14: abrir pelo endereço e o F5 mantêm a Entrega. A leitura do
  // carrinho salvo chega depois da do login (como numa rede lenta), em cada uma das 3
  // navegações: o carrinho ainda chegando não é carrinho vazio.
  test('abrir pelo endereço e recarregar mantêm a Entrega', async ({ page }) => {
    await guideInCartPage(page)
    const cartReads = await holdCartReadsUntilLogin(page)
    await page.goto(entrega)
    await expectDeliveryReady(page)
    await expect(page).toHaveURL(entrega)
    expect(cartReads.held(), 'leituras do carrinho presas ao abrir').toBeGreaterThan(0)
    await page.reload()
    await expectDeliveryReady(page)
    await expect(page).toHaveURL(entrega)
    expect(cartReads.held(), 'leituras do carrinho presas ao recarregar').toBeGreaterThan(0)
    await page.goto(`${base}/checkout`)
    await expectDeliveryReady(page)
    await expect(page).toHaveURL(entrega)
    expect(cartReads.held(), 'leituras do carrinho presas em /checkout').toBeGreaterThan(0)
  })

  test('em /checkout/entrega não há menu, busca nem mini-carrinho', async ({ page }) => {
    await openDelivery(page)
    const banner = page.getByRole('banner')
    await expect(banner).toHaveCount(1)
    await expect(banner.getByRole('link', { name: 'Voltar ao carrinho' })).toHaveAttribute(
      'href',
      '/carrinho',
    )
    await expect(banner.getByText('Pagamento seguro pelo Mercado Pago')).toBeAttached()
    await expect(banner.getByRole('link', { name: 'Loja 7 Toco' })).toHaveAttribute('href', '/')

    await expect(page.getByRole('navigation', { name: 'Categorias' })).toHaveCount(0)
    await expect(page.getByText(/Busque por/)).toHaveCount(0)
    await expect(banner.getByRole('link', { name: /^Carrinho/ })).toHaveCount(0)
    await expect(banner.getByRole('button', { name: /^Carrinho/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Abrir menu' })).toHaveCount(0)

    // o que continua em toda rota: "Ir para o conteúdo" e o <main id="conteudo">
    await expect(page.getByRole('link', { name: 'Ir para o conteúdo' })).toHaveAttribute(
      'href',
      '#conteudo',
    )
    await expect(page.locator('main#conteudo')).toHaveCount(1)
  })

  test('a etapa atual tem aria-current', async ({ page }) => {
    await openDelivery(page)
    const steps = page.getByRole('navigation', { name: 'Etapas da compra' })
    await expect(steps.locator('[aria-current="step"]')).toHaveText(/Entrega/)
    await expect(steps.locator('[aria-current]')).toHaveCount(1)
    await expect(steps.getByRole('link', { name: /Carrinho/ })).toHaveAttribute('href', '/carrinho')
  })

  test('noindex', async ({ page }) => {
    await openDelivery(page)
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex, nofollow',
    )
  })

  test('rodapé da loja e do checkout usam a mesma linha legal', async ({ page }) => {
    const legalLine = () =>
      page
        .getByRole('contentinfo')
        .locator('[data-slot="legal-line"]')
        .evaluate((el) => el.textContent)
    await guideInCartPage(page)
    const storeLine = await legalLine()
    expect(storeLine).toMatch(/^© \d{4} Loja 7 Toco/)
    await cartToDelivery(page)
    const footer = page.getByRole('contentinfo')
    expect(await legalLine()).toBe(storeLine)
    await expect(footer.getByRole('list', { name: 'Formas de pagamento aceitas' })).toHaveText(
      /Pix\s*Visa\s*Master\s*Elo/,
    )
    await expect(footer.getByText('Boleto')).toHaveCount(0)
  })

  test('fora do checkout a moldura é a da loja', async ({ page }) => {
    await page.goto(`${base}/carrinho`)
    await expect(page.getByRole('link', { name: 'Voltar ao carrinho' })).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Etapas da compra' })).toHaveCount(0)
  })

  for (const [width, height] of [
    [1440, 900],
    [320, 800],
  ]) {
    test(`axe sem violações (WCAG 2.2 AA) em ${width} px`, async ({ page }, testInfo) => {
      await openDelivery(page)
      await page.setViewportSize({ width, height })
      await expect(page.getByRole('navigation', { name: 'Etapas da compra' })).toBeVisible()

      await expectNoAxeViolations(page)

      await page.screenshot({ path: testInfo.outputPath(`checkout-${width}.png`), fullPage: true })
    })
  }

  test('reflow em 320 px sem rolagem lateral', async ({ page }) => {
    await openDelivery(page)
    await page.setViewportSize({ width: 320, height: 800 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  })

  test('toque mínimo de 44 px em todo elemento clicável (320 px)', async ({ page }) => {
    await openDelivery(page)
    await page.setViewportSize({ width: 320, height: 800 })
    for (const root of ['header', '#conteudo', 'footer']) {
      expect(await smallTouchTargets(page, root), root).toEqual([])
    }
  })
})

/**
 * Etapa 11, tarefa 19A: os fluxos da compra de ponta a ponta (spec
 * docs/historico/superpowers/specs/2026-11-16-checkout-design.md, "Telas" 15–17 e "Provas"; plano,
 * Tarefa 19 e os "Foco" 3 e 5). Do `/carrinho` à Confirmação pela Entrega de verdade
 * (preenchida campo a campo; o Rio do servidor falso da porta 3999, PAC R$ 24,90). O
 * Turnstile e os scripts do Mercado Pago são os falsos (tests/helpers/fakeTurnstile.ts,
 * fakeMercadoPagoSdk.ts); o `initiate`, o estado da compra e o Pix aberto são respondidos
 * aqui (`page.route`): nada vai ao Mercado Pago. Dados fictícios.
 */
test.describe('fluxos da compra', () => {
  const pagamento = `${base}/checkout/pagamento`
  const REF = '7c1e2a52-5d0b-4c8e-9f7a-2b6f1d3e4a10'
  const confirmacao = `${base}/checkout/confirmacao/${REF}`
  const INITIATE = '**/api/payments/mercadopago/initiate'

  // O e-mail é o da conta (só leitura na Entrega, D-0036): vem do `guideInCartPage`.
  const BUYER = {
    name: 'Maria da Silva',
    phone: '11987654321',
    cep: '20040020',
    street: 'Avenida Rio Branco',
    number: '156',
    district: 'Centro',
  }
  const PAC = 'Correios PAC, 5 a 7 dias úteis, R$ 24,90'

  /** O Pix que o `initiate` falso gera (o QR é um PNG de 1 px). */
  const PIX = {
    qrCode: '00020101021226850014br.gov.bcb.pix-codigo-e2e',
    qrCodeBase64:
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    expiresAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
    // O valor que o Pix cobra (o servidor manda; sem ele, nenhum QR): o total do Pix do resumo,
    // R$ 32,90 − 5% + R$ 24,90 (`orderTotals`); outro valor tiraria o código da tela.
    totalCents: 5616,
  }
  const PIX_CREATED = {
    message: 'Pagamento iniciado.',
    reference: REF,
    status: 'pending',
    pix: PIX,
  }

  const AGUARDANDO: CheckoutStatus = { estado: 'aguardando' }
  const EM_ANALISE: CheckoutStatus = { estado: 'em_analise' }
  const paid = (forma: 'pix' | 'card'): CheckoutStatus => ({
    estado: 'pago',
    pedido: '123',
    resumo: {
      itens: [{ title: 'Guia de 13', quantity: 1, unitCents: 3290 }],
      freteCents: 2490,
      descontoCents: forma === 'pix' ? 165 : 0,
      jurosCents: 0,
      totalCents: forma === 'pix' ? 5615 : 5780,
      forma,
      primeiroNome: 'Maria',
      cidade: 'Rio de Janeiro',
      uf: 'RJ',
      prazoMin: 5,
      prazoMax: 7,
      chegaAte: '2026-12-10',
    },
  })
  const PAID_TITLE = 'Pedido 123 confirmado'

  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000)
    // Compila no dev as rotas dos fluxos (o GET da cotação e o do Pix aberto só compilam: 405).
    expect(await refreshPage(request, '/checkout/pagamento')).toBe(200)
    expect(await refreshPage(request, `/checkout/confirmacao/${REF}`)).toBe(200)
    expect(await refreshPage(request, '/carrinho/frete')).toBe(405)
    expect(await refreshPage(request, '/checkout/pix-aberto')).toBe(405)
    expect(await refreshPage(request, '/')).toBe(200)
  })

  const form = (page: Page) => page.locator('main form')
  const field = (page: Page, name: string) => form(page).getByRole('textbox', { name, exact: true })
  const pacRadio = (page: Page) =>
    form(page).getByRole('radiogroup', { name: 'Opções de entrega' }).getByRole('radio', {
      name: PAC,
    })
  const methods = (page: Page) => page.getByRole('radiogroup', { name: 'Forma de pagamento' })
  const pixRadio = (page: Page) => methods(page).getByRole('radio', { name: 'Pix' })
  const generate = (page: Page) => page.getByRole('button', { name: 'Gerar código Pix' })
  const pixCode = (page: Page) => page.getByRole('textbox', { name: 'Código Pix copia e cola' })
  const heading = (page: Page) => page.getByRole('heading', { level: 1 })
  const cartKeys = (page: Page) =>
    page.evaluate(() => [localStorage.getItem('cart'), localStorage.getItem('cart_secret')])
  /** O carrinho da conta no navegador: o id, sem segredo (só o convidado o tem; D-0036). */
  const ACCOUNT_CART = [expect.any(String), null]
  /**
   * As chaves para o `expect.poll`, que não tenta de novo quando a leitura lança: a leitura
   * que cai na recarga da página (a saída do carrinho comprado recarrega de propósito) é
   * "ainda não", não erro (instável no e2e do grupo 1, 07/12/2026).
   */
  const polledCartKeys = (page: Page) =>
    cartKeys(page).catch((error: unknown) => {
      if (String(error).includes('Execution context was destroyed')) return 'recarregando'
      throw error
    })

  /** O `initiate` respondido aqui, uma resposta por chamada (a última se repete); devolve os corpos. */
  async function answerInitiate(page: Page, ...answers: object[]) {
    const bodies: Record<string, unknown>[] = []
    await page.route(INITIATE, (route) => {
      bodies.push(route.request().postDataJSON())
      return route.fulfill({ json: answers[Math.min(bodies.length, answers.length) - 1] })
    })
    return bodies
  }

  /** O estado da compra respondido aqui: `set` troca o que ele diz; `asked`, as referências. */
  async function answerStatus(page: Page, first: CheckoutStatus) {
    let current = first
    const asked: string[] = []
    await page.route(
      (url) => url.pathname === '/checkout/estado',
      (route) => {
        asked.push(new URL(route.request().url()).searchParams.get('ref') ?? '')
        return route.fulfill({ json: current, headers: { 'Cache-Control': 'no-store' } })
      },
    )
    return {
      asked,
      set: (next: CheckoutStatus) => {
        current = next
      },
    }
  }

  /** Digita como a pessoa (as máscaras recebem tecla a tecla). */
  async function typeInto(page: Page, name: string, value: string) {
    await field(page, name).click()
    await field(page, name).pressSequentially(value)
  }

  /**
   * Os falsos no lugar do Turnstile e do Mercado Pago, o 13 na Pequena no carrinho e a
   * Entrega preenchida do zero até o Pagamento (o e-mail é o da conta, já na tela). Devolve as
   * chaves do carrinho da conta.
   */
  async function cartToPayment(page: Page) {
    await fakeTurnstile(page)
    await fakeMercadoPagoSdk(page)
    const email = await guideInCartPage(page)
    const keys = await cartKeys(page)
    expect(keys).toEqual(ACCOUNT_CART)
    await cartToDelivery(page)
    await expect(field(page, 'E-mail')).toHaveValue(email!)
    await field(page, 'Nome completo').fill(BUYER.name)
    await typeInto(page, 'Celular / WhatsApp', BUYER.phone)
    await typeInto(page, 'CPF', BUYER_CPF)
    await typeInto(page, 'Comece pelo CEP', BUYER.cep)
    await expect(field(page, 'Cidade')).toHaveValue('Rio de Janeiro')
    await field(page, 'Rua / Avenida').fill(BUYER.street)
    await field(page, 'Número').fill(BUYER.number)
    await field(page, 'Bairro').fill(BUYER.district)
    // O rádio fica sob o desenho do cartão da opção: o clique vai ao cartão.
    await form(page)
      .locator('[data-slot="shipping-option"]')
      .filter({ has: page.getByRole('radio', { name: PAC }) })
      .click()
    await expect(pacRadio(page)).toBeChecked()
    await page.getByRole('button', { name: 'Continuar para o pagamento' }).click()
    await expect(page).toHaveURL(pagamento)
    await expect(methods(page)).toBeVisible()
    return keys
  }

  /** Pix marcado e "Gerar código Pix": o código do `initiate` falso à vista. */
  async function generatePix(page: Page) {
    await pixRadio(page).check()
    await generate(page).click()
    await expect(pixCode(page)).toHaveValue(PIX.qrCode)
  }

  /**
   * O pagamento aprovado, como o webhook o deixa: o carrinho do navegador marcado como
   * comprado no banco (é por ele que a Confirmação sabe que o carrinho de lá é o comprado)
   * e o estado da compra `pago`.
   */
  async function approve(
    page: Page,
    status: Awaited<ReturnType<typeof answerStatus>>,
    forma: 'pix' | 'card',
  ) {
    const [cartID] = await cartKeys(page)
    await markCartPurchased(cartID)
    status.set(paid(forma))
  }

  /**
   * A Confirmação paga: as chaves do carrinho saem (pela recarga) e "Voltar à loja" mostra
   * o carrinho vazio no cabeçalho. O `pago` chega na consulta seguinte (a cada 5 s).
   */
  async function expectCartGone(page: Page) {
    await expect(page).toHaveURL(confirmacao, { timeout: 15_000 })
    await expect(heading(page)).toHaveText(PAID_TITLE, { timeout: 15_000 })
    await expect.poll(() => polledCartKeys(page)).toEqual([null, null])
    const shop = page.getByRole('main').getByRole('link', { name: 'Voltar à loja' })
    await expectHydrated(shop)
    await shop.click()
    await expect(page).toHaveURL(`${base}/`)
    await expect(headerCart(page)).toHaveAccessibleName('Carrinho, 0 itens')
    expect(await cartKeys(page)).toEqual([null, null])
  }

  test('Pix do começo ao fim: carrinho → Entrega → Pagamento → QR → pago → Confirmação, sem o carrinho', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    const bodies = await answerInitiate(page, PIX_CREATED)
    const status = await answerStatus(page, AGUARDANDO)
    await cartToPayment(page)
    await generatePix(page)
    await expect(page.getByRole('img', { name: /^QR Code do Pix de R\$/ })).toBeVisible()
    expect(bodies).toHaveLength(1)
    expect(bodies[0]).toMatchObject({
      payment: { method: 'pix' },
      payer: { cpf: BUYER_CPF },
      shipping: { service: 'pac', seenCents: 2490 },
      seenProductsCents: 3290,
    })
    // O Pagamento confere o código pela referência e segue na tela enquanto ele espera. A URL é
    // conferida depois da consulta seguinte: ela só sai depois de a tela ler o `aguardando` da
    // anterior (uma consulta por vez), e a tela que saísse com ele já estaria em outro endereço.
    await expect.poll(() => status.asked, { timeout: 15_000 }).toContain(REF)
    const seen = status.asked.length
    await expect.poll(() => status.asked.length, { timeout: 15_000 }).toBeGreaterThan(seen)
    await expect(page).toHaveURL(pagamento)
    await expect(pixCode(page)).toHaveValue(PIX.qrCode)

    await approve(page, status, 'pix')
    await expectCartGone(page)
    expect(new Set(status.asked)).toEqual(new Set([REF]))
  })

  // O Pix pago no app do banco, e a volta à aba do Pagamento: o carrinho é lido de novo
  // (já comprado) na mesma hora em que o estado é conferido. O carrinho comprado não pode
  // tirar o cliente dali para o /carrinho: a espera o leva à Confirmação, com o pedido.
  test('Pix pago fora da aba: o carrinho relido já comprado não tira o cliente do Pagamento; a espera leva à Confirmação, sem o carrinho', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await answerInitiate(page, PIX_CREATED)
    const status = await answerStatus(page, AGUARDANDO)
    const [cartID] = await cartToPayment(page)
    await generatePix(page)
    await markCartPurchased(cartID)

    // A aba volta à vista: o carrinho é lido de novo, e chega comprado.
    const reread = page.waitForResponse(
      (response) => CART_READ.test(response.url()) && response.request().method() === 'GET',
    )
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    expect(await (await reread).json()).toHaveProperty('purchasedAt')
    // O estado ainda diz "aguardando": a tela segue no Pagamento, com o código e o carrinho.
    const seen = status.asked.length
    await expect.poll(() => status.asked.length, { timeout: 15_000 }).toBeGreaterThan(seen)
    await expect(page).toHaveURL(pagamento)
    await expect(pixCode(page)).toHaveValue(PIX.qrCode)
    expect((await cartKeys(page))[0]).toBe(cartID)

    status.set(paid('pix'))
    await expectCartGone(page)
  })

  // O GRAVE da revisão da rodada 11D: a Confirmação não chegou a ver o `pago` (o Pix pago no
  // app do banco, a aba fechada) e o carrinho comprado ficava no navegador, preso num laço
  // (Entrega → pagar → 409 "Este carrinho já foi comprado." → /carrinho com os mesmos itens).
  test('carrinho já comprado no banco: a Entrega leva ao /carrinho vazio, com o aviso; um carrinho novo chega ao Pagamento', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await guideInCartPage(page)
    const bought = await cartKeys(page)
    expect(bought).toEqual(ACCOUNT_CART)
    await markCartPurchased(bought[0])

    // A volta à loja, direto na Entrega (carga nova: o carrinho salvo é lido do servidor).
    await page.goto(entrega)
    await expect(page).toHaveURL(`${base}/carrinho`)
    const main = page.getByRole('main')
    await expect(main.getByRole('heading', { name: 'Seu carrinho está vazio' })).toBeVisible()
    const notice = page.locator('[data-sonner-toast]')
    await expect(notice).toHaveCount(1)
    await expect(notice.getByRole('alert')).toHaveText('Este carrinho já foi comprado.')
    // O cabeçalho também: o carrinho sem contagem.
    await expect(
      page.getByRole('banner').getByRole('link', { name: 'Carrinho, você está nesta página' }),
    ).toBeVisible()
    await expect.poll(() => polledCartKeys(page)).toEqual([null, null])

    // O aviso vale uma vez: recarregar o /carrinho não o repete.
    await page.reload()
    await expect(main.getByRole('heading', { name: 'Seu carrinho está vazio' })).toBeVisible()
    await expect(notice).toHaveCount(0)

    // Um carrinho novo, do zero ao Pagamento; o comprado segue no banco.
    const fresh = await cartToPayment(page)
    expect(fresh[0]).not.toBe(bought[0])
    // A dona lê o carrinho dela pela sessão.
    const kept = await asAccount(page, `/api/carts/${bought[0]}`)
    expect(kept.status()).toBe(200)
    expect((await kept.json()).items).toHaveLength(1)
  })

  // Decisão do dono (03/12/2026): o carrinho comprado sai em qualquer página da loja, não só
  // no checkout e no `/carrinho`. Antes, no produto, o mini-carrinho seguia com os itens já
  // comprados e o "Adicionar" punha o item novo nele (perdido ao abrir o `/carrinho`).
  test('carrinho já comprado no banco: abrir um produto deixa o cliente nele, com o mini-carrinho vazio e o aviso; o "Adicionar" seguinte cria um carrinho novo', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await guideInCartPage(page)
    const bought = await cartKeys(page)
    expect(bought).toEqual(ACCOUNT_CART)
    await markCartPurchased(bought[0])

    // A volta à loja, direto num produto (carga nova: o carrinho salvo é lido do servidor).
    await page.goto(guideProduct)
    const notice = page.locator('[data-sonner-toast]')
    await expect(notice).toHaveCount(1)
    await expect(notice.getByRole('alert')).toHaveText('Este carrinho já foi comprado.')
    // O cliente segue no produto (a página só recarregou), sem o carrinho comprado.
    await expect(page).toHaveURL(guideProduct)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(headerCart(page)).toHaveAccessibleName('Carrinho, 0 itens')
    await expect.poll(() => polledCartKeys(page)).toEqual([null, null])

    // O "Adicionar" cria um carrinho novo; o comprado segue no banco, só com o item dele.
    await addToCart(page)
    await expect(headerCart(page)).toHaveAccessibleName('Carrinho, 1 item')
    const fresh = await cartKeys(page)
    expect(fresh).toEqual(ACCOUNT_CART)
    expect(fresh[0]).not.toBe(bought[0])
    // A dona lê o carrinho dela pela sessão.
    const kept = await asAccount(page, `/api/carts/${bought[0]}`)
    expect(kept.status()).toBe(200)
    expect((await kept.json()).items).toHaveLength(1)

    // O aviso vale uma vez: recarregar o produto não o repete, e o carrinho novo fica.
    await page.reload()
    await expect(headerCart(page)).toHaveAccessibleName('Carrinho, 1 item')
    await expect(notice).toHaveCount(0)
  })

  test('Cartão em análise: a Confirmação diz que está em análise (axe 1440 e 320 px) e o carrinho fica; depois pago, ele sai', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await answerInitiate(page, {
      message: 'Pagamento iniciado.',
      reference: REF,
      status: 'in_process',
    })
    const status = await answerStatus(page, EM_ANALISE)
    const keys = await cartToPayment(page)
    await methods(page).getByRole('radio', { name: 'Cartão de crédito' }).check()
    const pay = page.locator('[data-slot="card-brick"]').getByRole('button', { name: 'Pagar' })
    await expect(pay).toBeVisible()
    await pay.click()

    await expect(page).toHaveURL(confirmacao)
    await expect(heading(page)).toHaveText('Pagamento em análise')
    await expect(page.getByRole('main')).toContainText(
      'O Mercado Pago está analisando o pagamento. Quando ele responder, o resultado aparece nesta página.',
    )
    await expectNoAxeViolations(page)
    await page.setViewportSize({ width: 320, height: 800 })
    await expectNoAxeViolations(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    // Uma consulta a mais (a espera segue no `em_analise`) e o carrinho ainda no navegador.
    const seen = status.asked.length
    await expect.poll(() => status.asked.length, { timeout: 15_000 }).toBeGreaterThan(seen)
    await expect.poll(() => polledCartKeys(page)).toEqual(keys)

    await approve(page, status, 'card')
    await expectCartGone(page)
  })

  test('frete_mudou: o aviso com o foco, o frete novo no resumo e "Confirmar" gera com ele, o QR com o total novo; axe 1440 e 320 px, toque e largura em 320 px', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    const NEW_CENTS = 3190
    // O total do Pix com o frete novo (R$ 32,90 − 5% + R$ 31,90), o que o Pix gerado cobra.
    const NEW_PIX_CENTS = 6316
    // O texto do servidor (src/lib/checkout/shippingCharge.ts), com o valor novo.
    const CHANGED = `O frete mudou para ${formatBRL(NEW_CENTS)}. Confira o novo total e confirme.`
    const bodies = await answerInitiate(
      page,
      {
        error: true,
        status: 409,
        code: 'frete_mudou',
        message: CHANGED,
        details: { cents: NEW_CENTS },
      },
      // o Pix gerado com o frete novo cobra o total novo
      { ...PIX_CREATED, pix: { ...PIX, totalCents: NEW_PIX_CENTS } },
    )
    await answerStatus(page, AGUARDANDO)
    await cartToPayment(page)
    await pixRadio(page).check()
    await generate(page).click()

    const panel = page.locator('[data-slot="pix-panel"]')
    const message = panel.locator('p[tabindex="-1"]')
    await expect(message).toHaveText(CHANGED)
    await expect(message).toBeFocused()
    await expect(
      cartSummary(page)
        .locator('p')
        .filter({ hasText: /^Entrega/ }),
    ).toHaveText(`EntregaCorreios PAC ${formatBRL(NEW_CENTS)}`)
    const confirm = panel.getByRole('button', { name: 'Confirmar' })
    await expect(confirm).toBeVisible()
    await expect(pixCode(page)).toHaveCount(0)
    expect(bodies).toHaveLength(1)

    await expectNoAxeViolations(page)
    await page.setViewportSize({ width: 320, height: 800 })
    await expectNoAxeViolations(page)
    // Em 320 px, o aviso e o "Confirmar": toque de 44 px e sem rolagem lateral.
    expect(await smallTouchTargets(page, '[data-slot="pix-panel"]')).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await page.setViewportSize({ width: 1440, height: 900 })

    // Só o "Confirmar" cobra, e com o frete novo; o QR diz o total novo, o que o Pix cobra.
    await confirm.click()
    await expect(pixCode(page)).toHaveValue(PIX.qrCode)
    await expect(
      page.getByRole('img', { name: `QR Code do Pix de ${formatBRL(NEW_PIX_CENTS)}`, exact: true }),
    ).toBeVisible()
    expect(bodies).toHaveLength(2)
    expect(bodies[1]).toMatchObject({ shipping: { service: 'pac', seenCents: NEW_CENTS } })
  })

  test('F5 no Pagamento com Pix pendente: o mesmo código volta, sem pedir o CPF nem gerar outro (Foco 3); pago, a Confirmação, sem o carrinho', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    const bodies = await answerInitiate(page, PIX_CREATED)
    const status = await answerStatus(page, AGUARDANDO)
    await cartToPayment(page)
    await generatePix(page)

    // Daqui em diante o servidor (falso) conhece o Pix pendente deste carrinho.
    const asked: string[] = []
    await page.route('**/checkout/pix-aberto', (route) => {
      asked.push(route.request().postData() ?? '')
      return route.fulfill({
        json: { reference: REF, pix: PIX },
        headers: { 'Cache-Control': 'no-store' },
      })
    })
    await page.reload()
    await expect(pixCode(page)).toHaveValue(PIX.qrCode)
    await expect(page).toHaveURL(pagamento)
    await expect(pixRadio(page)).toBeChecked()
    await expect(generate(page)).toHaveCount(0)
    await expect(page.locator('[data-slot="pix-result"] img')).toBeVisible()
    // A pergunta ao Pix aberto, sem CPF (no dev, o StrictMode monta o efeito duas vezes: a 1ª
    // pergunta, abortada, pode chegar aqui também); nenhuma cobrança nova.
    expect(asked.length).toBeGreaterThanOrEqual(1)
    expect(asked.length).toBeLessThanOrEqual(2)
    for (const body of asked) {
      expect(body).not.toContain(BUYER_CPF)
      expect(JSON.parse(body)).not.toHaveProperty('payer')
    }
    expect(bodies).toHaveLength(1)

    // O código reaberto segue conferido: pago, a Confirmação dele, sem o carrinho.
    await approve(page, status, 'pix')
    await expectCartGone(page)
    expect(new Set(status.asked)).toEqual(new Set([REF]))
  })

  test('SDK do Mercado Pago bloqueado: o Cartão dá a mensagem e o Pix vai até a Confirmação (Foco 5)', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    const bodies = await answerInitiate(page, PIX_CREATED)
    const status = await answerStatus(page, AGUARDANDO)
    await cartToPayment(page)
    // O bloqueador de anúncios: o SDK e o script de segurança não chegam. A rota posta
    // depois vale antes da do falso (o Playwright confere da última para a primeira).
    const blocked: string[] = []
    page.on('requestfailed', (request) => blocked.push(new URL(request.url()).host))
    for (const host of ['sdk.mercadopago.com', 'www.mercadopago.com']) {
      await page.route(`https://${host}/**`, (route) => route.abort('blockedbyclient'))
    }

    await methods(page).getByRole('radio', { name: 'Cartão de crédito' }).check()
    const cardPanel = page.locator('[data-slot="card-panel"]')
    await expect(cardPanel).toContainText(
      'Não foi possível carregar o pagamento com cartão. Use o Pix ou tente de novo.',
    )
    await expect(cardPanel.getByRole('button', { name: 'Tentar de novo' })).toBeVisible()
    await expect(page.locator('[data-slot="card-brick"]')).toHaveCount(0)
    expect(blocked).toContain('sdk.mercadopago.com')

    await generatePix(page)
    // Sem o script de segurança, o Pix vai sem a identificação do aparelho.
    expect(bodies).toHaveLength(1)
    expect(bodies[0]).toMatchObject({ payment: { method: 'pix' } })
    expect(bodies[0]).not.toHaveProperty('deviceId')
    expect(blocked).toContain('www.mercadopago.com')
    await approve(page, status, 'pix')
    await expectCartGone(page)
  })

  test('só teclado: o fluxo do Pix inteiro com Tab, Enter e Espaço; o foco só fica no body ao abrir o /carrinho e na recarga da Confirmação', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await answerInitiate(page, PIX_CREATED)
    const status = await answerStatus(page, AGUARDANDO)
    await fakeTurnstile(page)
    await fakeMercadoPagoSdk(page)
    const email = await guideInCartPage(page)
    // A `/carrinho` carregada de novo: o teclado começa do topo dela.
    await page.goto(`${base}/carrinho`)

    const focusOffBody = async (where: string) =>
      expect(
        await page.evaluate(
          () => document.activeElement !== null && document.activeElement !== document.body,
        ),
        `foco no body: ${where}`,
      ).toBe(true)
    /**
     * Uma tecla, com o foco conferido antes (a tela não o perdeu desde a tecla anterior,
     * por exemplo ao trocar um painel) e depois dela.
     */
    const press = async (key: string, where: string) => {
      await focusOffBody(`antes de ${key} em ${where}`)
      await page.keyboard.press(key)
      await focusOffBody(`depois de ${key} em ${where}`)
    }
    /** O 1º Tab de uma página carregada de novo: o foco sai do documento, sem conferir antes. */
    const firstTab = async (where: string) => {
      await page.keyboard.press('Tab')
      await focusOffBody(`depois do 1º Tab em ${where}`)
    }
    /** Tab até `target` ter o foco, conferindo o foco a cada tecla. */
    const tabTo = async (target: Locator, where: string) => {
      await expect(target).toBeVisible()
      for (let step = 0; step < 80; step++) {
        if (await target.evaluate((el) => el === document.activeElement)) return
        await press('Tab', where)
      }
      throw new Error(`Tab não chegou a ${where}`)
    }
    const typeIn = async (target: Locator, where: string, value: string) => {
      await tabTo(target, where)
      await page.keyboard.type(value)
      await focusOffBody(where)
    }

    const finish = cartSummary(page).getByRole('link', { name: 'Finalizar compra' })
    await expectHydrated(finish)
    await firstTab('/carrinho')
    await tabTo(finish, '"Finalizar compra"')
    // O checkout abre numa carga nova (`<a>`: a CSP rígida dele, D-0053). O documento sai
    // com o Enter: o foco só se confere de novo na Entrega carregada (o h1, logo abaixo).
    await focusOffBody('antes de Enter em "Finalizar compra"')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(entrega)
    await expectDeliveryReady(page)
    await expect(page.getByRole('heading', { level: 1, name: 'Entrega' })).toBeFocused()

    // O e-mail é o da conta, só leitura: o Tab passa por ele (segue focável), sem digitar.
    await tabTo(field(page, 'E-mail'), 'E-mail')
    await expect(field(page, 'E-mail')).toHaveValue(email!)
    await typeIn(field(page, 'Nome completo'), 'Nome', BUYER.name)
    await typeIn(field(page, 'Celular / WhatsApp'), 'Celular', BUYER.phone)
    await typeIn(field(page, 'CPF'), 'CPF', BUYER_CPF)
    await typeIn(field(page, 'Comece pelo CEP'), 'CEP', BUYER.cep)
    // O CEP consultado sai da tela e o foco vai à Rua (o 1º campo vazio).
    await expect(field(page, 'Rua / Avenida')).toBeFocused()
    await page.keyboard.type(BUYER.street)
    await typeIn(field(page, 'Número'), 'Número', BUYER.number)
    await typeIn(field(page, 'Bairro'), 'Bairro', BUYER.district)
    await tabTo(pacRadio(page), 'PAC')
    await press('Space', 'PAC')
    await expect(pacRadio(page)).toBeChecked()
    await expect(pacRadio(page)).toBeFocused()
    await tabTo(page.getByRole('button', { name: 'Continuar para o pagamento' }), 'Continuar')
    await press('Enter', 'Continuar')

    await expect(page).toHaveURL(pagamento)
    await expect(heading(page)).toBeFocused()
    await tabTo(pixRadio(page), 'Pix')
    await press('Space', 'Pix')
    await expect(pixRadio(page)).toBeChecked()
    await expect(pixRadio(page)).toBeFocused()
    await tabTo(generate(page), 'Gerar código Pix')
    await press('Enter', 'Gerar código Pix')
    // O código gerado agora leva o foco ao "Copiar código".
    await expect(pixCode(page)).toHaveValue(PIX.qrCode)
    await expect(page.getByRole('button', { name: 'Copiar código' })).toBeFocused()

    await approve(page, status, 'pix')
    await expect(page).toHaveURL(confirmacao, { timeout: 15_000 })
    // O pedido só aparece depois da recarga (a limpeza do carrinho comprado vem antes).
    await expect(heading(page)).toHaveText(PAID_TITLE, { timeout: 15_000 })
    // O carrinho sai pela recarga da página: o navegador começa do topo, com o foco no
    // documento (é a carga nova de uma página, não uma troca de tela); daí, só o teclado.
    await expect.poll(() => polledCartKeys(page)).toEqual([null, null])
    const shop = page.getByRole('main').getByRole('link', { name: 'Voltar à loja' })
    await expectHydrated(shop)
    await firstTab('a Confirmação recarregada')
    await tabTo(shop, '"Voltar à loja"')
    await press('Enter', '"Voltar à loja"')
    await expect(page).toHaveURL(`${base}/`)
    await expect(headerCart(page)).toHaveAccessibleName('Carrinho, 0 itens')
  })
})
