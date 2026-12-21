import { expect, test, type Page } from '@playwright/test'
import { createLocalReq, getPayload } from 'payload'

import type { Order, Transaction } from '@/payload-types'
import { runPaymentCheck } from '@/payments/jobs/paymentCheck'
import { mercadoPagoGateway } from '@/payments/mercadopago/client'
import config from '../../src/payload.config.js'
import { BUYER_CPF } from '../helpers/checkoutData'
import {
  base,
  cartToDelivery,
  deleteCheckoutCatalog,
  expectNoAxeViolations,
  guideInCartPage,
  seedCheckoutCatalog,
} from '../helpers/checkoutE2e'
import { refreshDevCache, refreshPage, refreshProductPage } from '../helpers/devCache'
import { fakeTurnstile } from '../helpers/fakeTurnstile'
import { signedNotification } from '../helpers/mercadopagoWebhook'
import { clearPaymentJobs } from '../helpers/paymentQueue'
import { SANDBOX_WEBHOOK_SECRET } from '../helpers/sandboxPurchase'

/**
 * Parte 7 do checkout: a compra inteira de verdade, do produto ao "Pedido … confirmado", com a
 * loja, o navegador e o Mercado Pago juntos (`pnpm test:sandbox`, `playwright.sandbox.config.ts`).
 * O que os outros testes provam por partes: o `test:net` cria e lê pagamentos no sandbox sem
 * navegador e testa o formulário do cartão (Brick) real fora da loja; o `test:e2e` faz a compra no
 * navegador com o Mercado Pago falso. Aqui, nada do Mercado Pago é falso: o SDK e o Brick vêm dele,
 * o servidor cria a order na conta de TESTE (conferida antes, `sandboxSetup`) e o pedido só nasce
 * do aviso, que o webhook confere lendo a order na API. O aviso o próprio teste entrega, assinado
 * (sem túnel), só depois que o Mercado Pago diz que aprovou.
 *
 * Falsos que ficam: o Melhor Envio e o ViaCEP (o servidor da porta 3999; PAC R$ 24,90 para o
 * 20040-020) e o Turnstile na tela (o servidor confere o token com a chave de teste da
 * Cloudflare). No sandbox o nome decide o resultado (página "Cartões de teste" do Mercado Pago):
 * titular do cartão `APRO` aprova e `OTHE` recusa; o Pix do comprador "APRO" é aprovado sozinho
 * em cerca de 8 s (medido em 05/12/2026).
 * Às vezes o sandbox deixa esse Pix `pending` por mais de 60 s (P-2036): o teste cancela o Pix,
 * anota no registro e compra de novo, uma vez só (`startOverAfterStuckPix`).
 *
 * Quem cria o pedido é conferido no histórico (`paymentEvents.source`): o aviso (`webhook`) ou a
 * conferência periódica (`conferencia`). Para isso o teste segura, no navegador, as consultas do
 * estado da compra (`holdStatus`): sozinha, a tela que espera lê o Mercado Pago depois de 10 s e
 * criaria o pedido antes do aviso (origem `estado`, `src/lib/checkout/status.ts`).
 *
 * Roda em 3 projetos do config: Chromium e Firefox do computador e o celular (Chromium). O caminho
 * até a Entrega (`guideInCartPage`, `cartToDelivery`) é o do computador; dali em diante, a tela do
 * projeto. Só no computador (Chromium e Firefox): o axe do Pagamento com o Brick real (1440 e
 * 320 px). Só no Chromium do computador (a regra é do servidor): o aviso perdido (a conferência
 * periódica) e as duas abas.
 *
 * Limite: o servidor é o `pnpm dev`, com a CSP do desenvolvimento (`'unsafe-eval'` a mais,
 * `src/lib/csp.ts`). "Nenhuma violação da CSP" aqui não prova a CSP da produção com o Mercado
 * Pago real; quem confere a de produção é o `test:perf` (build de produção), sem o Brick real.
 */
const pagamento = `${base}/checkout/pagamento`
const startedAt = new Date()

