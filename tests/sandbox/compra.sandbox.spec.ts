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
import { refreshPage } from '../helpers/devCache'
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
 *
 * Roda em 2 telas (os projetos do config): computador e celular. O caminho até o `/carrinho`
 * (`guideInCartPage`) é o do computador; dali em diante, a tela do projeto. Só no computador: o axe
 * do Pagamento com o Brick real (1440 e 320 px) e o aviso perdido (a conferência periódica).
 */
const pagamento = `${base}/checkout/pagamento`
const startedAt = new Date()

/** O SKU do 13 na Pequena, o produto que a cliente compra (tests/helpers/catalogFixtures.ts). */
const SMALL_SKU = 'E2E-CAT-13-P'
/** Mais velha que isto, a tentativa aberta com o id do MP entra na conferência (`runPaymentCheck`). */
const CHECK_AGE_MS = 11 * 60_000

const onPhone = () => test.info().project.name === 'celular'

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

/** As violações da CSP que o navegador acusa no console (o Brick real precisa passar por ela). */
function watchCsp(page: Page): string[] {
  const violations: string[] = []
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text())
  })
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
  // O `guideInCartPage` abre em 1440 px: dali em diante, a tela do projeto.
  const viewport = test.info().project.use.viewport
  if (viewport) await page.setViewportSize(viewport)
  const cartID = Number(await page.evaluate(() => localStorage.getItem('cart')))
  expect(cartID, 'o carrinho da conta no navegador').toBeGreaterThan(0)
  await cartToDelivery(page)
  await deliveryToPayment(page, name)
  return cartID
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
  // O rádio fica sob o desenho do cartão da opção: o clique vai ao cartão.
  await form(page)
    .locator('[data-slot="shipping-option"]')
    .filter({ has: page.getByRole('radio', { name: PAC }) })
    .click()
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

