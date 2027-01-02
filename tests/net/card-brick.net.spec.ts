// @vitest-environment node
import { chromium, type Browser, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { patchBrickA11y, watchBrickA11y } from '@/components/Checkout/brickA11y'
import { brickCustomization } from '@/components/Checkout/CardPanel'
import { keepFocusOnPress } from '@/components/store/keepFocusOnPress'
import { SECURITY_URL } from '@/components/Checkout/useDeviceId'

import { TOKENS_PATH } from '../../scripts/contrast/tokens'
import { axeViolationsOf, waitForFiniteAnimations } from '../helpers/checkoutE2e'
import { overflowingRight, smallTouchTargets } from '../helpers/touch'

/**
 * Etapa 11, tarefa 16A (decisão do dono, 01/12/2026): o Card Payment Brick REAL (SDK JS
 * v2 do Mercado Pago, chave pública de teste do ambiente de teste) com a `customization` da loja
 * (`brickCustomization`) e o remendo de acessibilidade (`patchBrickA11y`), num navegador.
 * A loja não sobe: uma página mínima com os tokens de tokens.css (e o `body` da loja), o lugar do Brick com a
 * largura do painel do Cartão (552 px em 1440; 216 px em 320) e a mesma regra do
 * `CardPanel` para a largura mínima do formulário. Prova que o axe (WCAG 2.2 AA) fica sem
 * violações em 1440 e 320, toque ≥ 44 px e nada cortado; e falha se o Mercado Pago mudar a
 * marcação (as falhas de antes do remendo deixam de ser as 4 conhecidas).
 *
 * Tarefa 16B2b: o que só o SDK falso do e2e provava, agora com o Brick real e os cartões de
 * teste do Mercado Pago (doc "Cartões de teste", Checkout Bricks, MLB): as mensagens de erro
 * ligadas ao campo e só o resumo anunciado, o débito recusado, a Promise rejeitada do `onSubmit`, o CPF só com
 * números e o script de segurança. Nenhuma cobrança: o `onSubmit` daqui só guarda o
 * `formData` e rejeita (nada vai ao nosso servidor nem cria pagamento).
 */

const ORIGIN = 'https://loja.teste'
/** As falhas do Brick sem o remendo (o que o remendo existe para cobrir). */
const KNOWN = ['aria-input-field-name', 'frame-title', 'select-name', 'svg-img-alt']
/** A largura do lugar do Brick no painel do Cartão, por largura de tela (passo 0). */
const PANEL = { 1440: 552, 320: 216 } as const
/** R$ 84,90: 3 parcelas na loja. */
const TOTAL_CENTS = 8490
/**
 * Cartões de teste do Mercado Pago no Brasil (validade 11/30, CVV 123), como estão na página
 * oficial "Cartões de teste" em 04/12/2026: Mastercard de crédito e Elo de débito. O Mastercard
 * 5031 4332 1540 6351 das referências do plugin saiu dessa página.
 */
const CARDS = { credit: '5480832801033311', debit: '5067766783888311' } as const
/** O CPF de teste da doc (pagamento aprovado com o titular `APRO`). */
const TEST_CPF = '12345678909'
/** O resumo que o Brick mostra ao lado do "Pagar" quando falta algum dado. */
const SUMMARY = 'Preencha todos os dados para continuar'
/** A mensagem que o Brick mostra ao lado do "Pagar" quando não aceita o cartão digitado. */
const NOT_ACCEPTED = 'Ocorreu um erro. Por favor, tente novamente mais tarde.'

/** As variáveis de tokens.css (`--nome: valor;`), como a página da loja as tem. */
function tokens(): Record<string, string> {
  const css = readFileSync(TOKENS_PATH, 'utf8')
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

/**
 * O que o Brick da página devolveu: os `formData` do "Pagar", os erros do `onError` e o
 * que havia de erro a cada `onBinChange` (quantos erros o Brick já tinha dado quando o
 * número mudou; os dígitos não são guardados).
 */
type BrickLog = {
  submits: { token: string; payer?: { identification?: { type?: string; number?: string } } }[]
  errors: { type: string; cause: string; message: string }[]
  binChanges: number[]
}

/** Uma mensagem do Brick (o `<p>` depois do ícone do alerta) e o papel dela. */
type Drawn = { text: string; role: string | null }

let browser: Browser
/** Os avisos do Brick no console de cada página ("Bricks Customization: …"). */
const brickWarnings = new WeakMap<Page, string[]>()
let page: Page

/**
 * O script que roda na página com funções da loja: cada uma entra pelo próprio nome
 * (`const nome = <código>`), então uma pode chamar a outra (`watchBrickA11y` chama
 * `patchBrickA11y`) e o `run` as chama pelo nome. O código vai como texto: a função
 * não pode usar nada de fora do próprio corpo além das outras passadas aqui.
 */
function inPage(run: string, ...fns: Array<(...args: never[]) => unknown>): string {
  const defs = fns.map((fn) => {
    expect(fn.name, 'função da loja sem nome').not.toBe('')
    return `const ${fn.name} = ${fn.toString()};`
  })
  return `(() => { ${defs.join(' ')} ${run} })()`
}

/**
 * Uma página nova com o Brick real pronto: `cpf` = o CPF no `initialization` (como o
 * `CardPanel` faz quando o tem); `watch` = o remendo ligado como no `CardPanel`
 * (`watchBrickA11y` no `onReady`);
 * `keepFocus` = a regra do apertar do `CardPanel` na caixa do Brick (`keepFocusOnPress`).
 */
async function openBrick({
  cpf = true,
  watch = false,
  keepFocus = false,
}: { cpf?: boolean; watch?: boolean; keepFocus?: boolean } = {}): Promise<Page> {
  const publicKey = process.env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY ?? ''
  // Na API de Orders a chave de teste é `APP_USR-` (a da conta vendedor de teste), igual à de
  // produção no formato: o prefixo não diz mais qual é. Este teste não cria cobrança (só abre
  // o Brick); a trava da conta de teste fica no `mercadopago.net` (`test_user`).
  expect(publicKey, 'a chave pública do arquivo de ambiente dos testes').not.toBe('')
  // O axe do Playwright pede a página de um contexto próprio.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const warnings: string[] = []
  brickWarnings.set(page, warnings)
  page.on('console', (message) => {
    if (message.type() === 'warning' && message.text().startsWith('Bricks')) {
      warnings.push(message.text())
    }
  })
  await page.route(`${ORIGIN}/`, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: PAGE }),
  )
  await page.goto(`${ORIGIN}/`)
  await page.addScriptTag({ url: 'https://sdk.mercadopago.com/js/v2' })
  const customization = brickCustomization(TOTAL_CENTS, {
    getPropertyValue: (name: string) => TOKENS[name] ?? '',
  })
  await page.evaluate(
    async ({ publicKey, customization, amount, cpf }) => {
      const w = window as unknown as {
        MercadoPago: new (
          key: string,
          options: object,
        ) => {
          bricks: () => { create: (...args: unknown[]) => Promise<unknown> }
        }
        brick: BrickLog
      }
      w.brick = { submits: [], errors: [], binChanges: [] }
      let ready!: () => void
      const brickReady = new Promise<void>((resolve) => (ready = resolve))
      await new w.MercadoPago(publicKey, { locale: 'pt-BR' })
        .bricks()
        .create('cardPayment', 'cartao', {
          initialization: {
            amount,
            payer: {
              email: 'comprador@exemplo.com',
              ...(cpf ? { identification: { type: 'CPF', number: cpf } } : {}),
            },
          },
          customization,
          callbacks: {
            onReady: () => ready(),
            onError: (error: BrickLog['errors'][number]) => {
              w.brick.errors.push({ type: error.type, cause: error.cause, message: error.message })
            },
            onBinChange: () => {
              w.brick.binChanges.push(w.brick.errors.length)
            },
            // Como o `CardPanel` quando a cobrança não acontece: a Promise rejeita.
            onSubmit: (formData: BrickLog['submits'][number]) => {
              w.brick.submits.push(formData)
              return Promise.reject(new Error('teste'))
            },
          },
        })
      await brickReady
    },
    { publicKey, customization, amount: TOTAL_CENTS / 100, cpf: cpf ? TEST_CPF : '' },
  )
  // Os campos seguros prontos para digitar: o `input` de cada iframe do Mercado Pago. Pelo nome,
  // porque cada iframe traz os 5 campos e só mostra o dele. Não é `networkidle`: ele depende de
  // todo o tráfego do Mercado Pago (já estourou os 30 s) e o Playwright o desaconselha.
  for (const name of ['cardNumber', 'expirationDate', 'securityCode']) {
    await page
      .frameLocator(`#cartao iframe[name="${name}"]`)
      .locator(`input[name="${name}"]`)
      .waitFor()
  }
  // O formulário entra esmaecendo: sem esperar, o axe mede o contraste das letras ainda claras.
  await waitForFiniteAnimations(page)
  if (keepFocus) {
    // Como o `CardPanel`: na captura, na caixa onde o Brick monta.
    await page.evaluate(
      inPage(
        "document.getElementById('cartao').addEventListener('mousedown', keepFocusOnPress, true)",
        keepFocusOnPress,
      ),
    )
  }
  if (watch) {
    await page.evaluate(
      inPage("watchBrickA11y(document.getElementById('cartao'))", patchBrickA11y, watchBrickA11y),
    )
  }
  return page
}