/** O SKU do 13 na Pequena, o produto que a cliente compra (tests/helpers/catalogFixtures.ts). */
const SMALL_SKU = 'E2E-CAT-13-P'
/** O produto do `SMALL_SKU` (o 13, `guideInCartPage`). */
const GUIDE_SLUG = 'e2e-catalogo-13'
/** O estoque do 13 na Pequena no começo de cada projeto (o de `catalogFixtures.ts`). */
const SMALL_STOCK = 5
/** Mais velha que isto, a tentativa aberta com o id do MP entra na conferência (`runPaymentCheck`). */
const CHECK_AGE_MS = 11 * 60_000

/**
 * O que cada compra cobra, em centavos: o 13 na Pequena (R$ 32,90) + o PAC (R$ 24,90); no Pix, o
 * desconto de 5% só no produto (`pixPrice`: R$ 31,26).
 */
const CARD_CENTS = 3290 + 2490
const PIX_CENTS = 3126 + 2490

const onPhone = () => test.info().project.name === 'celular'
/** A regra é do servidor, não da tela: roda só no 1º projeto (Chromium do computador). */
const notFirstProject = () => test.info().project.name !== 'chromium'

/** Mastercard de crédito de teste do Brasil (validade 11/30, código 123), o do `test:net`. */
const CARD = { number: '5480832801033311', expiry: '1130', cvv: '123' }

const BUYER = {
  phone: '11987654321',
  cep: '20040020',
  street: 'Avenida Rio Branco',
  number: '156',
  district: 'Centro',
}
const PAC = 'Correios PAC, 5 a 7 dias úteis, R$ 24,90'

const form = (page: Page) => page.locator('main form')
const field = (page: Page, name: string) => form(page).getByRole('textbox', { name, exact: true })
const methods = (page: Page) => page.getByRole('radiogroup', { name: 'Forma de pagamento' })
const brick = (page: Page) => page.locator('[data-slot="card-brick"]')
const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const pixCode = (page: Page) => page.getByRole('textbox', { name: 'Código Pix copia e cola' })

/**
 * As violações da CSP da loja (o Brick real precisa passar por ela). Duas fontes: o evento
 * `securitypolicyviolation` do documento, que vale nos 3 navegadores; e o console, onde o Chromium
 * acusa também a do que nem chegou a carregar. O console sozinho não basta: o Playwright só ouve
 * o `console.*` da página no Firefox, e o aviso de CSP dele não passa por ali. Chamar antes do 1º
 * `goto` da página (o ouvinte entra a cada documento novo). O ouvinte conta só os documentos da
 * origem da loja: o `addInitScript` roda também nos iframes do Mercado Pago, que têm a CSP deles
 * (medido no Chromium: a violação num iframe de outra origem fica de fora, a da loja entra). O
 * console do Chromium não separa a origem; nas rodadas no PC (17/12/2026) ele nunca acusou nada
 * dos iframes do Brick.
 */
async function watchCsp(page: Page): Promise<string[]> {
  const violations: string[] = []
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text())
  })
  await page.exposeFunction('__cspViolation', (text: string) => violations.push(text))
  await page.addInitScript((origin) => {
    if (location.origin !== origin) return
    document.addEventListener('securitypolicyviolation', (event) => {
      const report = (window as unknown as { __cspViolation?: (text: string) => void })
        .__cspViolation
      report?.(`${event.effectiveDirective} bloqueou ${event.blockedURI || 'inline'}`)
    })
  }, new URL(base).origin)
  return violations
}

/** Digita como a pessoa (as máscaras recebem tecla a tecla). */
async function typeInto(page: Page, name: string, value: string) {
  await field(page, name).click()
  await field(page, name).pressSequentially(value)
}

/**
 * Uma cliente nova com o 13 na Pequena no carrinho, a Entrega preenchida do zero com `name` e
 * o PAC, até o Pagamento pronto. Devolve o id do carrinho da conta.
 */
