import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

import { BUYER_CPF } from '../helpers/checkoutData'
import {
  base,
  cartToDelivery,
  deleteCheckoutCatalog,
  entrega,
  expectDeliveryReady,
  expectHydrated,
  guideInCartPage,
  openDelivery,
  seedCheckoutCatalog,
} from '../helpers/checkoutE2e'

/**
 * Etapa 11, tarefa 13D2A: a tela da Entrega de ponta a ponta num navegador de
 * verdade (spec docs/superpowers/specs/2026-11-16-checkout-design.md, "Telas" 13 e
 * 14; a regra de cada comportamento no comentário do `DeliveryForm`). O Melhor
 * Envio e o ViaCEP são o servidor falso da porta 3999 (tests/helpers/fakeShipping.ts):
 * - 20040-020 (Rio de Janeiro/RJ): PAC R$ 24,90 e SEDEX R$ 39,90;
 * - 01310-100 (São Paulo/SP): só o SEDEX.
 * O ViaCEP falso devolve só a cidade e a UF: rua e bairro são digitados à mão.
 *
 * O Pagamento (`/checkout/pagamento`) é da tarefa 14: depois de "Continuar" só a
 * URL e o `sessionStorage` são conferidos. Cada teste põe o 13 na Pequena no
 * carrinho de convidado de um contexto novo. Dados fictícios.
 */
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const pagamento = `${base}/checkout/pagamento`

const RIO = { cep: '20040020', masked: '20040-020' }
const SAO_PAULO = { cep: '01310100', masked: '01310-100' }
const PAC = 'Correios PAC, 5 a 7 dias úteis, R$ 24,90'
const SEDEX = 'Correios SEDEX, 2 a 3 dias úteis, R$ 39,90'

/** O que o cliente digita na Entrega (o Rio: cidade e UF vêm do CEP). */
const BUYER = {
  email: 'maria@exemplo.com',
  name: 'Maria da Silva',
  phone: '11987654321',
  phoneMasked: '(11) 98765-4321',
  street: 'Avenida Rio Branco',
  number: '156',
  complement: 'Sala 3',
  district: 'Centro',
  recipient: 'Ana Souza',
  reference: 'Perto do metrô',
}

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

// --- carrinho -------------------------------------------------------------------

const cartSummary = (page: Page) => page.getByRole('complementary', { name: 'Resumo do pedido' })

/** No `/carrinho`: o Rio calculado e o PAC escolhido (vão ao `localStorage['frete']`). */
async function rioWithPacInCart(page: Page) {
  await guideInCartPage(page)
  const calculate = cartSummary(page).getByRole('button', { name: 'Calcular' })
  await expectHydrated(calculate)
  await cartSummary(page).getByRole('textbox', { name: 'Calcular entrega' }).fill(RIO.cep)
  await calculate.click()
  const options = cartSummary(page).getByRole('radiogroup', { name: 'Opções de entrega' })
  await options
    .locator('[data-slot="shipping-option"]')
    .filter({ has: page.getByRole('radio', { name: PAC }) })
    .click()
  await expect(options.getByRole('radio', { name: PAC })).toBeChecked()
}

// --- Entrega --------------------------------------------------------------------

const form = (page: Page) => page.locator('main form')
const field = (page: Page, name: string) =>
  form(page).getByRole('textbox', { name, exact: true, includeHidden: true })
const ufField = (page: Page) =>
  form(page).getByRole('combobox', { name: 'UF', exact: true, includeHidden: true })
const cepField = (page: Page) => field(page, 'Comece pelo CEP')
const cepPlace = (page: Page) => page.locator('[data-slot="cep-place"]')
const changeCep = (page: Page) => cepPlace(page).getByRole('button', { name: 'Trocar CEP' })
const deliveryOptions = (page: Page) =>
  form(page).getByRole('radiogroup', { name: 'Opções de entrega' })
const deliveryOption = (page: Page, name: string) =>
  deliveryOptions(page).getByRole('radio', { name })
const continueButton = (page: Page) =>
  page.getByRole('button', { name: 'Continuar para o pagamento' })
const errorSummary = (page: Page) =>
  page.getByRole('region', { name: 'Corrija os campos marcados:' })
/** A linha "Entrega" do resumo do pedido (a partir de `lg`, à vista). */
const summaryShipping = (page: Page) =>
  cartSummary(page)
    .locator('p')
    .filter({ hasText: /^Entrega/ })

