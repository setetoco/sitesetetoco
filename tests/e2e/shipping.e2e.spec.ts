import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import {
  deleteCatalogFixtures,
  FIXTURE_PRODUCTS,
  seedCatalogFixtures,
} from '../helpers/catalogFixtures'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { refreshDevCache, refreshPage, refreshProductPage } from '../helpers/devCache'
import { smallTouchTargets } from '../helpers/touch'
import { STORE_URL } from '../helpers/storeUrl'
import { expectHydrated } from '../helpers/hydration'

/**
 * Módulo "Calcular entrega" do `/carrinho` num navegador de verdade (spec
 * docs/historico/superpowers/specs/2026-11-13-frete-design.md, "Como funciona" 5, "Textos" e
 * "Provas"). O Melhor Envio e o ViaCEP são o servidor falso da porta 3999
 * (tests/helpers/fakeShipping.ts, subido pelo `webServer`): sem rede, respostas fixas.
 * - 20040-020 (Rio de Janeiro/RJ): PAC R$ 24,90 em 4–6 dias e SEDEX R$ 39,90 em 1–2;
 *   com 1 dia para postar (global "Frete" do seed), "5 a 7" e "2 a 3 dias úteis";
 * - 01310-100 (São Paulo/SP): o PAC recusa o trecho, só o SEDEX;
 * - 99999-999: o ViaCEP não conhece.
 *
 * O carrinho tem o 13 na Pequena (R$ 32,90) do catálogo do e2e. Como em
 * cart.e2e.spec.ts: o dev apaga o carrinho de convidado num `page.goto`, então cada
 * teste adiciona e só anda pela navegação do site; o `beforeAll` grava o catálogo e
 * regrava o cache do dev; o `afterAll` apaga os carrinhos da rodada e o catálogo.
 */
const base = STORE_URL
const DESKTOP = { width: 1440, height: 900 }
const MOBILE = { width: 320, height: 800 }
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const CART_PATH = '/carrinho'

const GUIDE = FIXTURE_PRODUCTS.find(({ slug }) => slug === 'e2e-catalogo-13')!
const SMALL = 'e2e-pequena'

const RIO = { cep: '20040020', masked: '20040-020', place: 'Rio de Janeiro/RJ' }
const SAO_PAULO = { cep: '01310100', masked: '01310-100', place: 'São Paulo/SP' }
const PAC = 'Correios PAC, 5 a 7 dias úteis, R$ 24,90'
const SEDEX = 'Correios SEDEX, 2 a 3 dias úteis, R$ 39,90'

/** O espaçamento de texto que o cliente pode impor sem perder conteúdo (WCAG 1.4.12). */
const TEXT_SPACING = `
  * { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
  p { margin-bottom: 2em !important; }
`

const startedAt = new Date()

test.beforeAll(async ({ request }) => {
  // A 1ª chamada ao Payload neste processo sobe o schema: pode passar de 30 s.
  test.setTimeout(120_000)
  const payload = await getPayload({ config })
  if ((await seedCatalogFixtures(payload)) > 0) await refreshDevCache(request)
  expect(await refreshProductPage(request, GUIDE.slug)).toBe(200)
  expect(await refreshPage(request, CART_PATH)).toBe(200)
})

test.afterAll(async ({ request }) => {
  test.setTimeout(120_000)
  const payload = await getPayload({ config })
  await deleteDocsCreatedSince(startedAt)
  await deleteCatalogFixtures(payload)
  await refreshDevCache(request)
  expect(await refreshProductPage(request, GUIDE.slug)).toBe(404)
})

const headerCart = (page: Page) =>
  page.getByRole('banner').getByRole('button', { name: /^Carrinho, / })