async function cartToPayment(page: Page, name: string): Promise<number> {
  await fakeTurnstile(page)
  await guideInCartPage(page)
  const cartID = Number(await page.evaluate(() => localStorage.getItem('cart')))
  expect(cartID, 'o carrinho da conta no navegador').toBeGreaterThan(0)
  // Ainda em 1440 px: o "Finalizar compra" que o `cartToDelivery` usa é o do resumo, que só
  // aparece no computador (`CartSummary`, `max-lg:hidden`). Da Entrega em diante, a tela do projeto.
  await cartToDelivery(page)
  const viewport = test.info().project.use.viewport
  if (viewport) await page.setViewportSize(viewport)
  await deliveryToPayment(page, name)
  return cartID
}

/**
 * Segura as consultas do estado da compra (`GET /checkout/estado`) desta página até a função
 * devolvida ser chamada; dali em diante, elas passam (as seguradas também). Sem isso, a tela que
 * espera o pagamento lê o Mercado Pago depois de 10 s e cria o pedido antes do aviso do teste.
 */
async function holdStatus(page: Page): Promise<() => void> {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/checkout/estado?ref=*', async (route) => {
    await gate
    // A tela pode ter desistido da consulta (abortada) enquanto esperava.
    await route.continue().catch(() => undefined)
  })
  return release
}

/**
 * Espera a página ficar 10 quadros sem rolar. No Firefox, a rolagem que traz de volta à vista o
 * campo recém-digitado chega dezenas de ms depois do `fill`: caída entre o apertar e o soltar do
 * clique no PAC, ela tirou o cartão de baixo do ponteiro e o clique se perdeu (P-2045, trace de
 * 17/12/2026: a página voltou 104 px no meio do clique). A cliente rola com a mão, depois.
 */
async function scrollAtRest(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = window.scrollY
        let still = 0
        const tick = () => {
          if (window.scrollY === last) still++
          else {
            still = 0
            last = window.scrollY
          }
          if (still >= 10) resolve()
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
  )
}

/** A Entrega aberta e vazia preenchida do zero com `name` e o PAC; segue até o Pagamento pronto. */
async function deliveryToPayment(page: Page, name: string) {
  await field(page, 'Nome completo').fill(name)
  await typeInto(page, 'Celular / WhatsApp', BUYER.phone)
  await typeInto(page, 'CPF', BUYER_CPF)
  await typeInto(page, 'Comece pelo CEP', BUYER.cep)
  await expect(field(page, 'Cidade')).toHaveValue('Rio de Janeiro')
  await field(page, 'Rua / Avenida').fill(BUYER.street)
  await field(page, 'Número').fill(BUYER.number)
  await field(page, 'Bairro').fill(BUYER.district)
  await scrollAtRest(page)
  // O rádio fica sob o desenho do cartão da opção: o clique vai ao cartão.
  await form(page)
    .locator('[data-slot="shipping-option"]')
    .filter({ has: page.getByRole('radio', { name: PAC }) })
    .click()
  // Marcado logo depois do clique: a falha rara (P-2045) aponta o clique, não o "Continuar".
  await expect(form(page).getByRole('radio', { name: PAC })).toBeChecked()
  await page.getByRole('button', { name: 'Continuar para o pagamento' }).click()
  await expect(page).toHaveURL(pagamento)
  await expect(methods(page)).toBeVisible()
}

/** Digita num campo seguro do Brick (dentro do iframe do Mercado Pago). */
const typeSecure = (page: Page, name: string, value: string) =>
  brick(page)
    .frameLocator(`iframe[name="${name}"]`)
    .locator(`input[name="${name}"]`)
    .pressSequentially(value, { delay: 20 })

/** O Cartão marcado, com o Brick real pronto (os campos seguros prontos para digitar). */
async function chooseCard(page: Page) {
  await methods(page).getByRole('radio', { name: 'Cartão de crédito' }).check()
  await expect(page.locator('[data-slot="card-skeleton"]')).toHaveCount(0, { timeout: 30_000 })
  for (const name of ['cardNumber', 'expirationDate', 'securityCode']) {
    await brick(page)
      .frameLocator(`iframe[name="${name}"]`)
      .locator(`input[name="${name}"]`)
      .waitFor({ timeout: 30_000 })
  }
}

