import { expect, test, type Page } from '@playwright/test'

import type { CheckoutStatus } from '@/lib/checkout/contract'

import {
  base,
  expectCheckoutWithoutScripts,
  expectNoAxeViolations,
  waitForFiniteAnimations,
} from '../helpers/checkoutE2e'
import { refreshPage } from '../helpers/devCache'
import { smallTouchTargets } from '../helpers/touch'

/**
 * Etapa 11, tarefa 18A: a Confirmação (spec docs/superpowers/specs/2026-11-16-checkout-design.md,
 * "Telas" 11 e 17). O estado da compra (`GET /checkout/estado?ref=`) é respondido aqui pelo
 * `page.route`: a tela só mostra o que ele diz. Dados fictícios.
 */
const REF = '0b9d4c4e-3f43-4d6e-9d55-1f0c3f9b7a10'
const confirmacao = `/checkout/confirmacao/${REF}`

const PAGO: CheckoutStatus = {
  estado: 'pago',
  pedido: 123,
  statusDetail: 'accredited',
  resumo: {
    itens: [{ title: 'Vela de 7 dias', quantity: 2, unitCents: 3000 }],
    freteCents: 2790,
    descontoCents: 300,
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
const RECUSADO: CheckoutStatus = {
  estado: 'recusado',
  statusDetail: 'cc_rejected_insufficient_amount',
}

test.beforeAll(async ({ request }) => {
  // A 1ª chamada ao Payload neste processo sobe o schema; compila a rota no dev.
  test.setTimeout(120_000)
  expect(await refreshPage(request, confirmacao)).toBe(200)
})

/** A Confirmação aberta com o estado que o servidor (falso) responde; termina com o título dele. */
async function openWith(page: Page, status: CheckoutStatus, heading: string) {
  const asked: string[] = []
  await page.route('**/checkout/estado?ref=*', (route) => {
    asked.push(new URL(route.request().url()).searchParams.get('ref')!)
    return route.fulfill({ json: status, headers: { 'Cache-Control': 'no-store' } })
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${base}${confirmacao}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading)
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
  test('pago → o pedido, o resumo e "Voltar à loja"; título da página; axe, toque e largura', async ({
    page,
  }) => {
    await openWith(page, PAGO, 'Pedido nº 123 confirmado')
    await expect(page).toHaveTitle(/^Pedido — Finalizar compra/)
    const main = page.getByRole('main')
    await expect(main).toContainText('Anote o número do pedido para falar com a loja.')
    await expect(main.getByRole('listitem')).toHaveText([/Vela de 7 dias.*Quantidade: 2.*60,00/])
    await expect(main).toContainText('Entrega para Maria — Rio de Janeiro/RJ')
    await expect(main).toContainText('5 a 7 dias úteis após a confirmação')
    await expect(main).toContainText('chega até qui., 10 de dez.')
    await expect(main.getByRole('link', { name: 'Voltar à loja' })).toHaveAttribute('href', '/')
    await expectAccessible(page)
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
    })
  })
})