const summary = (page: Page) => page.getByRole('complementary', { name: 'Resumo do pedido' })
const cepField = (page: Page) => summary(page).getByRole('textbox', { name: 'Calcular entrega' })
const calculateButton = (page: Page) => summary(page).getByRole('button', { name: 'Calcular' })
const options = (page: Page) => summary(page).getByRole('radiogroup', { name: 'Opções de entrega' })
const option = (page: Page, name: string) => options(page).getByRole('radio', { name })
/** Escolhe a opção como a pessoa: clica no cartão (o rádio nativo fica escondido). */
async function choose(page: Page, name: string) {
  await options(page)
    .locator('[data-slot="shipping-option"]')
    .filter({ has: page.getByRole('radio', { name }) })
    .click()
  await expect(option(page, name)).toBeChecked()
}
const changeCep = (page: Page) => summary(page).getByRole('button', { name: 'Alterar CEP' })
const announcer = (page: Page) => page.locator('[data-slot="shipping-announcer"]')
const totalAnnouncer = (page: Page) => page.locator('[data-slot="cart-total-announcer"]')
const mobileBar = (page: Page) => page.locator('[data-slot="cart-mobile-bar"]')
const summaryLine = (page: Page, label: string) =>
  summary(page)
    .locator('p')
    // "Entrega para …" é o chip do CEP, não a linha "Entrega" do resumo.
    .filter({ hasText: new RegExp(`^${label}(?! para)`) })