/** O Brick real preenchido com o titular `holder`, em 1x; aperta "Pagar". */
async function payByCard(page: Page, holder: 'APRO' | 'OTHE') {
  await chooseCard(page)
  await typeSecure(page, 'cardNumber', CARD.number)
  await typeSecure(page, 'expirationDate', CARD.expiry)
  await typeSecure(page, 'securityCode', CARD.cvv)
  await brick(page).locator('input[name="HOLDER_NAME"]').fill(holder)
  // O CPF vem da Entrega (`initialization` do Brick); digitado só se o Brick o pedir vazio.
  const document = brick(page).locator('input[name="DOCUMENT"]')
  if ((await document.count()) > 0 && !(await document.inputValue())) {
    await document.pressSequentially(BUYER_CPF)
  }
  await brick(page).locator('input[name="installments"][value="1"]').check()
  await brick(page).getByRole('button', { name: 'Pagar' }).click()
}

/** O Pix marcado e "Gerar código Pix": o copia e cola e o QR do Mercado Pago à vista. */
async function generatePix(page: Page) {
  await methods(page).getByRole('radio', { name: 'Pix' }).check()
  await page.getByRole('button', { name: 'Gerar código Pix' }).click()
  // O copia e cola do Pix (padrão do Banco Central: começa com "000201").
  await expect(pixCode(page)).toHaveValue(/^000201/, { timeout: 60_000 })
  await expect(page.getByRole('img', { name: /^QR Code do Pix de R\$/ })).toBeVisible()
}

/** A tentativa mais nova do carrinho, quando já tem o id da order do Mercado Pago. */
async function attemptOf(cartID: number): Promise<Transaction> {
  const payload = await getPayload({ config })
  let attempt: Transaction | undefined
  await expect
    .poll(
      async () => {
        const { docs } = await payload.find({
          collection: 'transactions',
          where: { cart: { equals: cartID } },
          sort: '-createdAt',
          limit: 1,
          depth: 0,
          overrideAccess: true,
        })
        attempt = docs[0]
        return attempt?.mercadopago?.paymentId ?? null
      },
      { timeout: 30_000, message: 'a tentativa com o id da order do Mercado Pago' },
    )
    .not.toBeNull()
  return attempt!
}

/** Uma tentativa relida do banco. */
async function attemptByID(id: number): Promise<Transaction> {
  const payload = await getPayload({ config })
  return payload.findByID({ collection: 'transactions', id, depth: 0, overrideAccess: true })
}