const brickLog = (page: Page) =>
  page.evaluate(() => (window as unknown as { brick: BrickLog }).brick)

/** As mensagens do Brick à vista, com o papel delas. */
const messages = (page: Page): Promise<Drawn[]> =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('#cartao svg + p'))
      .filter((p) => p.textContent?.trim())
      .map((p) => ({ text: p.textContent!.trim(), role: p.getAttribute('role') })),
  )

/** Digita num campo seguro (dentro do iframe do Mercado Pago). */
const typeSecure = (page: Page, name: string, value: string) =>
  page
    .frameLocator(`#cartao iframe[name="${name}"]`)
    .locator(`input[name="${name}"]`)
    .pressSequentially(value, { delay: 20 })

beforeAll(async () => {
  browser = await chromium.launch()
  page = await openBrick()
}, 120_000)

afterAll(async () => {
  await browser?.close()
})

/** O lugar do Brick com a largura do painel nesta tela. */
async function screen(width: 1440 | 320, target = page) {
  await target.setViewportSize({ width, height: 900 })
  await target.evaluate((px) => {
    document.getElementById('painel')!.style.width = `${px}px`
  }, PANEL[width])
}

describe('Card Payment Brick real com o remendo', () => {
  // O Brick lê cada medida pela unidade: um "0" sem ela dá "value '0' for property 'padding'
  // is not valid" no console da tela do cartão.
  test('a customization da loja não dá aviso do Brick no console', () => {
    expect(brickWarnings.get(page)).toEqual([])
  })

  test('sem o remendo, o axe acusa só as 4 falhas conhecidas (o Mercado Pago não mudou a marcação)', async () => {
    await screen(1440)
    const ids = [...new Set((await axeViolationsOf(page)).map((line) => line.split(':')[0]))].sort()
    expect(ids).toEqual(KNOWN)
  })

  test.each([1440, 320] as const)(
    'com o remendo, %i px: axe sem violações, toque ≥ 44 px e nada cortado',
    async (width) => {
      await screen(width)
      await page.evaluate(
        inPage("patchBrickA11y(document.getElementById('cartao'))", patchBrickA11y),
      )
      expect(await axeViolationsOf(page)).toEqual([])
      expect(await smallTouchTargets(page, '#cartao')).toEqual([])
      expect(await overflowingRight(page.locator('#cartao'))).toBe(0)
    },
  )
})

