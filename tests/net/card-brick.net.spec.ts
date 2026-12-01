// @vitest-environment node
import AxeBuilder from '@axe-core/playwright'
import { chromium, type Browser, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { patchBrickA11y } from '@/components/Checkout/brickA11y'
import { brickCustomization } from '@/components/Checkout/CardPanel'

import { smallTouchTargets } from '../helpers/touch'

/**
 * Etapa 11, tarefa 16A (decisão do dono, 01/12/2026): o Card Payment Brick REAL (SDK JS
 * v2 do Mercado Pago, chave pública de teste do ambiente de teste) com a `customization` da loja
 * (`brickCustomization`) e o remendo de acessibilidade (`patchBrickA11y`), num navegador.
 * A loja não sobe: uma página mínima com os tokens de tokens.css (e o `body` da loja), o lugar do Brick com a
 * largura do painel do Cartão (552 px em 1440; 216 px em 320) e a mesma regra do
 * `CardPanel` para a largura mínima do formulário. Prova que o axe (WCAG 2.2 AA) fica sem
 * violações em 1440 e 320, toque ≥ 44 px e nada cortado; e falha se o Mercado Pago mudar a
 * marcação (as falhas de antes do remendo deixam de ser as 4 conhecidas).
 */

const ORIGIN = 'https://loja.teste'
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
/** As falhas do Brick sem o remendo (o que o remendo existe para cobrir). */
const KNOWN = ['aria-input-field-name', 'frame-title', 'select-name', 'svg-img-alt']
/** A largura do lugar do Brick no painel do Cartão, por largura de tela (passo 0). */
const PANEL = { 1440: 552, 320: 216 } as const
/** R$ 84,90: 3 parcelas na loja. */
const TOTAL_CENTS = 8490

/** As variáveis de tokens.css (`--nome: valor;`), como a página da loja as tem. */
function tokens(): Record<string, string> {
  const css = readFileSync('src/app/(app)/tokens.css', 'utf8')
  return Object.fromEntries(
    [...css.matchAll(/^\s*(--[a-z0-9-]+):\s*([^;]+);/gm)].map(([, name, value]) => [
      name!,
      value!.trim(),
    ]),
  )
}

const TOKENS = tokens()
const PAGE = `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Pagamento</title>
    <style>
      :root { ${Object.entries(TOKENS)
        .map(([name, value]) => `${name}: ${value};`)
        .join(' ')} }
      body { margin: 0; padding: 16px; background: var(--color-superficie-base); color: var(--color-texto-primario); font-family: sans-serif; line-height: var(--leading-texto) }
      #painel { background: var(--color-superficie-cartao); max-width: 100% }
      /* A regra do CardPanel ([&_form]:min-w-0!): o formulário do Brick pede 282 px. */
      #cartao form { min-width: 0 !important }
    </style>
  </head>
  <body>
    <main><h1>Pagamento</h1><div id="painel"><div id="cartao"></div></div></main>
  </body>
</html>`

let browser: Browser
let page: Page

/** As regras do axe que falham na página (sem repetir), com os nós para a mensagem. */
async function axe(target: Page) {
  const { violations } = await new AxeBuilder({ page: target }).withTags(WCAG_TAGS).analyze()
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
}

beforeAll(async () => {
  const publicKey = process.env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY ?? ''
  expect(publicKey.startsWith('TEST-'), 'a chave pública de teste').toBe(true)
  browser = await chromium.launch()
  // O axe do Playwright pede a página de um contexto próprio.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  page = await context.newPage()
  await page.route(`${ORIGIN}/`, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: PAGE }),
  )
  await page.goto(`${ORIGIN}/`)
  await page.addScriptTag({ url: 'https://sdk.mercadopago.com/js/v2' })
  const customization = brickCustomization(TOTAL_CENTS, {
    getPropertyValue: (name: string) => TOKENS[name] ?? '',
  })
  await page.evaluate(
    async ({ publicKey, customization, amount }) => {
      const w = window as unknown as {
        MercadoPago: new (
          key: string,
          options: object,
        ) => {
          bricks: () => { create: (...args: unknown[]) => Promise<unknown> }
        }
        brickReady: Promise<void>
      }
      let ready!: () => void
      w.brickReady = new Promise<void>((resolve) => (ready = resolve))
      await new w.MercadoPago(publicKey, { locale: 'pt-BR' })
        .bricks()
        .create('cardPayment', 'cartao', {
          initialization: {
            amount,
            payer: {
              email: 'comprador@exemplo.com',
              identification: { type: 'CPF', number: '12345678909' },
            },
          },
          customization,
          callbacks: {
            onReady: () => ready(),
            onError: () => undefined,
            onSubmit: () => Promise.reject(new Error('teste')),
          },
        })
      await w.brickReady
    },
    { publicKey, customization, amount: TOTAL_CENTS / 100 },
  )
  // os campos seguros (iframes do Mercado Pago) carregados
  await page.locator('#cartao iframe[name="securityCode"]').waitFor()
  await page.waitForLoadState('networkidle')
}, 120_000)

afterAll(async () => {
  await browser?.close()
})

/** O lugar do Brick com a largura do painel nesta tela. */
async function screen(width: 1440 | 320) {
  await page.setViewportSize({ width, height: 900 })
  await page.evaluate((px) => {
    document.getElementById('painel')!.style.width = `${px}px`
  }, PANEL[width])
}

describe('Card Payment Brick real com o remendo', () => {
  test('sem o remendo, o axe acusa só as 4 falhas conhecidas (o Mercado Pago não mudou a marcação)', async () => {
    await screen(1440)
    const ids = [...new Set((await axe(page)).map((line) => line.split(':')[0]))].sort()
    expect(ids).toEqual(KNOWN)
  })

  test.each([1440, 320] as const)(
    'com o remendo, %i px: axe sem violações, toque ≥ 44 px e nada cortado',
    async (width) => {
      await screen(width)
      await page.evaluate(`(${patchBrickA11y.toString()})(document.getElementById('cartao'))`)
      expect(await axe(page)).toEqual([])
      expect(await smallTouchTargets(page, '#cartao')).toEqual([])
      const overflow = await page.locator('#cartao').evaluate((root) => {
        const right = root.getBoundingClientRect().right
        return Array.from(root.querySelectorAll('*')).filter(
          (element) => element.getBoundingClientRect().right > right + 1,
        ).length
      })
      expect(overflow).toBe(0)
    },
  )
})