/** A variação do 13 na Pequena. */
async function smallVariant() {
  const payload = await getPayload({ config })
  const { docs } = await payload.find({
    collection: 'variants',
    where: { sku: { equals: SMALL_SKU } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  expect(docs, `a variação ${SMALL_SKU}`).toHaveLength(1)
  return docs[0]!
}

/** O estoque do 13 na Pequena agora. */
async function smallStock(): Promise<number> {
  return (await smallVariant()).inventory ?? 0
}

/** Quem criou o pedido: a origem do 1º evento `succeeded` da tentativa no histórico. */
async function settledBy(attemptID: number): Promise<string | undefined> {
  const payload = await getPayload({ config })
  const { docs } = await payload.find({
    collection: 'paymentEvents',
    where: {
      and: [{ transaction: { equals: attemptID } }, { status: { equals: 'succeeded' } }],
    },
    sort: 'createdAt',
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  return docs[0]?.source
}

/** Os pedidos da cliente da tentativa (a conta é nova a cada teste). */
async function ordersOf(attempt: Transaction): Promise<Order[]> {
  const payload = await getPayload({ config })
  const { docs } = await payload.find({
    collection: 'orders',
    where: { customer: { equals: attempt.customer as number } },
    depth: 0,
    overrideAccess: true,
  })
  return docs
}

/** Espera o Mercado Pago aprovar a order, lida na API como a loja lê. */
async function waitApproved(orderId: string) {
  await expect
    .poll(async () => (await mercadoPagoGateway().getPayment(orderId)).status, {
      timeout: 60_000,
      intervals: [3_000],
      message: 'o Mercado Pago aprova a order',
    })
    .toBe('approved')
}

/**
 * Se o Mercado Pago aprova a order em até 60 s (lida na API a cada 3 s, como `waitApproved`), sem
 * reprovar o teste quando não aprova: o Pix do comprador "APRO" às vezes fica `pending` bem mais
 * que isso no sandbox (P-2036; 2 de 9 na rodada de 21/12/2026, e 5 de 40 sem a loja no meio, na
 * medição de 17/12/2026).
 */
async function approvedWithin(orderId: string, ms = 60_000): Promise<boolean> {
  const until = Date.now() + ms
  for (;;) {
    if ((await mercadoPagoGateway().getPayment(orderId)).status === 'approved') return true
    if (Date.now() + 3_000 > until) return false
    await new Promise((resolve) => setTimeout(resolve, 3_000))
  }
}

/**
 * O Pix que o sandbox não aprovou em 60 s (P-2036, escolha do dono em 21/12/2026): cancelado no
 * Mercado Pago e anotado no registro do teste, e o navegador volta a ser de ninguém (sem a conta
 * nem o carrinho), para a compra começar de novo com uma cliente nova. Uma vez só: quem chama
 * reprova se o 2º também não for aprovado.
 */
async function startOverAfterStuckPix(page: Page, orderId: string) {
  const cancel = await mercadoPagoGateway()
    .cancelPayment(orderId)
    .then(
      (order) => `cancelado (${order.status})`,
      (error: unknown) =>
        `não cancelado: ${error instanceof Error ? error.message : String(error)}`,
    )
  const note = `o Mercado Pago não aprovou o Pix ${orderId} em 60 s; ${cancel}; compra nova (P-2036)`
  test.info().annotations.push({ type: 'P-2036', description: note })
  console.warn(`[test:sandbox] ${note}`)
  await page.evaluate(() => {
    localStorage.clear()
    sessionStorage.clear()
  })
  await page.context().clearCookies()
}

/** Entrega ao webhook da loja, pelo HTTP, o aviso assinado da order, como o Mercado Pago faria. */
async function notify(orderId: string) {
  const { url, headers, body } = signedNotification(orderId, { secret: SANDBOX_WEBHOOK_SECRET })
  const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) })
  expect(response.status, 'o webhook aceita o aviso').toBe(200)
}

/**
 * Espera o Mercado Pago aprovar a order (lida na API, como o webhook lê) e entrega o aviso
 * assinado ao webhook da loja, pelo HTTP, como o Mercado Pago faria.
 */
async function notifyWhenApproved(orderId: string) {
  await waitApproved(orderId)
  await notify(orderId)
}

/**
 * O pagamento virou 1 pedido só, de `cents` (o valor que a compra cobra, pago no Mercado Pago),
 * criado por `source`; o estoque baixou 1 unidade (de `stockBefore`). Solta as consultas do
 * estado (`release`): a Confirmação mostra o pedido pelo código, e "Ver meu pedido" leva a ele, em
 * "Meus pedidos".
 */
async function expectOrder(
  page: Page,
  attemptID: number,
  {
    stockBefore,
    cents,
    source,
    release,
  }: { stockBefore: number; cents: number; source: 'webhook' | 'conferencia'; release: () => void },
) {
  const payload = await getPayload({ config })
  const attempt = await payload.findByID({
    collection: 'transactions',
    id: attemptID,
    depth: 0,
    overrideAccess: true,
  })
  expect(attempt.status).toBe('succeeded')
  expect(attempt.amount, 'o valor da tentativa').toBe(cents)
  expect(attempt.mercadopago?.paidAmount, 'o valor pago no Mercado Pago').toBe(cents)
  expect(await settledBy(attemptID), 'quem criou o pedido').toBe(source)
  const order = (await payload.findByID({
    collection: 'orders',
    id: attempt.order as number,
    depth: 0,
    overrideAccess: true,
  })) as Order
  expect(order.amount).toBe(cents)
  expect(order.code, 'o código curto do pedido').toBeTruthy()
  expect(
    (await ordersOf(attempt)).map(({ id }) => id),
    '1 pedido só',
  ).toEqual([order.id])
  expect(await smallStock(), 'o estoque baixa 1 unidade').toBe(stockBefore - 1)

  // A tela que espera consulta o estado a cada 5 s: solta, ela acha o pedido.
  release()
  await expect(page).toHaveURL(/\/checkout\/confirmacao\//, { timeout: 20_000 })
  await expect(heading(page)).toHaveText(`Pedido ${order.code} confirmado`, { timeout: 20_000 })
  await page.getByRole('main').getByRole('link', { name: 'Ver meu pedido' }).click()
  await expect(page).toHaveURL(`${base}/orders/${order.code}`)
  await expect(heading(page)).toContainText(order.code!)
}

test.describe('compra inteira no sandbox do Mercado Pago', () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(180_000)
    await seedCheckoutCatalog(request)
    // O catálogo de uma rodada que caiu no meio fica no banco com o estoque gasto: volta ao de
    // começo (cada projeto compra até 4 unidades). Direto no banco, só o estoque; depois, o cache
    // da loja relido do banco (o `seedCheckoutCatalog` gravou a página com o estoque gasto).
    const variant = await smallVariant()
    if (variant.inventory !== SMALL_STOCK) {
      const payload = await getPayload({ config })
      await payload.db.updateOne({
        collection: 'variants',
        id: variant.id,
        data: { inventory: SMALL_STOCK },
      })
      await refreshDevCache(request)
      expect(await refreshProductPage(request, GUIDE_SLUG)).toBe(200)
    }
    expect(await smallStock()).toBe(SMALL_STOCK)
    expect(await refreshPage(request, '/checkout/pagamento')).toBe(200)
  })

  test.afterAll(async ({ request }) => {
    test.setTimeout(120_000)
    const payload = await getPayload({ config })
    try {
      // O pedido novo adianta a fila no servidor (`kickPaymentQueue`): espera a rodada desta vez
      // acabar antes de esvaziar a fila (ela não roda sozinha no banco de teste) e apagar o
      // catálogo. Só as tarefas mexidas nesta rodada: uma presa de outra rodada não segura a limpeza.
      await expect
        .poll(
          async () =>
            (
              await payload.count({
                collection: 'payload-jobs',
                where: {
                  and: [
                    { processing: { equals: true } },
                    { updatedAt: { greater_than: startedAt.toISOString() } },
                  ],
                },
                overrideAccess: true,
              })
            ).totalDocs,
          { timeout: 60_000, message: 'nenhuma tarefa da fila rodando' },
        )
        .toBe(0)
    } finally {
      await clearPaymentJobs(payload)
      await deleteCheckoutCatalog(request, startedAt)
    }
  })

  test('cartão aprovado: Brick real → order no Mercado Pago → aviso (repetido) → 1 pedido → Confirmação e "Meus pedidos"', async ({
    page,
  }) => {
    test.setTimeout(240_000)
    const csp = await watchCsp(page)
    const release = await holdStatus(page)
    const cartID = await cartToPayment(page, 'Maria da Silva')
    const stockBefore = await smallStock()
    await payByCard(page, 'APRO')
    // A Confirmação da tentativa espera: sem o aviso, nada de pedido.
    await expect(page).toHaveURL(/\/checkout\/confirmacao\//, { timeout: 60_000 })
    const attempt = await attemptOf(cartID)
    expect(attempt.mercadopago?.paymentMethodId).toBe('master')
    expect(attempt.mercadopago?.installments).toBe(1)
    expect(await ordersOf(attempt)).toEqual([])

    const orderId = attempt.mercadopago!.paymentId!
    await notifyWhenApproved(orderId)
    // O Mercado Pago reenvia avisos: o 2º não cria outro pedido nem baixa o estoque de novo.
    await notify(orderId)
    await expectOrder(page, attempt.id, {
      stockBefore,
      cents: CARD_CENTS,
      source: 'webhook',
      release,
    })
    expect(csp, 'nenhuma violação da CSP com o Mercado Pago real').toEqual([])
  })

  test('cartão recusado: o motivo do banco na tela, sem pedido; axe do Pagamento com o Brick real', async ({
    page,
  }) => {
    test.setTimeout(240_000)
    const csp = await watchCsp(page)
    const cartID = await cartToPayment(page, 'Maria da Silva')
    const stockBefore = await smallStock()
    if (!onPhone()) {
      // O formulário real dentro da loja, com o remendo de acessibilidade (`watchBrickA11y`).
      await chooseCard(page)
      await page.setViewportSize({ width: 1440, height: 900 })
      await expectNoAxeViolations(page)
      await page.setViewportSize({ width: 320, height: 800 })
      await expectNoAxeViolations(page)
      await page.setViewportSize(test.info().project.use.viewport!)
    }
    await payByCard(page, 'OTHE')
    const message = page.locator('[data-slot="card-panel"] p[tabindex="-1"]')
    await expect(message).toHaveText(
      'O banco recusou o pagamento. Use outro cartão ou pague com Pix.',
      { timeout: 60_000 },
    )
    await expect(message).toBeFocused()
    await expect(page).toHaveURL(pagamento)
    const attempt = await attemptOf(cartID)
    expect(attempt.status).toBe('failed')
    expect(await ordersOf(attempt)).toEqual([])
    expect(await smallStock(), 'o estoque fica').toBe(stockBefore)
    expect(csp, 'nenhuma violação da CSP com o Mercado Pago real').toEqual([])
  })

  test('Pix aprovado: QR do Mercado Pago → pago no sandbox → aviso → pedido → Confirmação e "Meus pedidos"', async ({
    page,
  }) => {
    // Até 2 compras (P-2036): cada uma leva de 15 a 90 s, mais o pedido e "Meus pedidos".
    test.setTimeout(360_000)
    const csp = await watchCsp(page)
    const release = await holdStatus(page)
    let attempt: Transaction
    let orderId: string
    let stockBefore: number
    for (let round = 1; ; round++) {
      // O primeiro nome "APRO" faz o sandbox aprovar o Pix sozinho.
      const cartID = await cartToPayment(page, 'APRO Teste')
      stockBefore = await smallStock()
      await generatePix(page)
      attempt = await attemptOf(cartID)
      expect(attempt.mercadopago?.paymentMethodId).toBe('pix')
      orderId = attempt.mercadopago!.paymentId!
      if (await approvedWithin(orderId)) break
      expect(round, `o Mercado Pago não aprovou o Pix ${orderId} em 60 s, 2 compras seguidas`).toBe(
        1,
      )
      await startOverAfterStuckPix(page, orderId)
    }
    // Aprovado no Mercado Pago e sem o aviso: a tela segue esperando no Pagamento, sem pedido.
    await expect(page).toHaveURL(pagamento)
    expect(await ordersOf(attempt)).toEqual([])
    await notify(orderId)
    await expectOrder(page, attempt.id, {
      stockBefore,
      cents: PIX_CENTS,
      source: 'webhook',
      release,
    })
    expect(csp, 'nenhuma violação da CSP com o Mercado Pago real').toEqual([])
  })

  test('aviso perdido: cartão aprovado e nenhum aviso → a conferência periódica lê a order no Mercado Pago e cria o pedido', async ({
    page,
  }) => {
    test.skip(notFirstProject(), 'a conferência não depende da tela: uma vez basta')
    test.setTimeout(240_000)
    const release = await holdStatus(page)
    const cartID = await cartToPayment(page, 'Maria da Silva')
    const stockBefore = await smallStock()
    await payByCard(page, 'APRO')
    await expect(page).toHaveURL(/\/checkout\/confirmacao\//, { timeout: 60_000 })
    const attempt = await attemptOf(cartID)
    await waitApproved(attempt.mercadopago!.paymentId!)
    expect(await ordersOf(attempt)).toEqual([])

    // A rodada da conferência (o que a fila roda sozinha na loja no ar), com o relógio adiantado
    // além da idade mínima e só nesta tentativa: a mesma função da tarefa, com o Mercado Pago real.
    const payload = await getPayload({ config })
    const result = await runPaymentCheck(await createLocalReq({}, payload), mercadoPagoGateway(), {
      now: Date.now() + CHECK_AGE_MS,
      scope: { id: { equals: attempt.id } },
    })
    // `checked` conta também as já pagas que a rodada confere de novo: só a falha importa aqui.
    expect(result.failed, 'nenhuma falha na conferência').toBe(0)
    await expectOrder(page, attempt.id, {
      stockBefore,
      cents: CARD_CENTS,
      source: 'conferencia',
      release,
    })
  })

  test('duas abas: o Pix aberto numa aba, reaberto na outra e trocado pelo cartão → o Pix é cancelado no Mercado Pago, a 1ª aba avisa e sai 1 pedido só', async ({
    page,
  }) => {
    test.skip(notFirstProject(), 'a regra é do servidor: uma vez basta')
    test.setTimeout(300_000)
    // 1ª aba: o Pix gerado e à espera. O nome não é "APRO": o sandbox não o aprova sozinho. As
    // consultas do estado desta aba passam: é por elas que ela fica sabendo do cancelamento.
    const csp = await watchCsp(page)
    const cartID = await cartToPayment(page, 'Maria da Silva')
    const stockBefore = await smallStock()
    await generatePix(page)
    const code = await pixCode(page).inputValue()
    const pix = await attemptOf(cartID)
    expect(pix.mercadopago?.paymentMethodId).toBe('pix')

    // 2ª aba, a mesma conta e o mesmo carrinho: a Entrega é da aba (nada vem da 1ª), com os mesmos
    // dados. O Pagamento reabre o Pix da 1ª (`/checkout/pix-aberto`): o mesmo código, sem gerar
    // outro. A cliente troca para o cartão e paga.
    const other = await page.context().newPage()
    const otherCsp = await watchCsp(other)
    const release = await holdStatus(other)
    await fakeTurnstile(other)
    const viewport = test.info().project.use.viewport
    if (viewport) await other.setViewportSize(viewport)
    await other.goto(`${base}/checkout/entrega`)
    await expect(other.getByRole('button', { name: 'Continuar para o pagamento' })).toBeVisible()
    await deliveryToPayment(other, 'Maria da Silva')
    await expect(methods(other).getByRole('radio', { name: 'Pix' })).toBeChecked()
    await expect(pixCode(other)).toHaveValue(code)
    await payByCard(other, 'APRO')
    await expect(other).toHaveURL(/\/checkout\/confirmacao\//, { timeout: 60_000 })

    // Nunca dois Pix pagáveis nem Pix pagável ao lado do cartão: o da 1ª aba sai no Mercado Pago.
    expect((await attemptByID(pix.id)).status).toBe('cancelled')
    expect((await mercadoPagoGateway().getPayment(pix.mercadopago!.paymentId!)).status).toBe(
      'cancelled',
    )
    // A 1ª aba, que confere o Pix a cada 5 s (só à vista: a espera para com a aba escondida), tira
    // o código e manda gerar outro (`PixPanel`; o texto também vai ao aviso só para o leitor).
    await page.bringToFront()
    await expect(page.locator('[data-slot="pix-panel"] p[tabindex="-1"]')).toHaveText(
      'Este código Pix foi cancelado. Gere um novo para pagar.',
      { timeout: 30_000 },
    )
    await expect(pixCode(page)).toHaveCount(0)

    const card = await attemptOf(cartID)
    expect(card.id).not.toBe(pix.id)
    await notifyWhenApproved(card.mercadopago!.paymentId!)
    // A 2ª aba de novo à vista: escondida, a espera dela para (e a consulta segurada é abortada).
    await other.bringToFront()
    await expectOrder(other, card.id, {
      stockBefore,
      cents: CARD_CENTS,
      source: 'webhook',
      release,
    })
    expect(csp, 'nenhuma violação da CSP na 1ª aba').toEqual([])
    expect(otherCsp, 'nenhuma violação da CSP na 2ª aba').toEqual([])
  })
})