describe('Card Payment Brick real — o que só o falso provava (Tarefa 16B2b)', () => {
  test('"Pagar" vazio: só o resumo é anunciado, uma vez; cada mensagem de campo ligada ao seu campo, sem role; axe sem violações em 1440 e 320', async () => {
    const brick = await openBrick({ cpf: false, watch: true })
    try {
      // Um observador criado depois do remendo (o do remendo roda antes) guarda:
      // - `announced`, o que um leitor de tela anuncia: cada nó `role="alert"` (ou região
      //   viva) que aparece com texto, ou muda de texto. Um resumo redesenhado (nó novo com
      //   o mesmo texto) entraria de novo na lista;
      // - `drawn`, cada mensagem do Brick com o papel que tinha quando o navegador a viu
      //   pela 1ª vez: o resumo já nasce `alert` (papel posto depois pode não ser lido).
      await brick.evaluate(() => {
        const w = window as unknown as { announced: string[]; drawn: Drawn[] }
        w.announced = []
        w.drawn = []
        const heard = new Map<Element, string>()
        const seen = new Set<Element>()
        new MutationObserver(() => {
          for (const node of heard.keys()) if (!node.isConnected) heard.delete(node)
          for (const node of document.querySelectorAll(
            '[role="alert"], [role="status"], [aria-live]',
          )) {
            const text = node.textContent?.trim() ?? ''
            if (text && heard.get(node) !== text) w.announced.push(text)
            heard.set(node, text)
          }
          for (const p of document.querySelectorAll('#cartao svg + p')) {
            if (!p.textContent?.trim() || seen.has(p)) continue
            seen.add(p)
            w.drawn.push({ text: p.textContent.trim(), role: p.getAttribute('role') })
          }
        }).observe(document.body, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['role', 'aria-live'],
        })
      })
      const announced = () =>
        brick.evaluate(() => (window as unknown as { announced: string[] }).announced)

      await brick.getByRole('button', { name: 'Pagar' }).click()
      // as 5 mensagens dos campos, ligadas (as dos campos seguros chegam depois)
      await brick.waitForFunction(
        () => document.querySelectorAll('#cartao [aria-describedby]').length === 5,
        null,
        { timeout: 20_000 },
      )
      const expected: Drawn[] = [
        ...Array(5).fill({ text: 'Dado obrigatório', role: null }),
        { text: SUMMARY, role: 'alert' },
      ]
      expect(await messages(brick)).toEqual(expected)
      expect(await brick.getByRole('alert').allInnerTexts()).toEqual([SUMMARY])
      expect(await announced()).toEqual([SUMMARY])
      // cada mensagem desenhada uma vez, já com o papel final (o resumo sai primeiro)
      const drawn = await brick.evaluate(() => (window as unknown as { drawn: Drawn[] }).drawn)
      expect(drawn.toSorted((a, b) => a.text.localeCompare(b.text))).toEqual(expected)

      // as ligações, todas: cada campo descrito só pela mensagem da própria linha
      const described = await brick.evaluate(() =>
        Array.from(document.querySelectorAll('#cartao [aria-describedby]')).map((field) => {
          const row = (element: Element) => element.closest('div:has(> label), section')
          const linked = field
            .getAttribute('aria-describedby')!
            .split(/\s+/)
            .map((id) => document.getElementById(id))
          return {
            field: field.id,
            ids: field.getAttribute('aria-describedby'),
            messages: linked.map((message) => message?.textContent),
            sameRow: linked.every((message) => message && row(message) === row(field)),
          }
        }),
      )
      expect(described.map(({ ids: _, ...link }) => link)).toEqual(
        [
          'card-number-container',
          'expiration-date-container',
          'security-code-container',
          'HOLDER_NAME',
          'DOCUMENT',
        ].map((field) => ({ field, messages: ['Dado obrigatório'], sameRow: true })),
      )
      expect(new Set(described.map(({ ids }) => ids)).size).toBe(5)

      for (const width of [1440, 320] as const) {
        await screen(width, brick)
        expect(await axeViolationsOf(brick), `${width} px`).toEqual([])
      }
      // o resumo foi anunciado uma vez só (nem o redesenho em 320 px o repete)
      expect(await announced()).toEqual([SUMMARY])

      // o nome e o documento dizem que estão inválidos; os campos seguros ficam como o Brick os deixa
      expect(
        await brick.evaluate(() =>
          Array.from(document.querySelectorAll('#cartao [aria-invalid="true"]')).map(
            (field) => field.id,
          ),
        ),
      ).toEqual(['HOLDER_NAME', 'DOCUMENT'])

      // "Pagar" de novo com os mesmos erros: o Brick não muda nada (o mesmo alerta, mudo), e
      // o remendo repete o resumo na região dele
      await brick.getByRole('button', { name: 'Pagar' }).click()
      await expect.poll(announced, { timeout: 5_000 }).toEqual([SUMMARY, SUMMARY])
      expect(await brick.getByRole('alert').allInnerTexts()).toEqual([SUMMARY])
      expect(await messages(brick)).toEqual(expected)

      // corrigido tudo, o Brick tira o resumo e o "Pagar" é um envio: nada é repetido no meio
      // dele, e a região do remendo esvazia junto com o resumo
      await typeSecure(brick, 'cardNumber', CARDS.credit)
      await typeSecure(brick, 'expirationDate', '1130')
      await typeSecure(brick, 'securityCode', '123')
      await brick.locator('#cartao input[name="HOLDER_NAME"]').fill('APRO')
      await brick.locator('#cartao input[name="DOCUMENT"]').pressSequentially(TEST_CPF)
      await brick.locator('#cartao input[name="installments"][value="1"]').check()
      await brick.getByRole('button', { name: 'Pagar' }).click()
      await brick.waitForFunction(
        () => (window as unknown as { brick: BrickLog }).brick.submits.length === 1,
        null,
        { timeout: 30_000 },
      )
      // o tempo do remendo (300 ms + 100 ms) já passou
      await brick.waitForTimeout(1_000)
      expect(await announced()).toEqual([SUMMARY, SUMMARY])
      expect(
        await brick.evaluate(
          () => document.querySelector('[data-slot="brick-notice"]')?.textContent,
        ),
      ).toBe('')
    } finally {
      await brick.context().close()
    }
  })

  test('débito: o Brick recusa o cartão de débito de teste (a conta de teste da Orders reconhece o BIN como débito)', async () => {
    const brick = await openBrick({ watch: true })
    try {
      await typeSecure(brick, 'cardNumber', CARDS.debit)
      await brick.waitForFunction(
        () => (window as unknown as { brick: BrickLog }).brick.errors.length > 0,
        null,
        { timeout: 20_000 },
      )
      // Com as chaves da conta vendedor de teste (API de Orders, 05/12/2026) o sandbox
      // reconhece o BIN de débito; com as antigas (`TEST-`) ele não o reconhecia
      // (`no_payment_method_for_provided_bin`). Medido: a recusa vem mesmo sem a exclusão da
      // loja (causa não documentada); quem prova a exclusão da loja é o teste abaixo.
      expect((await brickLog(brick)).errors).toEqual([
        {
          type: 'non_critical',
          cause: 'missing_payment_information',
          message: 'payment_method_not_in_allowed_types',
        },
      ])
      expect(await messages(brick)).toEqual([{ text: NOT_ACCEPTED, role: 'alert' }])
      expect(await brick.locator('#cartao input[name="installments"]').count()).toBe(0)
    } finally {
      await brick.context().close()
    }
  })

  test('débito: com a exclusão da loja, o Brick recusa um cartão que o Mercado Pago diz ser de débito', async () => {
    const brick = await openBrick({ watch: true })
    try {
      // O cartão de crédito de teste, com a resposta da busca pelo BIN dita como débito: prova
      // a exclusão também com uma bandeira de crédito (o teste acima usa o BIN de débito real).
      const types: string[] = []
      await brick.route(/api\.mercadopago\.com\/v1\/payment_methods\/search/, async (route) => {
        const response = await route.fetch()
        const body = (await response.json()) as {
          results?: { id: string; payment_type_id: string }[]
        }
        for (const method of body.results ?? []) {
          types.push(method.payment_type_id)
          method.payment_type_id = 'debit_card'
        }
        await route.fulfill({ response, json: body })
      })
      await typeSecure(brick, 'cardNumber', CARDS.credit)
      await brick.waitForFunction(
        () => (window as unknown as { brick: BrickLog }).brick.errors.length > 0,
        null,
        { timeout: 20_000 },
      )
      expect(types).toEqual(['credit_card'])
      expect((await brickLog(brick)).errors).toEqual([
        {
          type: 'non_critical',
          cause: 'missing_payment_information',
          message: 'payment_method_not_in_allowed_types',
        },
      ])
      expect(await messages(brick)).toEqual([{ text: NOT_ACCEPTED, role: 'alert' }])
      expect(await brick.locator('#cartao input[name="installments"]').count()).toBe(0)
      // O `CardPanel` mostra "Aceitamos só cartão de crédito…" neste erro e o tira quando o
      // número muda: o Brick avisa a mudança (`onBinChange`) antes do erro do cartão novo,
      // nunca depois (o aviso não some logo que aparece).
      const { binChanges } = await brickLog(brick)
      expect(binChanges.length).toBeGreaterThan(0)
      expect(binChanges.every((errorsBefore) => errorsBefore === 0)).toBe(true)
      // O `CardPanel` tira o aviso dele quando a mensagem do Brick sai ou o número muda. Fatos
      // do Brick real (03/12/2026): apagar o número tira a mensagem dele SEM `onBinChange`;
      // digitar outro número dispara o `onBinChange` (já com 1 erro dado antes). Se o
      // Mercado Pago passar a avisar também ao apagar, a 2ª afirmação abaixo quebra sem a
      // loja estar errada (as duas saídas tiram o aviso): o observador do `CardBrick` é que
      // pode ter ficado sobrando.
      const number = brick
        .frameLocator('#cartao iframe[name="cardNumber"]')
        .locator('input[name="cardNumber"]')
      for (let i = 0; i < 20; i++) await number.press('Backspace')
      await expect.poll(() => messages(brick), { timeout: 20_000 }).toEqual([])
      expect((await brickLog(brick)).binChanges).toEqual(binChanges)
      await number.pressSequentially(CARDS.credit, { delay: 20 })
      await brick.waitForFunction(
        () =>
          (window as unknown as { brick: BrickLog }).brick.binChanges.some(
            (errorsBefore) => errorsBefore >= 1,
          ),
        null,
        { timeout: 20_000 },
      )
    } finally {
      // A busca pelo BIN do número digitado por último pode estar a caminho: sem soltar a rota
      // antes de fechar, o `route.fetch` dela rejeita solto ("Request context disposed") e o
      // Vitest reprova a rodada com os 8 testes verdes.
      await brick.unrouteAll({ behavior: 'ignoreErrors' })
      await brick.context().close()
    }
  })

  test('onSubmit rejeitado: o Brick volta ao formulário, sem mensagem dele, e aceita outra tentativa; o CPF chega só com números', async () => {
    const brick = await openBrick({ cpf: false })
    try {
      await typeSecure(brick, 'cardNumber', CARDS.credit)
      await typeSecure(brick, 'expirationDate', '1130')
      await typeSecure(brick, 'securityCode', '123')
      await brick.locator('#cartao input[name="HOLDER_NAME"]').fill('APRO')
      await brick.locator('#cartao input[name="DOCUMENT"]').pressSequentially(TEST_CPF)
      await brick.locator('#cartao input[name="installments"][value="1"]').check()
      // o campo mostra o CPF com a máscara
      expect(await brick.locator('#cartao input[name="DOCUMENT"]').inputValue()).toBe(
        '123.456.789-09',
      )

      const pay = brick.getByRole('button', { name: 'Pagar' })
      const submitted = (count: number) =>
        brick.waitForFunction(
          (count) => (window as unknown as { brick: BrickLog }).brick.submits.length === count,
          count,
          { timeout: 30_000 },
        )
      await pay.click()
      await submitted(1)
      // de volta ao formulário: o "Pagar" de novo à vista e habilitado, nenhuma mensagem
      await brick.waitForFunction(
        () => {
          const button = document.querySelector<HTMLButtonElement>('#cartao button[type="submit"]')
          return Boolean(button && !button.disabled && button.textContent?.includes('Pagar'))
        },
        null,
        { timeout: 20_000 },
      )
      expect(await messages(brick)).toEqual([])
      await pay.click()
      await submitted(2)

      const { submits, errors } = await brickLog(brick)
      expect(errors).toEqual([])
      for (const formData of submits) {
        // só números: o mesmo que o `CardPanel` manda no `holderCpf` (ele tira o que não é
        // dígito, por garantia)
        expect(formData.payer?.identification).toEqual({ type: 'CPF', number: TEST_CPF })
        expect(formData.token).toMatch(/^\w+$/)
      }
    } finally {
      await brick.context().close()
    }
  })

  test('identificação do aparelho: o script de segurança real cria MP_DEVICE_SESSION_ID, e a tag segue na página', async () => {
    // O SDK do Brick não põe o script de segurança na página (o `useDeviceId` baixa o dele).
    expect(await page.locator(`script[src="${SECURITY_URL}"]`).count()).toBe(0)

    const context = await browser.newContext()
    const blank = await context.newPage()
    try {
      await blank.route(`${ORIGIN}/`, (route) =>
        route.fulfill({ status: 200, contentType: 'text/html', body: PAGE }),
      )
      await blank.goto(`${ORIGIN}/`)
      // A tag como o `loadScript` a põe.
      const timing = await blank.evaluate(
        (url) =>
          new Promise<{
            load: number | null
            atLoad: boolean
            id: number | null
            length: number
          }>((resolve) => {
            const w = window as unknown as { MP_DEVICE_SESSION_ID?: unknown }
            const start = performance.now()
            const script = Object.assign(document.createElement('script'), {
              src: url,
              async: true,
            })
            const created = () =>
              typeof w.MP_DEVICE_SESSION_ID === 'string' && w.MP_DEVICE_SESSION_ID !== ''
            script.addEventListener('error', () =>
              resolve({ load: null, atLoad: false, id: null, length: 0 }),
            )
            script.addEventListener('load', () => {
              const load = performance.now() - start
              const atLoad = created()
              // até o prazo do `loadScript` (30 s)
              const timer = setInterval(() => {
                if (!created() && performance.now() - start < 30_000) return
                clearInterval(timer)
                resolve({
                  load,
                  atLoad,
                  id: created() ? performance.now() - start : null,
                  length: String(w.MP_DEVICE_SESSION_ID ?? '').length,
                })
              }, 50)
            })
            document.head.append(script)
          }),
        SECURITY_URL,
      )
      // Só o tempo e o tamanho, nunca o valor.
      const ms = (value: number | null) => (value === null ? 'nunca' : `${Math.round(value)} ms`)
      console.info(
        `script de segurança: load em ${ms(timing.load)}; MP_DEVICE_SESSION_ID ${timing.atLoad ? 'já no load' : 'depois do load'}, em ${ms(timing.id)} (${timing.length} caracteres)`,
      )
      expect(timing.load, 'o script carregou').not.toBeNull()
      expect(timing.id, 'MP_DEVICE_SESSION_ID criado em até 30 s').not.toBeNull()
      expect(timing.length).toBeGreaterThan(0)
      expect(await blank.locator(`script[src="${SECURITY_URL}"]`).count()).toBe(1)
    } finally {
      await context.close()
    }
  })
})