/** O 13 na Pequena no carrinho e a página `/carrinho` aberta (pelo mini-carrinho). */
async function guideInCartPage(page: Page) {
  await page.setViewportSize(DESKTOP)
  await page.goto(`${base}/produto/${GUIDE.slug}?variacao=${SMALL}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(GUIDE.title)
  const buy = page
    .getByRole('region', { name: 'Informações de compra' })
    .getByRole('button', { name: 'Adicionar ao carrinho' })
  await expectHydrated(buy)
  await buy.click()
  await expect(headerCart(page)).toHaveAccessibleName('Carrinho, 1 item')
  await goToCartPage(page)
}

/** Vai para `/carrinho` pelo mini-carrinho: o carrinho segue na memória. */
async function goToCartPage(page: Page) {
  await headerCart(page).click()
  await page
    .getByRole('dialog', { name: 'Seu carrinho' })
    .getByRole('link', { name: 'Ver carrinho completo' })
    .click()
  await expect(page).toHaveURL(`${base}${CART_PATH}`)
  await expect(summaryLine(page, 'Subtotal')).toHaveText('SubtotalR$ 32,90')
}

/** Digita o CEP no campo e clica em "Calcular". */
async function calculate(page: Page, cep: string) {
  await expectHydrated(calculateButton(page))
  await cepField(page).fill(cep)
  await calculateButton(page).click()
}

/** As opções do Rio na tela: chip, anúncio, os dois rádios por preço e nenhum marcado. */
async function expectRioOptions(page: Page) {
  await expect(announcer(page)).toHaveText(`2 opções de entrega para ${RIO.place}`)
  await expect(summary(page).locator('[data-slot="shipping-cep"]')).toContainText(RIO.masked)
  await expect(summary(page).locator('[data-slot="shipping-cep"]')).toContainText(RIO.place)
  await expect(options(page).getByRole('radio')).toHaveCount(2)
  const radios = options(page).locator('[data-slot="shipping-option"]')
  await expect(radios.nth(0)).toContainText('PAC')
  await expect(radios.nth(0)).toContainText('Econômico')
  await expect(radios.nth(1)).toContainText('SEDEX')
  await expect(radios.nth(1)).toContainText('Mais rápido')
  await expect(option(page, PAC)).not.toBeChecked()
  await expect(option(page, SEDEX)).not.toBeChecked()
  await expect(summary(page)).toContainText('Prazo já inclui 1 dia útil para postarmos.')
}

/** Linha "Entrega", Total e Pix do resumo. */
async function expectSummary(page: Page, entrega: string, total: string, pix: string) {
  await expect(summaryLine(page, 'Entrega')).toHaveText(`Entrega${entrega}`)
  await expect(summaryLine(page, 'Total')).toHaveText(`Total${total}`)
  await expect(summary(page).getByText(pix)).toBeVisible()
}

async function tabTo(page: Page, target: Locator, max = 120) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((el) => el === document.activeElement)) return
  }
  throw new Error(`Tab não chegou ao controle em ${max} toques`)
}

/** O elemento em foco é `target` e o anel aparece (`:focus-visible`, foco pelo teclado). */
async function expectKeyboardFocus(target: Locator) {
  await expect(target).toBeFocused()
  expect(await target.evaluate((el) => el.matches(':focus-visible'))).toBe(true)
}

/** A validação do blur é assíncrona: deixa a tela assentar (2 quadros) antes de olhar. */
const settled = (page: Page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  )

/** Página inteira, WCAG 2.2 AA (como em cart.e2e.spec.ts). */
async function expectNoAxeViolations(page: Page) {
  const found = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(
    found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
  ).toEqual([])
}

test.describe('frete no carrinho', () => {
  // G10c-carrinho: o CEP é conferido ao sair do campo; o erro que entra (ou sai) move o que
  // está abaixo dele 26 px (46 px em 320 px, onde a mensagem quebra em 2 linhas) entre
  // apertar e soltar, e o clique se perdia (medido no Chrome). "Calcular" fica na linha do campo.
  test('clicar em "Finalizar compra" logo depois de digitar um CEP incompleto, com o cursor ainda nele, vai ao checkout', async ({
    page,
  }) => {
    await guideInCartPage(page)
    await expectHydrated(calculateButton(page))
    await cepField(page).click()
    await cepField(page).pressSequentially('2004')
    await expect(cepField(page)).toBeFocused()
    // Apertar não tira o foco do campo (nada se move); soltar é o clique.
    await summary(page).getByRole('link', { name: 'Finalizar compra' }).hover()
    await page.mouse.down()
    await expect(cepField(page)).toBeFocused()
    await page.mouse.up()

    await expect(page).toHaveURL(`${base}/checkout/entrega`)
  })

  // Revisão: apertado com o ponteiro, o "Calcular" não recebe o foco. Com o foco fora do
  // módulo ao pedir, ele entra no módulo e a resposta o leva à 1ª opção (docs/04-frontend/telas/carrinho.md, Carrinho 13).
  test('"Calcular" clicado com o foco fora do módulo: a resposta leva o foco à 1ª opção', async ({
    page,
  }) => {
    await guideInCartPage(page)
    await expectHydrated(calculateButton(page))
    await cepField(page).fill(RIO.cep)
    const outside = page.getByRole('button', { name: 'Aumentar quantidade' })
    await outside.focus()
    await expect(outside).toBeFocused()
    await calculateButton(page).click()

    await expect(options(page).getByRole('radio')).toHaveCount(2)
    await expect(options(page).getByRole('radio').first()).toBeFocused()
  })

  for (const [width, height] of [
    [DESKTOP.width, DESKTOP.height],
    [MOBILE.width, MOBILE.height],
  ]) {
    test(`clicar em "Continuar comprando" logo depois de completar o CEP que estava com erro, com o cursor ainda nele, vai à loja (${width} px)`, async ({
      page,
    }) => {
      await guideInCartPage(page)
      await page.setViewportSize({ width, height })
      await expectHydrated(calculateButton(page))
      await cepField(page).click()
      await cepField(page).pressSequentially('2004')
      await page.keyboard.press('Tab')
      await expect(cepField(page)).toHaveAttribute('aria-invalid', 'true')
      // O erro sai quando o foco deixar o campo: o que está abaixo sobe.
      await cepField(page).click()
      await cepField(page).pressSequentially('0020')
      await expect(cepField(page)).toHaveValue(RIO.masked)
      // Apertar não tira o foco do campo (o erro segue na tela, nada se move); soltar é o clique.
      await summary(page).getByRole('link', { name: 'Continuar comprando' }).hover()
      await page.mouse.down()
      await expect(cepField(page)).toBeFocused()
      await expect(cepField(page)).toHaveAttribute('aria-invalid', 'true')
      await page.mouse.up()

      await expect(page).toHaveURL(`${base}/shop`)
    })
  }

  test('CEP → opções → escolher → total muda (página e barra do celular)', async ({ page }) => {
    await guideInCartPage(page)
    await expectSummary(page, 'Calcule pelo CEP', 'R$ 32,90', 'R$ 31,26 no Pix (5% de desconto)')

    await calculate(page, RIO.cep)
    await expectRioOptions(page)
    // Opções sem escolha: o total não muda e só o módulo fala. A negativa vem depois da linha
    // "Escolha uma opção" (sinal de que a tela já trocou): a mensagem da região do total é
    // calculada no mesmo render dessa linha (`ShippingTotalAnnouncer`, src/components/Cart/CartSummary.tsx).
    await expectSummary(page, 'Escolha uma opção', 'R$ 32,90', 'R$ 31,26 no Pix (5% de desconto)')
    await expect(totalAnnouncer(page)).toHaveText('')

    await choose(page, SEDEX)
    await expectSummary(
      page,
      'Correios SEDEX R$ 39,90',
      'R$ 72,80',
      'R$ 71,16 no Pix (5% de desconto nos produtos)',
    )
    await expect(totalAnnouncer(page)).toHaveText('Total: R$ 72,80')

    // Abaixo de lg, a barra do celular mostra o mesmo total e acompanha a troca.
    await page.setViewportSize(MOBILE)
    await expect(mobileBar(page)).toBeVisible()
    await expect(mobileBar(page)).toContainText('R$ 72,80')
    await choose(page, PAC)
    await expect(mobileBar(page)).toContainText('R$ 57,80')
    await expectSummary(
      page,
      'Correios PAC R$ 24,90',
      'R$ 57,80',
      'R$ 56,16 no Pix (5% de desconto nos produtos)',
    )
    await expect(totalAnnouncer(page)).toHaveText('Total: R$ 57,80')
  })

  test('só SEDEX para 01310-100', async ({ page }) => {
    await guideInCartPage(page)
    await calculate(page, SAO_PAULO.cep)
    await expect(announcer(page)).toHaveText(`1 opção de entrega para ${SAO_PAULO.place}`)
    await expect(options(page).getByRole('radio')).toHaveCount(1)
    await expect(option(page, SEDEX)).toBeVisible()
    // Uma opção só: nem "Econômico" nem "Mais rápido".
    await expect(options(page)).not.toContainText('Econômico')
    await expect(options(page)).not.toContainText('Mais rápido')
    await expectSummary(page, 'Escolha uma opção', 'R$ 32,90', 'R$ 31,26 no Pix (5% de desconto)')
  })

  test('Alterar CEP volta ao campo com o foco', async ({ page }) => {
    await guideInCartPage(page)
    await calculate(page, RIO.cep)
    await expectRioOptions(page)

    await changeCep(page).focus()
    await page.keyboard.press('Enter')
    // O campo volta com o CEP de antes, em foco e selecionado (digitar troca o CEP todo).
    await expect(cepField(page)).toBeFocused()
    await expect(cepField(page)).toHaveValue(RIO.masked)
    expect(
      await cepField(page).evaluate(
        (el: HTMLInputElement) => el.selectionStart === 0 && el.selectionEnd === el.value.length,
      ),
    ).toBe(true)
    await expect(options(page)).toHaveCount(0)
    await expectSummary(page, 'Calcule pelo CEP', 'R$ 32,90', 'R$ 31,26 no Pix (5% de desconto)')
  })

  test('CEP inexistente → erro no campo', async ({ page }) => {
    await guideInCartPage(page)
    // Menos de 8 números nem vai ao servidor: o erro fica no campo.
    await calculate(page, '1234')
    await expect(cepField(page)).toHaveAttribute('aria-invalid', 'true')
    await expect(cepField(page)).toHaveAccessibleDescription(
      /Informe um CEP válido \(8 números\)\./,
    )

    await calculate(page, '99999999')
    await expect(announcer(page)).toHaveText('CEP não encontrado. Confira os números.')
    await expect(cepField(page)).toHaveAttribute('aria-invalid', 'true')
    await expect(cepField(page)).toHaveAccessibleDescription(
      /CEP não encontrado\. Confira os números\./,
    )
    await expect(options(page)).toHaveCount(0)
    await expectSummary(page, 'Calcule pelo CEP', 'R$ 32,90', 'R$ 31,26 no Pix (5% de desconto)')

    // Sair do campo não apaga o erro do servidor: ele é daquele CEP (WCAG 3.3.1).
    await cepField(page).focus()
    await page.keyboard.press('Tab')
    await expect(calculateButton(page)).toBeFocused()
    await settled(page)
    await expect(cepField(page)).toHaveAttribute('aria-invalid', 'true')
    await expect(cepField(page)).toHaveAccessibleDescription(
      /CEP não encontrado\. Confira os números\./,
    )
    // À vista, no campo (a região viva, só para o leitor, repete o texto).
    await expect(
      summary(page)
        .getByText('CEP não encontrado. Confira os números.')
        .and(page.locator(':not([data-slot="shipping-announcer"])')),
    ).toBeVisible()
    // O estado de erro também passa no axe (campo inválido, ícone e texto do erro).
    await expectNoAxeViolations(page)
  })

  test('erro do CEP na tela e o "+" recota sozinho: o erro fica e o foco não sai do "+"', async ({
    page,
  }) => {
    await guideInCartPage(page)
    await calculate(page, '99999999')
    await expect(cepField(page)).toHaveAccessibleDescription(
      /CEP não encontrado\. Confira os números\./,
    )
    // O "Calcular" foi da própria pessoa: o foco vai ao campo com o erro.
    await expect(cepField(page)).toBeFocused()

    // O "+" muda os itens e a cotação se refaz sozinha, com o mesmo erro.
    const plus = page
      .getByRole('list', { name: 'Itens do carrinho' })
      .getByRole('button', { name: 'Aumentar quantidade' })
    const requoted = page.waitForResponse(
      (response) =>
        response.url() === `${base}/carrinho/frete` && response.request().method() === 'POST',
    )
    await plus.focus()
    await page.keyboard.press('Enter')
    const response = await requoted
    expect(response.status()).toBe(404)
    expect(response.request().postDataJSON()).toMatchObject({ itens: [{ quantidade: 2 }] })
    await settled(page)

    // O erro continua no campo e o foco não foi puxado para ele (WCAG 3.2).
    await expect(cepField(page)).toHaveAttribute('aria-invalid', 'true')
    await expect(cepField(page)).toHaveAccessibleDescription(
      /CEP não encontrado\. Confira os números\./,
    )
    await expect(plus).toBeFocused()
  })

  test('teclado: Tab chega ao campo, Enter calcula, setas trocam o rádio', async ({ page }) => {
    await guideInCartPage(page)
    await expectHydrated(calculateButton(page))
    await page.locator('body').focus()
    await tabTo(page, cepField(page))
    await expectKeyboardFocus(cepField(page))
    await page.keyboard.type(RIO.cep)
    await page.keyboard.press('Enter')

    // Com as opções, o foco vai à 1ª (a mais barata) sem marcá-la.
    await expectRioOptions(page)
    await expectKeyboardFocus(option(page, PAC))
    await expect(option(page, PAC)).not.toBeChecked()

    await page.keyboard.press('ArrowDown')
    await expectKeyboardFocus(option(page, SEDEX))
    await expect(option(page, SEDEX)).toBeChecked()
    await expect(summaryLine(page, 'Total')).toHaveText('TotalR$ 72,80')

    await page.keyboard.press('ArrowUp')
    await expectKeyboardFocus(option(page, PAC))
    await expect(option(page, PAC)).toBeChecked()
    await expect(summaryLine(page, 'Total')).toHaveText('TotalR$ 57,80')
  })

  test('quem segue para "Finalizar compra" enquanto calcula fica com o foco lá', async ({
    page,
  }) => {
    await guideInCartPage(page)
    // Segura a resposta da cotação até o cliente sair do módulo.
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route(`${base}/carrinho/frete`, async (route) => {
      await held
      await route.continue()
    })
    await calculate(page, RIO.cep)
    await expect(summary(page).locator('[data-slot="shipping-skeleton"]')).toBeVisible()
    const checkout = summary(page).getByRole('link', { name: 'Finalizar compra' })
    await checkout.focus()
    release()

    // As opções chegam e o foco não é levado a elas (WCAG 3.2).
    await expectRioOptions(page)
    await expect(checkout).toBeFocused()
  })

  test('Tab pelo campo vazio até "Finalizar compra" não acusa erro; Enter no vazio acusa', async ({
    page,
  }) => {
    await guideInCartPage(page)
    await expectHydrated(calculateButton(page))
    // Antes, um erro na tela: um CEP incompleto e Tab (o blur acusa). Sem ele, as negativas
    // abaixo passariam antes de a validação do blur (assíncrona) rodar; com ele, só passam
    // quando ela roda de novo com o campo vazio e tira o erro.
    await cepField(page).click()
    await cepField(page).pressSequentially('2004')
    await page.keyboard.press('Tab')
    await expect(cepField(page)).toHaveAttribute('aria-invalid', 'true')
    await expect(cepField(page)).toHaveAccessibleDescription(/Informe um CEP válido/)

    // O frete é opcional antes do checkout: só passar pelo campo vazio não é erro.
    await cepField(page).fill('')
    await tabTo(page, summary(page).getByRole('link', { name: 'Finalizar compra' }), 5)
    await expect(summary(page).locator('[aria-invalid]')).toHaveCount(0)
    await expect(summary(page).getByText(/^Informe (o CEP|um CEP válido)/)).toHaveCount(0)
    // Nem a região do módulo fala (o blur não cota).
    await expect(announcer(page)).toHaveText('')

    // Enter no campo vazio: aí sim, "Informe o CEP." no campo, com o foco nele.
    await cepField(page).focus()
    await page.keyboard.press('Enter')
    await expect(cepField(page)).toHaveAttribute('aria-invalid', 'true')
    await expect(cepField(page)).toHaveAccessibleDescription(/Informe o CEP\./)
    await expect(cepField(page)).toBeFocused()
  })

  test('com opções e uma escolhida: axe em 1440 e 320 px; em 320 px, toque ≥ 44 px e sem rolagem lateral', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await guideInCartPage(page)
    await calculate(page, RIO.cep)
    await expectRioOptions(page)
    await choose(page, SEDEX)
    await expect(totalAnnouncer(page)).toHaveText('Total: R$ 72,80')

    await expectNoAxeViolations(page)
    await page.setViewportSize(MOBILE)
    await expectNoAxeViolations(page)
    // Nenhum aviso (toast) é esperado: na página do produto o mini-carrinho assume o "item
    // adicionado" (src/components/Cart/itemAdded.ts) e o frete não usa toast. Um que aparecesse
    // seria erro, e o `<li>` dele (focável) entraria na conta dos alvos de toque abaixo.
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
    expect(await smallTouchTargets(page, 'body')).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      MOBILE.width,
    )
  })

  test('320 px com o espaçamento de texto do WCAG 1.4.12: nenhuma linha passa do cartão da opção', async ({
    page,
  }) => {
    await guideInCartPage(page)
    await calculate(page, RIO.cep)
    await expectRioOptions(page)
    await page.setViewportSize(MOBILE)
    await page.addStyleTag({ content: TEXT_SPACING })

    // O texto à vista de cada linha (o `sr-only` fica de fora) contra a área útil do cartão.
    const overflowing = await options(page)
      .locator('[data-slot="shipping-option"]')
      .evaluateAll((cards) =>
        cards.flatMap((card) => {
          const limit =
            card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight)
          return [...card.querySelectorAll('[data-line]')].flatMap((line) => {
            const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
            let right = -Infinity
            while (walker.nextNode()) {
              if (walker.currentNode.parentElement?.closest('.sr-only')) continue
              const range = document.createRange()
              range.selectNodeContents(walker.currentNode)
              for (const rect of range.getClientRects()) right = Math.max(right, rect.right)
            }
            const over = Math.round(right - limit)
            return over > 0
              ? [`${line.getAttribute('data-line')}: sobra ${over} px ("${line.textContent}")`]
              : []
          })
        }),
      )
    expect(overflowing).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      MOBILE.width,
    )
  })

  test('volta ao carrinho → CEP e escolha guardados, preço recotado', async ({ page }) => {
    await guideInCartPage(page)
    await calculate(page, RIO.cep)
    await expectRioOptions(page)
    await choose(page, SEDEX)
    await expectSummary(
      page,
      'Correios SEDEX R$ 39,90',
      'R$ 72,80',
      'R$ 71,16 no Pix (5% de desconto nos produtos)',
    )
    // O aparelho guarda o CEP e o serviço, nunca o preço.
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('frete') ?? 'null'))).toEqual({
      cep: RIO.cep,
      servico: 'sedex',
    })

    // Sai pela loja e volta pelo mini-carrinho: a volta cota de novo no servidor.
    await summary(page).getByRole('link', { name: 'Continuar comprando' }).click()
    await expect(page).toHaveURL(`${base}/shop`)
    const requoted = page.waitForResponse(
      (response) =>
        response.url() === `${base}/carrinho/frete` && response.request().method() === 'POST',
    )
    await goToCartPage(page)
    const response = await requoted
    expect(response.status()).toBe(200)
    expect(response.request().postDataJSON()).toMatchObject({ cep: RIO.cep })

    await expect(summary(page).locator('[data-slot="shipping-cep"]')).toContainText(RIO.masked)
    await expect(option(page, SEDEX)).toBeChecked()
    await expectSummary(
      page,
      'Correios SEDEX R$ 39,90',
      'R$ 72,80',
      'R$ 71,16 no Pix (5% de desconto nos produtos)',
    )
    // A escolha voltou do aparelho, sem ação do cliente: o total não é anunciado. Trocar, sim.
    // Negativa depois da linha "Entrega" com o SEDEX (mesmo render da região do total).
    await expect(totalAnnouncer(page)).toHaveText('')
    await choose(page, PAC)
    await expect(totalAnnouncer(page)).toHaveText('Total: R$ 57,80')
  })
})