/** O Rio na tela: a linha do lugar com o CEP, PAC e SEDEX do servidor falso. */
async function expectRioAddress(page: Page) {
  await expect(cepPlace(page)).toBeVisible()
  await expect(cepPlace(page).locator('p')).toHaveText(`Rio de Janeiro — RJ · CEP ${RIO.masked}`)
  await expect(cepField(page)).toBeHidden()
  await expect(cepField(page)).toHaveValue(RIO.masked)
  await expect(field(page, 'Cidade')).toHaveValue('Rio de Janeiro')
  await expect(ufField(page)).toHaveValue('RJ')
  await expect(deliveryOptions(page).getByRole('radio')).toHaveCount(2)
  await expect(deliveryOption(page, PAC)).toBeAttached()
  await expect(deliveryOption(page, SEDEX)).toBeAttached()
}

/** Digita como a pessoa (a máscara do `BrField` recebe tecla a tecla). */
async function typeInto(page: Page, name: string, value: string) {
  await field(page, name).click()
  await field(page, name).pressSequentially(value)
}

/** Com o Rio na tela: preenche tudo, marca a opção (o PAC já vem do carrinho) e clica "Continuar". */
async function submitValidDelivery(page: Page, option = PAC) {
  await field(page, 'E-mail').fill(BUYER.email)
  await field(page, 'Nome completo').fill(BUYER.name)
  await typeInto(page, 'Celular / WhatsApp', BUYER.phone)
  await typeInto(page, 'CPF', BUYER_CPF)
  await field(page, 'Rua / Avenida').fill(BUYER.street)
  await field(page, 'Número').fill(BUYER.number)
  await field(page, 'Complemento (opcional)').fill(BUYER.complement)
  await field(page, 'Bairro').fill(BUYER.district)
  await field(page, 'Quem vai receber (opcional)').fill(BUYER.recipient)
  await field(page, 'Ponto de referência (opcional)').fill(BUYER.reference)
  await deliveryOptions(page)
    .locator('[data-slot="shipping-option"]')
    .filter({ has: page.getByRole('radio', { name: option }) })
    .click()
  await expect(deliveryOption(page, option)).toBeChecked()
  await continueButton(page).click()
  await expect(page).toHaveURL(pagamento)
}

/** Com o Rio na tela: a rua, o número e o complemento digitados, e "Trocar CEP" → São Paulo. */
async function switchRioToSaoPaulo(page: Page) {
  await field(page, 'Rua / Avenida').fill(BUYER.street)
  await field(page, 'Número').fill(BUYER.number)
  await field(page, 'Complemento (opcional)').fill(BUYER.complement)
  await field(page, 'Bairro').fill(BUYER.district)
  await changeCep(page).click()
  await expect(cepField(page)).toBeFocused()
  // O CEP velho está selecionado: a digitação o troca.
  await page.keyboard.type(SAO_PAULO.cep)
  await expect(deliveryOptions(page).getByRole('radio')).toHaveCount(1)
  await expect(deliveryOption(page, SEDEX)).toBeAttached()
}

/** Página inteira, WCAG 2.2 AA (como em checkout.e2e.spec.ts). */
async function expectNoAxeViolations(page: Page) {
  const found = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(
    found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
  ).toEqual([])
}

/** Tudo o que está no `sessionStorage` e no `localStorage`, em texto. */
const allStorage = (page: Page) =>
  page.evaluate(() =>
    [sessionStorage, localStorage]
      .flatMap((storage) => Object.entries(storage).map(([key, value]) => `${key}=${value}`))
      .join('\n'),
  )

/**
 * O CLS da página desde o início do documento (`addInitScript`), sem o deslocamento
 * logo depois de uma entrada do usuário (`hadRecentInput`), como em
 * tests/helpers/slowPhone.ts. `read()` deixa a tela pintar (2 quadros) e soma também
 * as entradas que o observador ainda não entregou (`takeRecords`).
 */
async function measureCls(page: Page) {
  await page.addInitScript(() => {
    type Shift = PerformanceEntry & {
      value: number
      hadRecentInput: boolean
      sources?: { node?: Node | null }[]
    }
    const describe = (node: Node | null | undefined) =>
      node instanceof Element
        ? `${node.tagName.toLowerCase()}[${node.getAttribute('data-slot') ?? ''}].${String(node.className).slice(0, 50)}`
        : String(node?.nodeName)
    const state = { cls: 0, shifts: [] as string[] }
    const add = (entries: PerformanceEntryList) => {
      for (const entry of entries as Shift[]) {
        if (entry.hadRecentInput) continue
        state.cls += entry.value
        state.shifts.push(
          `${entry.value.toFixed(4)} ${(entry.sources ?? []).map((s) => describe(s.node)).join(' | ')}`,
        )
      }
    }
    const observer = new PerformanceObserver((list) => add(list.getEntries()))
    observer.observe({ type: 'layout-shift', buffered: true })
    Object.assign(window, {
      __readCls: () => {
        add(observer.takeRecords())
        return state
      },
    })
  })
  return {
    read: () =>
      page.evaluate(async () => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        return (
          window as unknown as { __readCls: () => { cls: number; shifts: string[] } }
        ).__readCls()
      }),
  }
}