// G10c-cartão: medido aqui em 05/12/2026 (1440 e 320 px): com o cursor no nome do titular
// recém-apagado, apertar o "Pagar" tira o foco do campo, o Brick mostra o erro dele, o botão
// (48 px de altura) desce 26 px e sai de baixo do ponteiro antes de soltar: o clique se perdia.
describe('Card Payment Brick real — o "Pagar" apertado logo depois de mexer num campo', () => {
  // Os dois lados na mesma medida: se o Mercado Pago mudar o Brick e o clique deixar de se
  // perder sem a regra, o teste acusa (a regra pode sair) em vez de passar sem provar nada.
  test('apagar o nome e apertar o "Pagar": sem a regra do apertar o clique se perde; com a do CardPanel, chega ao Brick (1440 e 320 px)', async () => {
    for (const width of [1440, 320] as const) {
      for (const keepFocus of [false, true]) {
        const brick = await openBrick({ keepFocus })
        try {
          await screen(width, brick)
          const name = brick.locator('#cartao input[name="HOLDER_NAME"]')
          await name.fill('APRO')
          await name.fill('')
          expect(await name.evaluate((el) => el === document.activeElement)).toBe(true)

          await brick.getByRole('button', { name: 'Pagar' }).click({ delay: 250 })
          // Sem o remendo da loja o resumo do Brick não tem papel: é achado como mensagem.
          const shown = async () => (await messages(brick)).map((message) => message.text)
          if (keepFocus) {
            // O clique chegou: o Brick confere tudo e mostra o resumo dele.
            await expect.poll(shown, { timeout: 10_000 }).toContain(SUMMARY)
          } else {
            // Só o erro do campo que perdeu o foco; o "Pagar" não aconteceu.
            await expect.poll(shown, { timeout: 10_000 }).toHaveLength(1)
            await brick.waitForTimeout(1500)
            expect(await shown()).not.toContain(SUMMARY)
          }
        } finally {
          await brick.context().close()
        }
      }
    }
  }, 300_000)

  test('com a regra, o formulário segue igual: o clique põe o cursor no nome, a parcela marca com o ponteiro e o "Pagar" apertado com o cursor no código de segurança envia tudo', async () => {
    const brick = await openBrick({ cpf: false, keepFocus: true })
    try {
      const name = brick.locator('#cartao input[name="HOLDER_NAME"]')
      await name.click()
      expect(await name.evaluate((el) => el === document.activeElement)).toBe(true)
      await brick.keyboard.type('APRO')
      expect(await name.inputValue()).toBe('APRO')

      await typeSecure(brick, 'cardNumber', CARDS.credit)
      await typeSecure(brick, 'expirationDate', '1130')
      await brick.locator('#cartao input[name="DOCUMENT"]').pressSequentially(TEST_CPF)
      // Com o ponteiro, não por script: o apertar cancelado não pode impedir a escolha.
      const one = brick.locator('#cartao input[name="installments"][value="1"]')
      await one.click({ force: true })
      expect(await one.isChecked()).toBe(true)
      // O código de segurança por último: o foco fica dentro do campo seguro (um iframe do
      // Mercado Pago) quando o "Pagar" é apertado.
      await typeSecure(brick, 'securityCode', '123')
      expect(await brick.evaluate(() => document.activeElement?.getAttribute('name') ?? null)).toBe(
        'securityCode',
      )

      await brick.getByRole('button', { name: 'Pagar' }).click()
      await brick.waitForFunction(
        () => (window as unknown as { brick: BrickLog }).brick.submits.length === 1,
        null,
        { timeout: 30_000 },
      )
      const { submits, errors } = await brickLog(brick)
      expect(errors).toEqual([])
      expect(submits[0]!.token).toMatch(/^\w+$/)
      expect(submits[0]!.payer?.identification).toEqual({ type: 'CPF', number: TEST_CPF })
    } finally {
      await brick.context().close()
    }
  }, 180_000)
})