/** O estoque do 13 na Pequena agora. */
async function smallStock(): Promise<number> {
  const payload = await getPayload({ config })
  const { docs } = await payload.find({
    collection: 'variants',
    where: { sku: { equals: SMALL_SKU } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  expect(docs, `a variação ${SMALL_SKU}`).toHaveLength(1)
  return docs[0]!.inventory ?? 0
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
 * O pagamento virou 1 pedido só, com o valor da tentativa, o estoque baixou 1 unidade (de
 * `stockBefore`) e a Confirmação mostra o pedido pelo código; "Ver meu pedido" leva a ele, em
 * "Meus pedidos".
 */
async function expectOrder(page: Page, attemptID: number, stockBefore: number) {
  const payload = await getPayload({ config })
  const attempt = await payload.findByID({
    collection: 'transactions',
    id: attemptID,
    depth: 0,
    overrideAccess: true,
  })
  expect(attempt.status).toBe('succeeded')
  expect(attempt.mercadopago?.paidAmount, 'o valor pago é o da tentativa').toBe(attempt.amount)
  const order = (await payload.findByID({
    collection: 'orders',
    id: attempt.order as number,
    depth: 0,
    overrideAccess: true,
  })) as Order
  expect(order.amount).toBe(attempt.amount)
  expect(order.code, 'o código curto do pedido').toBeTruthy()
  expect(
    (await ordersOf(attempt)).map(({ id }) => id),
    '1 pedido só',
  ).toEqual([order.id])
  expect(await smallStock(), 'o estoque baixa 1 unidade').toBe(stockBefore - 1)

  // A Confirmação consulta o estado a cada 5 s.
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
    expect(await refreshPage(request, '/checkout/pagamento')).toBe(200)
  })

  test.afterAll(async ({ request }) => {
    test.setTimeout(120_000)
    // O aviso deixa tarefas na fila (a fila não roda sozinha no banco de teste).
    await clearPaymentJobs(await getPayload({ config }))
    await deleteCheckoutCatalog(request, startedAt)
  })

  test('cartão aprovado: Brick real → order no Mercado Pago → aviso (repetido) → 1 pedido → Confirmação e "Meus pedidos"', async ({
    page,
  }) => {
    test.setTimeout(240_000)
    const csp = watchCsp(page)
    const cartID = await cartToPayment(page, 'Maria da Silva')
    const stockBefore = await smallStock()
    await payByCard(page, 'APRO')
    // A Confirmação da tentativa espera o aviso: sem ele, nada de pedido.
    await expect(page).toHaveURL(/\/checkout\/confirmacao\//, { timeout: 60_000 })
    await expect(heading(page)).toHaveText('Confirmando seu pagamento…')
    const attempt = await attemptOf(cartID)
    expect(attempt.mercadopago?.paymentMethodId).toBe('master')
    expect(attempt.mercadopago?.installments).toBe(1)
    expect(await ordersOf(attempt)).toEqual([])

    const orderId = attempt.mercadopago!.paymentId!
    await notifyWhenApproved(orderId)
    // O Mercado Pago reenvia avisos: o 2º não cria outro pedido nem baixa o estoque de novo.
    await notify(orderId)
    await expectOrder(page, attempt.id, stockBefore)
    expect(csp, 'nenhuma violação da CSP com o Mercado Pago real').toEqual([])
  })

  test('cartão recusado: o motivo do banco na tela, sem pedido; axe do Pagamento com o Brick real', async ({
    page,
  }) => {
    test.setTimeout(240_000)
    const csp = watchCsp(page)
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
    test.setTimeout(240_000)
    const csp = watchCsp(page)
    // O primeiro nome "APRO" faz o sandbox aprovar o Pix sozinho.
    const cartID = await cartToPayment(page, 'APRO Teste')
    const stockBefore = await smallStock()
    await generatePix(page)
    const attempt = await attemptOf(cartID)
    expect(attempt.mercadopago?.paymentMethodId).toBe('pix')
    // Antes do aviso, a tela segue esperando no Pagamento.
    await expect(page).toHaveURL(pagamento)

    await notifyWhenApproved(attempt.mercadopago!.paymentId!)
    await expectOrder(page, attempt.id, stockBefore)
    expect(csp, 'nenhuma violação da CSP com o Mercado Pago real').toEqual([])
  })

  test('aviso perdido: cartão aprovado e nenhum aviso → a conferência periódica lê a order no Mercado Pago e cria o pedido', async ({
    page,
  }) => {
    test.skip(onPhone(), 'a conferência não depende da tela: uma vez basta')
    test.setTimeout(240_000)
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
    expect(result).toEqual({ checked: 1, failed: 0 })
    await expectOrder(page, attempt.id, stockBefore)
  })

  test('duas abas: o Pix aberto numa aba e o cartão pago na outra → o Pix é cancelado no Mercado Pago, a 1ª aba tira o QR e sai 1 pedido só', async ({
    page,
  }) => {
    test.skip(onPhone(), 'a regra é do servidor: uma vez basta')
    test.setTimeout(300_000)
    // 1ª aba: o Pix gerado e à espera. O nome não é "APRO": o sandbox não o aprova sozinho.
    const cartID = await cartToPayment(page, 'Maria da Silva')
    const stockBefore = await smallStock()
    await generatePix(page)
    const pix = await attemptOf(cartID)
    expect(pix.mercadopago?.paymentMethodId).toBe('pix')

    // 2ª aba, a mesma conta e o mesmo carrinho: a Entrega é da aba (nada vem da 1ª) e o cartão.
    const other = await page.context().newPage()
    await fakeTurnstile(other)
    const viewport = test.info().project.use.viewport
    if (viewport) await other.setViewportSize(viewport)
    await other.goto(`${base}/checkout/entrega`)
    await expect(other.getByRole('button', { name: 'Continuar para o pagamento' })).toBeVisible()
    await deliveryToPayment(other, 'Maria da Silva')
    await payByCard(other, 'APRO')
    await expect(other).toHaveURL(/\/checkout\/confirmacao\//, { timeout: 60_000 })

    // Nunca dois Pix pagáveis nem Pix pagável ao lado do cartão: o da 1ª aba sai no Mercado Pago.
    expect((await attemptByID(pix.id)).status).toBe('cancelled')
    expect((await mercadoPagoGateway().getPayment(pix.mercadopago!.paymentId!)).status).toBe(
      'cancelled',
    )
    // A 1ª aba, que confere o Pix, tira o código da tela.
    await expect(pixCode(page)).toHaveCount(0, { timeout: 30_000 })

    const card = await attemptOf(cartID)
    expect(card.id).not.toBe(pix.id)
    await notifyWhenApproved(card.mercadopago!.paymentId!)
    await expectOrder(other, card.id, stockBefore)
  })
})