test.describe('Entrega do checkout', () => {
  test('o CEP e o frete do carrinho chegam à Entrega cotados', async ({ page }) => {
    await rioWithPacInCart(page)
    const quote = page.waitForResponse(
      (response) =>
        response.url() === `${base}/carrinho/frete` &&
        response.request().method() === 'POST' &&
        page.url() === entrega,
    )
    await cartToDelivery(page)
    const response = await quote
    expect(response.status()).toBe(200)
    expect(response.request().postDataJSON()).toMatchObject({ cep: RIO.cep })

    await expectRioAddress(page)
    await expect(deliveryOption(page, PAC)).toBeChecked()
    await expect(deliveryOption(page, SEDEX)).not.toBeChecked()
    await expect(summaryShipping(page)).toHaveText('EntregaCorreios PAC R$ 24,90')
  })

  test('enviar vazio: resumo de erros com foco e um link para cada campo', async ({ page }) => {
    await openDelivery(page)
    await expect(cepField(page)).toBeVisible()
    await expect(cepField(page)).toHaveValue('')
    await continueButton(page).click()

    await expect(errorSummary(page)).toBeFocused()
    // Na ordem da tela; o endereço segue escondido (sem CEP), fora do resumo.
    const fields = ['E-mail', 'Nome completo', 'Celular / WhatsApp', 'CPF', 'Comece pelo CEP']
    const links = errorSummary(page).getByRole('link')
    await expect(links).toHaveCount(fields.length)
    for (const [index, name] of fields.entries()) {
      await links.nth(index).click()
      await expect(field(page, name)).toBeFocused()
    }
  })

  test('envio válido vai ao Pagamento e grava tudo menos o CPF', async ({ page }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await submitValidDelivery(page)

    const stored = await page.evaluate(() => sessionStorage.getItem('checkout'))
    expect(JSON.parse(stored ?? 'null')).toEqual({
      version: 1,
      email: BUYER.email,
      contact: { name: BUYER.name, phone: BUYER.phone },
      delivery: {
        postalCode: RIO.cep,
        street: BUYER.street,
        number: BUYER.number,
        complement: BUYER.complement,
        district: BUYER.district,
        city: 'Rio de Janeiro',
        state: 'RJ',
        recipient: BUYER.recipient,
        reference: BUYER.reference,
      },
      shipping: { service: 'pac', seenCents: 2490 },
    })
    const storage = await allStorage(page)
    expect(storage).not.toContain(BUYER_CPF)
    expect(storage).not.toContain('123.456.789-09')
  })

  test('F5 depois do envio: tudo volta preenchido, menos o CPF', async ({ page }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    // O SEDEX, não o PAC do carrinho: o que volta marcado é o frete salvo na Entrega.
    await submitValidDelivery(page, SEDEX)

    await page.goto(entrega)
    await expectDeliveryReady(page)
    await expectRioAddress(page)
    await expect(field(page, 'E-mail')).toHaveValue(BUYER.email)
    await expect(field(page, 'Nome completo')).toHaveValue(BUYER.name)
    await expect(field(page, 'Celular / WhatsApp')).toHaveValue(BUYER.phoneMasked)
    await expect(field(page, 'CPF')).toHaveValue('')
    await expect(field(page, 'Rua / Avenida')).toHaveValue(BUYER.street)
    await expect(field(page, 'Número')).toHaveValue(BUYER.number)
    await expect(field(page, 'Complemento (opcional)')).toHaveValue(BUYER.complement)
    await expect(field(page, 'Bairro')).toHaveValue(BUYER.district)
    await expect(field(page, 'Quem vai receber (opcional)')).toHaveValue(BUYER.recipient)
    await expect(field(page, 'Ponto de referência (opcional)')).toHaveValue(BUYER.reference)
    await expect(deliveryOption(page, SEDEX)).toBeChecked()
    await expect(summaryShipping(page)).toHaveText('EntregaCorreios SEDEX R$ 39,90')
  })

  test('carrinho vazio: a Entrega leva ao /carrinho', async ({ page }) => {
    await page.goto(entrega)
    await expect(page).toHaveURL(`${base}/carrinho`)
  })

  test('o foco nunca cai no body: CEP digitado e "Trocar CEP"', async ({ page }) => {
    await openDelivery(page)
    // (a) O CEP válido: o CEP grande sai da tela e o foco vai ao 1º campo vazio (a Rua).
    await typeInto(page, 'Comece pelo CEP', RIO.cep)
    await expect(cepPlace(page)).toBeVisible()
    await expect(cepField(page)).toBeHidden()
    await expect(field(page, 'Rua / Avenida')).toBeFocused()

    // (b) "Trocar CEP": o botão sai da tela e o foco vai ao CEP, com o texto selecionado.
    await changeCep(page).click()
    await expect(cepField(page)).toBeVisible()
    await expect(cepField(page)).toBeFocused()
    expect(
      await cepField(page).evaluate((input: HTMLInputElement) => [
        input.selectionStart,
        input.selectionEnd,
        input.value.length,
      ]),
    ).toEqual([0, RIO.masked.length, RIO.masked.length])
  })

  test('outro CEP troca rua, bairro, cidade, UF e o frete; número e complemento ficam', async ({
    page,
  }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await switchRioToSaoPaulo(page)

    await expect(cepPlace(page).locator('p')).toHaveText(`São Paulo — SP · CEP ${SAO_PAULO.masked}`)
    await expect(field(page, 'Rua / Avenida')).toHaveValue('')
    await expect(field(page, 'Bairro')).toHaveValue('')
    await expect(field(page, 'Cidade')).toHaveValue('São Paulo')
    await expect(ufField(page)).toHaveValue('SP')
    await expect(deliveryOption(page, PAC)).toHaveCount(0)
    await expect(field(page, 'Número')).toHaveValue(BUYER.number)
    await expect(field(page, 'Complemento (opcional)')).toHaveValue(BUYER.complement)
  })

  test('CLS ≤ 0,1 ao abrir a Entrega e no F5', async ({ page }) => {
    await rioWithPacInCart(page)
    const cls = await measureCls(page)

    // Abrir: do esqueleto (HTML do servidor) até a tela pronta, com o frete do carrinho.
    await page.goto(entrega)
    await expectDeliveryReady(page)
    await expectRioAddress(page)
    await expect(deliveryOption(page, PAC)).toBeChecked()
    await expect(summaryShipping(page)).toHaveText('EntregaCorreios PAC R$ 24,90')
    const opened = await cls.read()
    test.info().annotations.push({ type: 'CLS ao abrir', description: JSON.stringify(opened) })
    expect(opened.cls, opened.shifts.join('\n')).toBeLessThanOrEqual(0.1)

    // F5 depois do envio: tudo volta do `sessionStorage`.
    await submitValidDelivery(page)
    await page.goto(entrega)
    await expectDeliveryReady(page)
    await expectRioAddress(page)
    await expect(field(page, 'Rua / Avenida')).toHaveValue(BUYER.street)
    await expect(deliveryOption(page, PAC)).toBeChecked()
    await expect(summaryShipping(page)).toHaveText('EntregaCorreios PAC R$ 24,90')
    const reloaded = await cls.read()
    test.info().annotations.push({ type: 'CLS no F5', description: JSON.stringify(reloaded) })
    expect(reloaded.cls, reloaded.shifts.join('\n')).toBeLessThanOrEqual(0.1)
  })

  test('em 1440 px a altura do resumo não muda quando o frete chega', async ({ page }) => {
    await rioWithPacInCart(page)
    // A cotação da Entrega fica presa até o resumo ser medido sem frete.
    let release = () => {}
    const released = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(`${base}/carrinho/frete`, async (route) => {
      await released
      await route.continue()
    })
    await page.goto(entrega)
    await expectDeliveryReady(page)
    await expect(page.locator('[data-slot="shipping-skeleton"]')).toBeVisible()
    await expect(summaryShipping(page)).toHaveText('EntregaA escolher')
    const before = (await cartSummary(page).boundingBox())!.height

    release()
    await expect(deliveryOption(page, PAC)).toBeChecked()
    await expect(summaryShipping(page)).toHaveText('EntregaCorreios PAC R$ 24,90')
    const after = (await cartSummary(page).boundingBox())!.height
    expect(after).toBe(before)
  })

  for (const [width, height] of [
    [1440, 900],
    [320, 800],
  ]) {
    test(`axe sem violações com o resumo de erros em ${width} px`, async ({ page }) => {
      await openDelivery(page)
      await page.setViewportSize({ width, height })
      await continueButton(page).click()
      await expect(errorSummary(page)).toBeFocused()
      await expectNoAxeViolations(page)
    })

    test(`axe sem violações com o endereço e as opções em ${width} px`, async ({ page }) => {
      await rioWithPacInCart(page)
      await cartToDelivery(page)
      await page.setViewportSize({ width, height })
      await expectRioAddress(page)
      await switchRioToSaoPaulo(page)
      await expect(field(page, 'Rua / Avenida')).toBeVisible()
      await expectNoAxeViolations(page)
    })
  }
})
