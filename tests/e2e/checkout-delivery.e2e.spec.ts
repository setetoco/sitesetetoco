import { expect, test, type Locator, type Page, type Request, type Route } from '@playwright/test'

import { BUYER_CPF } from '../helpers/checkoutData'
import {
  base,
  CART_READ,
  cartSummary,
  cartToDelivery,
  deleteCheckoutCatalog,
  entrega,
  expectCheckoutWithoutScripts,
  expectDeliveryReady,
  expectHydrated,
  expectNoAxeViolations,
  guideInCartPage,
  newCustomer,
  openDelivery,
  seedCheckoutCatalog,
  waitForFiniteAnimations,
} from '../helpers/checkoutE2e'
import { refreshPage } from '../helpers/devCache'
import { knownSignupCode } from '../helpers/emailCode'
import { installObservers, measures, settle } from '../helpers/slowPhone'
import { smallTouchTargets } from '../helpers/touch'
import { fakeTurnstile } from '../helpers/fakeTurnstile'

/**
 * A tela da Entrega de ponta a ponta num navegador de
 * verdade (spec docs/historico/superpowers/specs/2026-11-16-checkout-design.md, "Telas" 13 e
 * 14; a regra de cada comportamento no comentário do `DeliveryForm`). O Melhor
 * Envio e o ViaCEP são o servidor falso da porta 3999 (tests/helpers/fakeShipping.ts):
 * - 20040-020 (Rio de Janeiro/RJ): PAC R$ 24,90 e SEDEX R$ 39,90;
 * - 01310-100 (São Paulo/SP): só o SEDEX.
 * O ViaCEP falso devolve só a cidade e a UF: rua e bairro são digitados à mão.
 *
 * A tela do Pagamento (`/checkout/pagamento`) é conferida em checkout-payment.e2e.spec.ts;
 * aqui, depois de "Continuar", só a chegada a ela e o `sessionStorage`. Cada teste põe o 13 na Pequena no
 * carrinho da conta de uma cliente nova (só compra quem tem conta, D-0036), num contexto
 * novo; o caminho sem conta tem o describe dele. Dados fictícios.
 */
const pagamento = `${base}/checkout/pagamento`

const RIO = { cep: '20040020', masked: '20040-020' }
const SAO_PAULO = { cep: '01310100', masked: '01310-100' }
/** O CEP que o ViaCEP falso não conhece e o Melhor Envio falso cota: a Entrega abre sem a cidade. */
const NO_CITY_CEP = '20010000'
/** O CEP que o ViaCEP falso devolve com a rua e o bairro. */
const STREET_CEP = '22041001'
/** Fora do servidor falso: o Melhor Envio responde erro, e a loja diz "agora não". */
const NO_QUOTE_CEP = '30130000'
/** O ViaCEP falso não conhece e o Melhor Envio falso recusa: "CEP não encontrado". */
const UNKNOWN_CEP = '99999999'
const PAC = 'Correios PAC, 5 a 7 dias úteis, R$ 24,90'
const SEDEX = 'Correios SEDEX, 2 a 3 dias úteis, R$ 39,90'

/**
 * O que o cliente digita na Entrega (o Rio: cidade e UF vêm do CEP). O e-mail não: é o da
 * conta, só leitura (D-0036), e vem do `guideInCartPage`.
 */
const BUYER = {
  name: 'Maria da Silva',
  phone: '11987654321',
  street: 'Avenida Rio Branco',
  number: '156',
  complement: 'Sala 3',
  district: 'Centro',
  recipient: 'Ana Souza',
  reference: 'Perto do metrô',
}

/**
 * Cada campo que o envio preenche e o F5 devolve (o CPF fica à parte: nunca volta; o e-mail é
 * o da conta, já preenchido). `masked`: digitado tecla a tecla (a máscara do `BrField`) e
 * mostrado assim.
 */
const FIELDS: { label: string; value: string; masked?: string }[] = [
  { label: 'Nome completo', value: BUYER.name },
  { label: 'Celular / WhatsApp', value: BUYER.phone, masked: '(11) 98765-4321' },
  { label: 'Rua / Avenida', value: BUYER.street },
  { label: 'Número', value: BUYER.number },
  { label: 'Complemento (opcional)', value: BUYER.complement },
  { label: 'Bairro', value: BUYER.district },
  { label: 'Quem vai receber (opcional)', value: BUYER.recipient },
  { label: 'Ponto de referência (opcional)', value: BUYER.reference },
]

const startedAt = new Date()

test.beforeAll(async ({ request }) => {
  // A 1ª chamada ao Payload neste processo sobe o schema: pode passar de 30 s.
  test.setTimeout(120_000)
  await seedCheckoutCatalog(request)
  // Compila no dev as rotas que só este spec usa: o Pagamento, aonde o "Continuar" leva, e o
  // `POST /carrinho/frete` da cotação (o GET só compila a rota: 405).
  expect(await refreshPage(request, '/checkout/pagamento')).toBe(200)
  expect(await refreshPage(request, '/carrinho/frete')).toBe(405)
})

test.afterAll(async ({ request }) => {
  test.setTimeout(120_000)
  await deleteCheckoutCatalog(request, startedAt)
})

// --- carrinho -------------------------------------------------------------------

/** Marca a opção pelo cartão dela (o rádio fica escondido sob o desenho). */
async function choose(options: Locator, name: string) {
  await options
    .locator('[data-slot="shipping-option"]')
    // O `has` é procurado dentro de cada cartão: começa da página, não do grupo.
    .filter({ has: options.page().getByRole('radio', { name }) })
    .click()
  await expect(options.getByRole('radio', { name })).toBeChecked()
}

/**
 * No `/carrinho`: o Rio calculado e a opção escolhida (vão ao `localStorage['frete']`).
 * Devolve o e-mail da conta.
 */
async function rioInCart(page: Page, option: string): Promise<string> {
  const email = await guideInCartPage(page)
  const calculate = cartSummary(page).getByRole('button', { name: 'Calcular' })
  await expectHydrated(calculate)
  await cartSummary(page).getByRole('textbox', { name: 'Calcular entrega' }).fill(RIO.cep)
  await calculate.click()
  await choose(cartSummary(page).getByRole('radiogroup', { name: 'Opções de entrega' }), option)
  return email!
}

const rioWithPacInCart = (page: Page) => rioInCart(page, PAC)

/** Os pedidos presos que o teste ainda não soltou: o `afterEach` os solta, também quando ele falha. */
const holds = new Set<() => void>()

/**
 * Prende as requisições a `url` com este método até a função devolvida ser chamada. A rota
 * fica até o fim do teste: desfeita no meio, o Playwright daria o pedido preso por tratado.
 */
async function hold(page: Page, url: string | RegExp, method: 'GET' | 'POST') {
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(url, async (route: Route) => {
    if (route.request().method() === method) await released
    await route.continue()
  })
  holds.add(release)
  return release
}

test.afterEach(async ({ page }) => {
  for (const release of holds) release()
  holds.clear()
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

// --- Entrega --------------------------------------------------------------------

/**
 * Anota cada vez que o foco está no `body` ou num controle que saiu da vista (o Chrome só o
 * corrige no desenho seguinte): depois de cada mudança no DOM (o desenho do React já com os
 * efeitos de layout), depois de cada saída de foco e a cada quadro. Devolve a leitura do que
 * foi anotado; comece com o foco num controle.
 */
async function watchBodyFocus(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { __bodyFocus: seen })
    const check = (when: string) => {
      const active = document.activeElement
      if (!active || active === document.body) seen.push(`${when}: body`)
      else if (!active.checkVisibility()) seen.push(`${when}: ${active.tagName} escondido`)
    }
    new MutationObserver(() => check('dom')).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
    })
    document.addEventListener('focusout', () => queueMicrotask(() => check('focusout')), true)
    const frame = () => {
      check('quadro')
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  })
  return () => page.evaluate(() => (window as unknown as { __bodyFocus: string[] }).__bodyFocus)
}

const form = (page: Page) => page.locator('main form')
/** Só o campo à vista: com o endereço escondido ele não é achado (e o `toHaveValue` falha). */
const field = (page: Page, name: string) => form(page).getByRole('textbox', { name, exact: true })
/** A UF: o campo só de leitura que o CEP trouxe, ou a lista, quando ele veio sem a cidade. */
const ufField = (page: Page) => form(page).getByLabel('UF', { exact: true })
const ufSelect = (page: Page) => form(page).getByRole('combobox', { name: 'UF', exact: true })
/** O CEP grande sai da tela (com o valor) quando o endereço aparece: achado também escondido. */
const cepField = (page: Page) =>
  form(page).getByRole('textbox', { name: 'Comece pelo CEP', exact: true, includeHidden: true })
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
/** O topo do rodapé na página (com a rolagem), em px, com as fontes já carregadas. */
const footerTop = (page: Page) =>
  page.getByRole('contentinfo').evaluate(async (footer) => {
    await document.fonts.ready
    return footer.getBoundingClientRect().top + window.scrollY
  })

/** Os blocos que entram quando a tela fica pronta (`ck-rise`): os 3 cartões e, por último, o resumo. */
const entering = (page: Page) => [
  ...['Identificação', 'Endereço de entrega', 'Forma de envio'].map((name) =>
    form(page).getByRole('region', { name, exact: true }),
  ),
  cartSummary(page),
]

/** A animação do bloco: a dele ou a do 1º ancestral que anima (até o `main`), em ms. */
const entryOf = (block: Locator) =>
  block.evaluate((el) => {
    const ms = (time: string) => parseFloat(time) * 1000
    for (
      let node: Element | null = el;
      node && node.tagName !== 'MAIN';
      node = node.parentElement
    ) {
      const { animationName, animationDuration, animationDelay } = getComputedStyle(node)
      if (animationName !== 'none') {
        return { name: animationName, duration: ms(animationDuration), delay: ms(animationDelay) }
      }
    }
    return { name: 'none', duration: 0, delay: 0 }
  })

/**
 * As animações em curso no resumo ou acima dele (até o `main`), dois quadros depois de
 * a janela mudar: o nome e o tempo de cada uma. Vazio = o resumo está parado no lugar.
 */
const summaryEntering = (page: Page) =>
  cartSummary(page).evaluate(
    (el) =>
      new Promise<string[]>((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const running: string[] = []
            for (
              let node: Element | null = el;
              node && node.tagName !== 'MAIN';
              node = node.parentElement
            ) {
              for (const animation of node.getAnimations()) {
                if (animation.playState === 'running') {
                  running.push(
                    `${(animation as CSSAnimation).animationName} t=${Math.round(Number(animation.currentTime))}`,
                  )
                }
              }
            }
            resolve(running)
          }),
        ),
      ),
  )

/** O Rio na tela: a linha do lugar com o CEP, PAC e SEDEX do servidor falso. */
async function expectRioAddress(page: Page) {
  await expect(cepPlace(page)).toBeVisible()
  await expect(cepPlace(page).locator('p')).toHaveText(`Rio de Janeiro — RJ · CEP ${RIO.masked}`)
  await expect(cepField(page)).toBeHidden()
  await expect(cepField(page)).toHaveValue(RIO.masked)
  await expect(field(page, 'Cidade')).toHaveValue('Rio de Janeiro')
  await expect(ufField(page)).toHaveValue('RJ')
  // A cidade e a UF são as do CEP: só de leitura.
  await expect(field(page, 'Cidade')).not.toBeEditable()
  await expect(ufField(page)).not.toBeEditable()
  await expect(deliveryOptions(page).getByRole('radio')).toHaveCount(2)
  await expect(deliveryOption(page, PAC)).toBeAttached()
  await expect(deliveryOption(page, SEDEX)).toBeAttached()
}

/** Digita como a pessoa (a máscara do `BrField` recebe tecla a tecla). */
async function typeInto(page: Page, name: string, value: string) {
  await field(page, name).click()
  await field(page, name).pressSequentially(value)
}

/** Com o Rio na tela: preenche tudo (menos o campo `skip`) e marca a opção (o PAC já vem do carrinho). */
async function fillValidDelivery(page: Page, { option = PAC, skip = '' } = {}) {
  for (const { label, value, masked } of FIELDS) {
    if (label === skip) continue
    if (masked) await typeInto(page, label, value)
    else await field(page, label).fill(value)
  }
  await typeInto(page, 'CPF', BUYER_CPF)
  await choose(deliveryOptions(page), option)
}

/** Com o Rio na tela: preenche tudo, marca a opção e clica "Continuar". */
async function submitValidDelivery(page: Page, option = PAC) {
  await fillValidDelivery(page, { option })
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

/**
 * O que o preenchimento do navegador escreve (dados fictícios). O e-mail não: o da conta é só
 * leitura, e o navegador não preenche campo só leitura.
 */
const AUTOFILL = {
  name: 'Joana Souza',
  // o campo com máscara (`BrField`) recebe os números e mostra mascarado
  'tel-national': '21912345678',
}
const AUTOFILL_PHONE = '(21) 91234-5678'

/**
 * O preenchimento do navegador no instante mais cedo possível: assim que o campo entra no
 * DOM (pelo `autocomplete`), o valor e os eventos `input` e `change`, como o Chrome faz.
 * Vale para todo documento aberto depois desta chamada. Medido em 07/12/2026: os dados salvos
 * já entraram quando ele chega (o formulário só monta depois de lê-los); o teste pega quem
 * escrever nos campos depois (o caso de os dados chegarem depois é o do teste int).
 */
async function autofillOnAppear(page: Page, values: Record<string, string>) {
  await page.addInitScript((fill) => {
    // Uma vez por campo, como o navegador: o campo montado de novo volta vazio (a perda aparece).
    const done = new Set<string>()
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    const apply = () => {
      for (const [token, value] of Object.entries(fill)) {
        const input = document.querySelector<HTMLInputElement>(`input[autocomplete="${token}"]`)
        if (!input || done.has(token)) continue
        done.add(token)
        setValue.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.dispatchEvent(new Event('change', { bubbles: true }))
      }
    }
    new MutationObserver(apply).observe(document, { subtree: true, childList: true })
  }, values)
}

/** Tudo o que está no `sessionStorage` e no `localStorage`, em texto. */
const allStorage = (page: Page) =>
  page.evaluate(() =>
    [sessionStorage, localStorage]
      .flatMap((storage) => Object.entries(storage).map(([key, value]) => `${key}=${value}`))
      .join('\n'),
  )

/** Com o Rio e o PAC do carrinho: a Entrega aberta e pronta, com o frete do carrinho. */
async function openRioDelivery(page: Page) {
  await page.goto(entrega)
  await expectDeliveryReady(page)
  await expectRioAddress(page)
  await expect(deliveryOption(page, PAC)).toBeChecked()
  await expect(summaryShipping(page)).toHaveText('EntregaCorreios PAC R$ 24,90')
}

/**
 * O CLS do documento atual dentro do limite, pelo observador do `test:perf`
 * (tests/helpers/slowPhone.ts: desde o início do documento, sem o deslocamento logo
 * depois de uma entrada do usuário), depois de a tela pintar. Exige
 * `page.addInitScript(installObservers)` antes da navegação. Cada deslocamento vai à
 * mensagem e ao relatório.
 */
async function expectClsWithinBudget(page: Page, label: string) {
  await settle(page)
  const { cls, shifts } = await measures(page)
  test.info().annotations.push({ type: label, description: JSON.stringify({ cls, shifts }) })
  expect(cls, shifts.join('\n')).toBeLessThanOrEqual(0.1)
}

/**
 * Só compra quem tem conta (D-0036, passo 3.6.3): sem login, a Entrega mostra o bloco da
 * conta no lugar do formulário. Entrar (ou criar a conta pelo código) junta o carrinho do
 * aparelho à conta e abre a Entrega de novo, com o e-mail da conta, fixo.
 */
test.describe('Entrega sem conta: o bloco da conta', () => {
  const gate = (page: Page) => page.locator('[data-slot="account-gate"]')

  /** Convidado, com o 13 na Pequena, na Entrega: o bloco da conta, sem o formulário. */
  async function guestAtDelivery(page: Page) {
    await guideInCartPage(page, { guest: true })
    const finish = cartSummary(page).getByRole('link', { name: 'Finalizar compra' })
    await expectHydrated(finish)
    await finish.click()
    await expect(page).toHaveURL(entrega)
    await expect(gate(page).getByRole('heading', { level: 2, name: 'Entrar' })).toBeVisible()
    await expect(gate(page)).toContainText(
      'Para finalizar a compra, entre na sua conta ou crie uma. Seu carrinho continua o mesmo.',
    )
    await expect(page.getByRole('button', { name: 'Continuar para o pagamento' })).toHaveCount(0)
    // o resumo, com o carrinho do aparelho
    await expect(cartSummary(page)).toContainText('R$ 32,90')
  }

  /** A Entrega aberta de novo com a conta: o formulário, o e-mail da conta fixo e o carrinho. */
  async function expectDeliveryWithAccount(page: Page, email: string) {
    await expectDeliveryReady(page)
    await expect(gate(page)).toHaveCount(0)
    await expect(field(page, 'E-mail')).toHaveValue(email)
    await expect(field(page, 'E-mail')).toHaveAttribute('readonly', '')
    await expect(cartSummary(page)).toContainText('R$ 32,90')
  }

  /** Quantas páginas o "voltar" anda até a que estava aberta com `length` no histórico. */
  const stepsBack = (page: Page, length: number) =>
    page.evaluate((then) => history.length - then, length)

  /** Uma conta nova (com `name`, a que deu o nome no cadastro) entra pelo bloco da conta. Devolve o e-mail dela. */
  async function signInAtGate(page: Page, name?: string): Promise<string> {
    const { email, password } = await newCustomer(name)
    await gate(page).getByLabel('E-mail', { exact: true }).fill(email)
    await gate(page).getByLabel('Senha', { exact: true }).fill(password)
    await gate(page).getByRole('button', { name: 'Entrar', exact: true }).click()
    return email
  }

  test('entrar: o carrinho vai para a conta e a Entrega segue com o e-mail dela', async ({
    page,
  }) => {
    await guestAtDelivery(page)
    await expectDeliveryWithAccount(page, await signInAtGate(page))
    // A conta sem nome (a criada no painel): o campo abre vazio.
    await expect(field(page, 'Nome completo')).toHaveValue('')
  })

  test('entrar com a conta que deu o nome no cadastro: a Identificação abre com ele, aberto para trocar', async ({
    page,
  }) => {
    await guestAtDelivery(page)
    await expectDeliveryWithAccount(page, await signInAtGate(page, 'Cliente do Teste'))
    const name = field(page, 'Nome completo')
    await expect(name).toHaveValue('Cliente do Teste')
    await expect(name).toBeEditable()
    await name.fill(BUYER.name)
    await expect(name).toHaveValue(BUYER.name)
  })

  test('a sessão vence sem o "Sair" e outra conta entra: a Entrega abre sem nada da anterior', async ({
    page,
  }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await submitValidDelivery(page)
    const before = await page.evaluate(() => history.length)
    await page.context().clearCookies()
    // O carrinho era da conta: sem a sessão, a loja descarta a chave dele nesta carga. No dev, a
    // tela que a viu ao montar espera por ela (`useCartState`): o "Adicionar" vai na seguinte.
    await page.goto(base)
    await expect.poll(() => page.evaluate(() => localStorage.getItem('cart'))).toBeNull()

    await guestAtDelivery(page)
    // Sem conta, os dados ficam na aba (a mesma conta que voltasse os teria), fora da tela.
    expect(await allStorage(page)).toContain(BUYER.street)
    await expectDeliveryWithAccount(page, await signInAtGate(page))
    for (const label of ['Nome completo', 'Celular / WhatsApp', 'Comece pelo CEP']) {
      await expect(field(page, label), label).toHaveValue('')
    }
    // Sem CEP, o endereço fica escondido.
    await expect(field(page, 'Rua / Avenida')).toHaveCount(0)
    const kept = await allStorage(page)
    for (const value of [BUYER.name, BUYER.phone, BUYER.street, RIO.cep]) {
      expect(kept).not.toContain(value)
    }

    // O "voltar" do navegador até o Pagamento que a outra conta deixou: leva à Entrega, vazia.
    await page.evaluate((back) => history.go(-back), await stepsBack(page, before))
    await expectDeliveryReady(page)
    await expect(field(page, 'Nome completo')).toHaveValue('')
    await expect(page.getByText(BUYER.street)).toHaveCount(0)
  })

  test('criar conta pelo código: o carrinho vai para a conta nova e a Entrega segue', async ({
    page,
  }) => {
    // O anti-robô do cadastro: o Turnstile falso (nada vai à rede da Cloudflare pela tela).
    await fakeTurnstile(page)
    await guestAtDelivery(page)
    await gate(page).getByRole('button', { name: 'Criar conta', exact: true }).click()
    await expect(gate(page).getByRole('heading', { level: 2, name: 'Criar conta' })).toBeFocused()
    const email = `e2e-checkout-cadastro-${Date.now()}@example.com`
    await gate(page).getByLabel('Nome completo').fill('Cliente do e2e')
    await gate(page).getByLabel('E-mail', { exact: true }).fill(email)
    await gate(page).getByLabel('Senha', { exact: true }).fill('senha-do-e2e-do-checkout')
    await gate(page).getByRole('button', { name: 'Criar conta', exact: true }).click()
    // O código vai por e-mail; aqui, um código conhecido no lugar do que o cadastro gravou.
    await expect(gate(page).getByRole('heading', { name: 'Confirme o seu e-mail' })).toBeFocused()
    const code = await knownSignupCode(email)
    await gate(page).getByLabel('Código', { exact: true }).fill(code)
    await gate(page).getByRole('button', { name: 'Confirmar e entrar' }).click()
    await expectDeliveryWithAccount(page, email)
  })

  test('axe, toque de 44 px e sem rolagem lateral em cada vista (1440 e 320 px)', async ({
    page,
  }) => {
    // As vistas de criar conta e de esqueci a senha carregam o anti-robô: o falso, sem rede de fora.
    await fakeTurnstile(page)
    await guestAtDelivery(page)
    for (const link of [null, 'Criar conta', 'Entrar', 'Esqueci minha senha']) {
      if (link) {
        await gate(page).getByRole('button', { name: link, exact: true }).click()
        await expect(gate(page).getByRole('heading', { level: 2 })).toBeFocused()
      }
      await page.setViewportSize({ width: 1440, height: 900 })
      await expectNoAxeViolations(page)
      await page.setViewportSize({ width: 320, height: 800 })
      await expectNoAxeViolations(page)
      expect(await smallTouchTargets(page)).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      )
    }
  })
})

test.describe('Entrega do checkout', () => {
  test('o CEP e o frete do carrinho chegam à Entrega cotados', async ({ page }) => {
    // O SEDEX, não a 1ª opção (o PAC): marcar sempre a 1ª não passa.
    await rioInCart(page, SEDEX)
    // As cotações pedidas já na Entrega (as do carrinho ficam de fora).
    const quotes: Request[] = []
    page.on('request', (request) => {
      if (
        request.url() === `${base}/carrinho/frete` &&
        request.method() === 'POST' &&
        page.url() === entrega
      ) {
        quotes.push(request)
      }
    })
    await cartToDelivery(page)

    await expectRioAddress(page)
    expect(quotes.map((request) => request.postDataJSON())).toContainEqual(
      expect.objectContaining({ cep: RIO.cep }),
    )
    const answered = await Promise.all(quotes.map((request) => request.response()))
    expect(answered.map((response) => response?.status())).toContain(200)
    await expect(deliveryOption(page, SEDEX)).toBeChecked()
    await expect(deliveryOption(page, PAC)).not.toBeChecked()
    await expect(summaryShipping(page)).toHaveText('EntregaCorreios SEDEX R$ 39,90')
  })

  test('enviar vazio: resumo de erros com foco e um link para cada campo', async ({ page }) => {
    await openDelivery(page)
    await expect(cepField(page)).toBeVisible()
    await expect(cepField(page)).toHaveValue('')
    await continueButton(page).click()

    await expect(errorSummary(page)).toBeFocused()
    // Na ordem da tela; o endereço segue escondido (sem CEP), fora do resumo. O e-mail é o da
    // conta, já preenchido: não entra.
    const fields = ['Nome completo', 'Celular / WhatsApp', 'CPF', 'Comece pelo CEP']
    const links = errorSummary(page).getByRole('link')
    await expect(links).toHaveCount(fields.length)
    for (const [index, name] of fields.entries()) {
      await links.nth(index).click()
      await expect(field(page, name)).toBeFocused()
    }
  })

  test('envio válido vai ao Pagamento e grava tudo menos o CPF', async ({ page }) => {
    const email = await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await submitValidDelivery(page)

    const stored = await page.evaluate(() => sessionStorage.getItem('checkout'))
    expect(JSON.parse(stored ?? 'null')).toEqual({
      version: 3,
      account: expect.any(Number),
      email,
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
      // O prazo do PAC na tela (5 a 7 dias úteis) e o dia de chegada da cotação.
      shipping: {
        service: 'pac',
        seenCents: 2490,
        minDays: 5,
        maxDays: 7,
        chegaAte: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      },
      // A marca do total dos produtos não confirmado: a Entrega nunca a põe.
      productsConfirm: null,
    })
    const storage = await allStorage(page)
    expect(storage).not.toContain(BUYER_CPF)
    expect(storage).not.toContain('123.456.789-09')
  })

  test('o foco vai ao h1 ao chegar do carrinho e no "Continuar"; no F5 fica onde está', async ({
    page,
  }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    const heading = page.getByRole('heading', { level: 1, name: 'Entrega' })
    await expect(heading).toHaveAttribute('tabindex', '-1')
    await expect(heading).toBeFocused()

    // F5: a carga nova do documento não mexe no foco.
    await page.reload()
    await expectDeliveryReady(page)
    await expect(heading).not.toBeFocused()
    // Sair e voltar por dentro do site, com o documento carregado na própria Entrega.
    await page
      .getByRole('navigation', { name: 'Etapas da compra' })
      .getByRole('link', { name: 'Carrinho' })
      .click()
    await expect(page).toHaveURL(`${base}/carrinho`)
    await cartToDelivery(page)
    await expect(heading).toBeFocused()

    await expectRioAddress(page)
    await submitValidDelivery(page)
    await expect(page.getByRole('heading', { level: 1, name: 'Pagamento' })).toBeFocused()
  })

  test('sem JavaScript: o aviso, sem esqueleto; axe, toque e largura (1440 e 320 px)', async ({
    browser,
  }) => {
    await expectCheckoutWithoutScripts(browser, '/checkout/entrega', {
      title: 'Entrega',
      skeletonSlot: 'delivery-skeleton',
    })
  })

  test('F5 depois do envio: tudo volta preenchido, menos o CPF', async ({ page }) => {
    const email = await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    // O SEDEX, não o PAC do carrinho: o que volta marcado é o frete salvo na Entrega.
    await submitValidDelivery(page, SEDEX)

    await page.goto(entrega)
    await expectDeliveryReady(page)
    await expectRioAddress(page)
    for (const { label, value, masked } of FIELDS) {
      await expect(field(page, label), label).toHaveValue(masked ?? value)
    }
    await expect(field(page, 'E-mail')).toHaveValue(email)
    await expect(field(page, 'CPF')).toHaveValue('')
    await expect(deliveryOption(page, SEDEX)).toBeChecked()
    await expect(summaryShipping(page)).toHaveText('EntregaCorreios SEDEX R$ 39,90')
  })

  test('preenchimento do navegador logo que o campo aparece, vindo do carrinho: nada se perde, e só o rascunho da aba o guarda', async ({
    page,
  }) => {
    await autofillOnAppear(page, AUTOFILL)
    const email = await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await waitForFiniteAnimations(page)
    await expect(field(page, 'Nome completo')).toHaveValue(AUTOFILL.name)
    await expect(field(page, 'E-mail')).toHaveValue(email)
    await expect(field(page, 'Celular / WhatsApp')).toHaveValue(AUTOFILL_PHONE)
    // O rascunho da Entrega, na aba, guarda o que foi preenchido (auditoria 2.8); fora dele (o
    // `localStorage`, o estado do checkout), nada.
    const outsideDraft = (await allStorage(page))
      .split('\n')
      .filter((entry) => !entry.startsWith('checkout_entrega='))
      .join('\n')
    expect(outsideDraft).not.toContain('Joana')
    expect(outsideDraft).not.toContain(AUTOFILL['tel-national'])
  })

  test('preenchimento do navegador logo que o campo aparece, no F5 com dados salvos: fica o do navegador', async ({
    page,
  }) => {
    const email = await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await submitValidDelivery(page)
    await autofillOnAppear(page, AUTOFILL)
    await page.goto(entrega)
    await expectDeliveryReady(page)
    await expectRioAddress(page)
    await waitForFiniteAnimations(page)
    await expect(field(page, 'Nome completo')).toHaveValue(AUTOFILL.name)
    await expect(field(page, 'E-mail')).toHaveValue(email)
    await expect(field(page, 'Celular / WhatsApp')).toHaveValue(AUTOFILL_PHONE)
  })

  test('carrinho vazio: a Entrega leva ao /carrinho', async ({ page }) => {
    await page.goto(entrega)
    await expect(page).toHaveURL(`${base}/carrinho`)
  })

  test('o foco nunca cai no body: CEP digitado e "Trocar CEP"', async ({ page }) => {
    await openDelivery(page)
    await field(page, 'Comece pelo CEP').click()
    // O caminho todo, não só o fim: nenhum quadro nem desenho com o foco no `body`.
    const bodyFocus = await watchBodyFocus(page)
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

    // (c) O mesmo CEP colado por cima do selecionado (o valor não muda): o endereço volta e o
    // foco vai a ele, de novo no 1º campo vazio.
    await page.keyboard.insertText(RIO.masked)
    await expect(cepPlace(page)).toBeVisible()
    await expect(cepField(page)).toBeHidden()
    await expect(field(page, 'Rua / Avenida')).toBeFocused()
    expect(await bodyFocus()).toEqual([])
  })

  // O erro do blur muda a altura da tela. Se o campo perdesse o foco quando o botão é apertado,
  // o "Continuar" sairia de baixo do ponteiro antes de soltar (medido em 05/12/2026, em 1280 px:
  // o botão desce 26 px e o clique cai no formulário, sem envio). `delay`: o apertar de uma pessoa.
  test('clicar em "Continuar" logo depois de apagar um campo, com o cursor ainda nele, envia o formulário', async ({
    page,
  }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await fillValidDelivery(page)
    await field(page, 'Nome completo').fill('')
    await expect(field(page, 'Nome completo')).toBeFocused()
    await continueButton(page).click({ delay: 100 })

    await expect(errorSummary(page)).toBeFocused()
    await expect(errorSummary(page).getByRole('link')).toHaveText(['Digite seu nome e sobrenome.'])
    expect(page.url()).toBe(entrega)
  })

  // O outro lado: o blur que TIRA um erro (o resumo encolhe). Entre apertar e soltar nada muda:
  // o foco segue no campo e o resumo segue na tela; o envio é que confere o campo.
  test('clicar em "Continuar" logo depois de corrigir um campo, com o cursor ainda nele: nada se move ao apertar e o envio passa', async ({
    page,
  }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await fillValidDelivery(page, { skip: 'Nome completo' })
    await continueButton(page).click()
    await expect(errorSummary(page).getByRole('link')).toHaveText(['Digite seu nome e sobrenome.'])
    await field(page, 'Nome completo').fill(BUYER.name)
    await expect(field(page, 'Nome completo')).toBeFocused()

    await continueButton(page).hover()
    await page.mouse.down()
    await expect(field(page, 'Nome completo')).toBeFocused()
    await expect(errorSummary(page)).toBeVisible()
    await page.mouse.up()
    await expect(page).toHaveURL(pagamento)
  })

  // G10c: a mesma perda de clique nos outros controles pequenos do formulário, medida no
  // Chrome (o erro do blur desce o controle 26 px entre apertar e soltar, em 1280 e em 320 px).
  // O cartão da opção de envio e a caixa "Sem número" aguentam (o alvo é alto).
  test('clicar em "Trocar CEP" logo depois de apagar um campo, com o cursor ainda nele, troca o CEP', async ({
    page,
  }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await fillValidDelivery(page)
    await field(page, 'Nome completo').fill('')
    await expect(field(page, 'Nome completo')).toBeFocused()
    // Apertar não tira o foco do campo (nada se move); soltar é o clique.
    await changeCep(page).hover()
    await page.mouse.down()
    await expect(field(page, 'Nome completo')).toBeFocused()
    await page.mouse.up()

    await expect(cepField(page)).toBeVisible()
    await expect(cepField(page)).toBeFocused()
    // O campo que ficou vazio é conferido quando o foco sai dele (o "Trocar CEP" o leva ao CEP).
    await expect(field(page, 'Nome completo')).toHaveAttribute('aria-invalid', 'true')
  })

  test('clicar em "Voltar ao carrinho" logo depois de apagar um campo, com o cursor ainda nele, volta ao carrinho', async ({
    page,
  }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await fillValidDelivery(page)
    await field(page, 'Bairro').fill('')
    await expect(field(page, 'Bairro')).toBeFocused()
    await form(page).getByRole('link', { name: 'Voltar ao carrinho' }).hover()
    await page.mouse.down()
    await expect(field(page, 'Bairro')).toBeFocused()
    await page.mouse.up()

    await expect(page).toHaveURL(`${base}/carrinho`)
  })

  // G10c (revisão): com o ponteiro, o apertar não leva o foco à caixa; a caixa desliga o
  // Número, e o foco que estava nele iria ao `body`.
  test('marcar "Sem número" com o ponteiro, com o cursor no Número: o foco vai à caixa, nunca ao body', async ({
    page,
  }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await field(page, 'Número').click()
    await expect(field(page, 'Número')).toBeFocused()
    const noNumber = form(page).getByRole('checkbox', { name: 'Sem número' })
    await noNumber.click()

    await expect(noNumber).toBeChecked()
    const number = form(page).getByRole('textbox', { name: 'Número', exact: true })
    await expect(number).toBeDisabled()
    await expect(noNumber).toBeFocused()
    // O Número perdeu o foco vazio, mas a caixa o preencheu: nenhum erro fica preso nele.
    await expect(number).toHaveValue('S/N')
    await expect(number).not.toHaveAttribute('aria-invalid', 'true')
    await expect(form(page).getByText('Digite o número ou marque "Sem número".')).toHaveCount(0)
  })

  // "Continuar" com a cotação ainda rodando e os campos certos: o envio espera a resposta, sem
  // acusar a escolha, e sai sozinho quando ela chega com o serviço marcado.
  test('envio durante a consulta, com os campos certos: o botão espera ("Enviando…") e a cotação que chega leva ao Pagamento', async ({
    page,
  }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await submitValidDelivery(page)
    // "Alterar": a Entrega volta preenchida (o CPF em memória), com a cotação presa.
    const release = await hold(page, `${base}/carrinho/frete`, 'POST')
    await page.getByRole('link', { name: 'Alterar entrega' }).click()
    await expect(page).toHaveURL(entrega)
    await expect(field(page, 'CPF')).not.toHaveValue('')
    await expect(deliveryOptions(page)).toHaveCount(0)
    await continueButton(page).click()

    const submit = form(page).locator('button[type="submit"]')
    await expect(submit).toHaveAttribute('aria-busy', 'true')
    // o nome fica no botão, invisível, para a largura não mudar: quem lê é o "Enviando…"
    await expect(submit.getByText('Enviando…')).toBeVisible()
    await expect(errorSummary(page)).toHaveCount(0)
    await expect(form(page).getByText('Escolha uma forma de envio.')).toHaveCount(0)
    expect(page.url()).toBe(entrega)

    // A cotação chega com o PAC salvo: o envio sai sozinho.
    release()
    await expect(page).toHaveURL(pagamento)
  })

  test('envio durante a consulta com um campo errado: o erro do campo aparece na hora, sem acusar a escolha, e o resumo fica com o foco quando a cotação chega', async ({
    page,
  }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await submitValidDelivery(page)
    const release = await hold(page, `${base}/carrinho/frete`, 'POST')
    await page.getByRole('link', { name: 'Alterar entrega' }).click()
    await expect(page).toHaveURL(entrega)
    await expect(field(page, 'CPF')).not.toHaveValue('')
    await field(page, 'Nome completo').fill('')
    await continueButton(page).click()

    const links = errorSummary(page).getByRole('link')
    await expect(links).toHaveText(['Digite seu nome e sobrenome.'])
    await expect(errorSummary(page)).toBeFocused()
    release()
    await expect(deliveryOption(page, PAC)).toBeChecked()
    await expect(links).toHaveText(['Digite seu nome e sobrenome.'])
    await expect(errorSummary(page)).toBeFocused()
    expect(page.url()).toBe(entrega)
  })

  test('o CEP que traz a rua e o bairro: os dois chegam preenchidos, e o foco vai ao Número', async ({
    page,
  }) => {
    await openDelivery(page)
    await typeInto(page, 'Comece pelo CEP', STREET_CEP)
    await expect(cepPlace(page)).toBeVisible()
    await expect(field(page, 'Rua / Avenida')).toHaveValue('Avenida Atlântica')
    await expect(field(page, 'Bairro')).toHaveValue('Copacabana')
    await expect(field(page, 'Cidade')).toHaveValue('Rio de Janeiro')
    await expect(ufField(page)).toHaveValue('RJ')
    // O CEP saiu da tela com o foco nele: o 1º campo vazio do endereço é o Número.
    await expect(field(page, 'Número')).toBeFocused()
    await expect(deliveryOptions(page).getByRole('radio')).toHaveCount(2)
  })

  test('outro CEP troca rua, bairro, cidade, UF e o frete; número e complemento ficam', async ({
    page,
  }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await switchRioToSaoPaulo(page)

    // À vista antes do texto: o `toHaveText` também lê a linha escondida.
    await expect(cepPlace(page)).toBeVisible()
    await expect(cepPlace(page).locator('p')).toHaveText(`São Paulo — SP · CEP ${SAO_PAULO.masked}`)
    await expect(field(page, 'Rua / Avenida')).toHaveValue('')
    await expect(field(page, 'Bairro')).toHaveValue('')
    await expect(field(page, 'Cidade')).toHaveValue('São Paulo')
    await expect(ufField(page)).toHaveValue('SP')
    await expect(deliveryOption(page, PAC)).toHaveCount(0)
    await expect(field(page, 'Número')).toHaveValue(BUYER.number)
    await expect(field(page, 'Complemento (opcional)')).toHaveValue(BUYER.complement)
  })

  test('CLS ≤ 0,1 ao abrir a Entrega', async ({ page }) => {
    await rioWithPacInCart(page)
    await page.addInitScript(installObservers)
    // Do esqueleto (HTML do servidor) até a tela pronta, com o frete do carrinho.
    await openRioDelivery(page)
    await expectClsWithinBudget(page, 'CLS ao abrir')
  })

  test('CLS ≤ 0,1 no F5 depois do envio', async ({ page }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await submitValidDelivery(page)
    await page.addInitScript(installObservers)
    // Tudo volta do `sessionStorage`.
    await openRioDelivery(page)
    await expect(field(page, 'Rua / Avenida')).toHaveValue(BUYER.street)
    await expectClsWithinBudget(page, 'CLS no F5')
  })

  test('em 1440 px a altura do resumo não muda quando o frete chega', async ({ page }) => {
    await rioWithPacInCart(page)
    // A cotação da Entrega fica presa até o resumo ser medido sem frete.
    const release = await hold(page, `${base}/carrinho/frete`, 'POST')
    await page.goto(entrega)
    await expectDeliveryReady(page)
    await expect(page.locator('[data-slot="shipping-skeleton"]')).toBeVisible()
    await expect(summaryShipping(page)).toHaveText('EntregaA escolher')
    // Medido depois da entrada do resumo: no meio dela o `transform` muda as casas decimais.
    await waitForFiniteAnimations(page)
    const before = (await cartSummary(page).boundingBox())!.height

    release()
    await expect(deliveryOption(page, PAC)).toBeChecked()
    await expect(summaryShipping(page)).toHaveText('EntregaCorreios PAC R$ 24,90')
    await waitForFiniteAnimations(page)
    const after = (await cartSummary(page).boundingBox())!.height
    expect(after).toBe(before)
  })

  // G10b: em tela baixa o resumo rola por dentro (Layout 5); a linha dourada é do cartão, não
  // do conteúdo que rola.
  test('em tela baixa o resumo rola por dentro e a linha dourada fica no topo do cartão', async ({
    page,
  }) => {
    await rioWithPacInCart(page)
    await page.goto(entrega)
    await expectDeliveryReady(page)
    // Só agora: o caminho pelo carrinho repõe o tamanho da janela.
    await page.setViewportSize({ width: 1280, height: 320 })
    await expect(summaryShipping(page)).toHaveText('EntregaCorreios PAC R$ 24,90')
    await waitForFiniteAnimations(page)

    const summary = cartSummary(page)
    const box = (await summary.boundingBox())!
    // A faixa de 3 px logo abaixo da borda de cima, longe dos cantos redondos e da barra de rolagem.
    const strip = (down: number) =>
      page.screenshot({
        clip: { x: box.x + 32, y: box.y + 1 + down, width: box.width - 64, height: 3 },
      })
    const line = await strip(0)
    // É a linha dourada mesmo: o fundo liso do cartão, logo abaixo, é outro desenho.
    expect(line.equals(await strip(8))).toBe(false)

    // `to`: 'thumb' põe a miniatura da linha do pedido debaixo da faixa; 'end' rola até o fim.
    const scrollInside = (to: 'thumb' | 'end') =>
      summary.evaluate((aside, target) => {
        const scroller =
          [aside, ...aside.querySelectorAll('*')].find(
            (node) => node.scrollHeight > node.clientHeight + 1,
          ) ?? aside
        const thumb = aside.querySelector('[data-slot="checkout-summary-thumb"]')!
        scroller.scrollTop =
          target === 'end'
            ? scroller.scrollHeight
            : thumb.getBoundingClientRect().top - aside.getBoundingClientRect().top + 10
        return scroller.scrollTop
      }, to)
    // A miniatura (posicionada) passa por baixo da linha, não por cima dela.
    expect(await scrollInside('thumb')).toBeGreaterThan(20)
    expect((await strip(0)).equals(line)).toBe(true)
    expect(await scrollInside('end')).toBeGreaterThan(20)
    expect((await strip(0)).equals(line)).toBe(true)
  })

  // G10b: abaixo de lg com mouse (janela estreita, tablet), o botão que abre o resumo responde
  // ao ponteiro como os outros botões de superfície clara (Componentes 14: hover se prova aqui).
  test('abaixo de lg, o botão do resumo muda de fundo com o ponteiro em cima', async ({ page }) => {
    // A Entrega abre pelo resumo do carrinho, que só tem o "Finalizar compra" a partir de lg.
    await openDelivery(page)
    await page.setViewportSize({ width: 800, height: 900 })
    const toggle = page.getByRole('button', { name: /^Resumo do pedido/ })
    await expectHydrated(toggle)
    await page.mouse.move(0, 0)
    await waitForFiniteAnimations(page)
    const idle = await toggle.evaluate((button) => getComputedStyle(button).backgroundColor)

    await toggle.hover()
    await expect(toggle).not.toHaveCSS('background-color', idle)
    await waitForFiniteAnimations(page)
    // O fundo do hover é o token da superfície elevada (o do botão `secondary`).
    const elevated = await page.evaluate(() => {
      const probe = document.createElement('div')
      probe.style.backgroundColor = 'var(--color-superficie-elevada)'
      document.body.append(probe)
      const color = getComputedStyle(probe).backgroundColor
      probe.remove()
      return color
    })
    await expect(toggle).toHaveCSS('background-color', elevated)

    // Aberto, o realce é uma faixa reta em cima do painel: sem cantos redondos no meio do cartão.
    await expect(toggle).not.toHaveCSS('border-bottom-left-radius', '0px')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(toggle).toHaveCSS('border-bottom-left-radius', '0px')
    await expect(toggle).toHaveCSS('border-bottom-right-radius', '0px')
  })

  // G10c: em tela baixa o resumo pronto para na altura da janela e rola por dentro; o esqueleto
  // dele tem o mesmo teto (corta em vez de rolar), senão o cartão encolhe quando o carrinho chega.
  test('em tela baixa o esqueleto do resumo tem a altura do resumo pronto', async ({ page }) => {
    await guideInCartPage(page)
    const release = await hold(page, CART_READ, 'GET')
    await page.goto(entrega)
    await page.setViewportSize({ width: 1280, height: 320 })
    const skeleton = page.locator('[data-slot="delivery-skeleton"]')
    await expect(skeleton).toBeVisible()
    const loading = await skeleton
      .locator('[data-slot="summary-skeleton"]')
      .evaluate((box) => box.getBoundingClientRect().height)
    await expect(skeleton).toBeVisible()

    release()
    await expectDeliveryReady(page)
    await waitForFiniteAnimations(page)
    const ready = (await cartSummary(page).boundingBox())!.height
    expect(ready).toBe(320 - 40)
    expect(loading).toBe(ready)
  })

  // G10c: no checkout o cabeçalho não fica preso, mas a reserva de rolagem da loja (`html`,
  // `scroll-padding-top`) continua valendo de propósito: o salto por `#campo` (o link do resumo
  // de erros para um campo que não aceita o foco) para com o rótulo do campo à vista, não com o
  // campo rente ao topo. No foco por script o Chrome centraliza o campo: ali a reserva não pesa.
  test('o salto por "#campo" para um campo acima da tela deixa o rótulo dele à vista', async ({
    page,
  }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    await page.setViewportSize({ width: 1280, height: 500 })
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const email = field(page, 'E-mail')
    await expect(email).not.toBeInViewport()

    const id = await email.getAttribute('id')
    await page.evaluate((hash) => {
      location.hash = hash
    }, id!)
    await expect(form(page).locator(`label[for="${id}"]`)).toBeInViewport({ ratio: 1 })
    await expect(email).toBeInViewport({ ratio: 1 })
  })

  for (const [width, height] of [
    [1440, 900],
    [320, 800],
  ]) {
    test(`o esqueleto reserva a altura da Entrega sem endereço (${width} px)`, async ({ page }) => {
      await guideInCartPage(page)
      await page.setViewportSize({ width, height })
      // A guarda espera o carrinho: com a leitura dele presa, a tela fica no esqueleto.
      const release = await hold(page, CART_READ, 'GET')
      await page.goto(entrega)
      const skeleton = page.locator('[data-slot="delivery-skeleton"]')
      await expect(skeleton).toBeVisible()
      const before = await footerTop(page)
      // Medido com o esqueleto ainda na tela (ele não volta depois de sair).
      await expect(skeleton).toBeVisible()

      release()
      await expectDeliveryReady(page)
      await expect(cepField(page)).toBeVisible()
      const after = await footerTop(page)
      test.info().annotations.push({
        type: `topo do rodapé em ${width} px`,
        description: JSON.stringify({ esqueleto: before, pronta: after }),
      })
      expect(
        Math.abs(after - before),
        `esqueleto ${before} px, pronta ${after} px`,
      ).toBeLessThanOrEqual(2)
    })
  }

  test('em 1440 px os cartões e o resumo entram em sequência quando a tela fica pronta', async ({
    page,
  }) => {
    await openDelivery(page)
    const entries = await Promise.all(entering(page).map(entryOf))
    // A animação `entrada` de tokens.css, com os atrasos do protótipo: 60 ms e um passo de
    // 80 ms por bloco.
    expect(entries).toEqual(
      [60, 140, 220, 300].map((delay) => ({
        name: 'entrada',
        duration: 520,
        delay: expect.closeTo(delay, 3),
      })),
    )
  })

  test('abaixo de lg o resumo entra sem animar; os cartões, sim', async ({ page }) => {
    await openDelivery(page)
    // O caminho pelo carrinho é de computador: a Entrega abre de novo já em 320 px.
    await page.setViewportSize({ width: 320, height: 800 })
    await page.reload()
    await expectDeliveryReady(page)
    const [identification, address, shipping, summary] = await Promise.all(
      entering(page).map(entryOf),
    )
    expect([identification, address, shipping].map((entry) => entry!.name)).toEqual([
      'entrada',
      'entrada',
      'entrada',
    ])
    // sem movimento: a mesma animação de sempre (o nome não troca ao cruzar o lg), sem duração nem espera
    expect(summary!.name).toBe('entrada')
    expect(summary!.duration + summary!.delay).toBe(0)
  })

  test('o resumo entra uma vez só: mudar a altura, cruzar o lg e a foto de página inteira não o fazem entrar de novo', async ({
    page,
  }) => {
    await openDelivery(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await waitForFiniteAnimations(page)
    // a altura (controle), o lg de ida e volta e a foto de página inteira (o Playwright
    // redimensiona a janela por um instante: a tela cruza o lg)
    for (const [step, size] of [
      ['altura menor', { width: 1440, height: 600 }],
      ['altura de volta', { width: 1440, height: 900 }],
      ['abaixo do lg', { width: 800, height: 900 }],
      ['de volta ao lg', { width: 1440, height: 900 }],
    ] as const) {
      await page.setViewportSize(size)
      expect(await summaryEntering(page), step).toEqual([])
    }
    await page.screenshot({ fullPage: true })
    expect(await summaryEntering(page), 'foto de página inteira').toEqual([])

    // aberta abaixo do lg e alargada depois: o resumo não entra atrasado
    await page.setViewportSize({ width: 800, height: 900 })
    await page.reload()
    await expectDeliveryReady(page)
    // pronta: o resumo já montou (o relógio é o do último quadro: até 1 quadro de diferença,
    // coberto pelos 2 quadros do `summaryEntering`)
    const readyAt = await page.evaluate(() => Number(document.timeline.currentTime))
    await waitForFiniteAnimations(page)
    // a entrada que o resumo teria no lg (o 4º bloco, pelos tokens) já passou desde que a tela
    // ficou pronta: antes dela, alargar ainda a toca (tokens.css, `entrada-lg-*`)
    await page.waitForFunction((readyAt) => {
      const root = getComputedStyle(document.documentElement)
      const ms = (token: string) => parseFloat(root.getPropertyValue(token))
      const end = ms('--atraso-entrada') * (3 + 0.75) + ms('--duracao-entrada')
      return Number(document.timeline.currentTime) - readyAt > end
    }, readyAt)
    await page.setViewportSize({ width: 1440, height: 900 })
    expect(await summaryEntering(page), 'alargada depois de abrir').toEqual([])
  })

  test('pronta, nada entra de novo: o endereço que aparece e a escolha do frete não reanimam', async ({
    page,
  }) => {
    await openDelivery(page)
    await waitForFiniteAnimations(page)
    await page.evaluate(() => {
      const started: string[] = []
      Object.assign(window, { __started: started })
      document.addEventListener('animationstart', (event) => {
        if (event.animationName === 'entrada') started.push((event.target as Element).tagName)
      })
    })
    await typeInto(page, 'Comece pelo CEP', RIO.cep)
    await expect(cepPlace(page)).toBeVisible()
    await choose(deliveryOptions(page), SEDEX)
    await expect(summaryShipping(page)).toContainText('SEDEX')
    await waitForFiniteAnimations(page)
    expect(
      await page.evaluate(() => (window as unknown as { __started: string[] }).__started),
    ).toEqual([])
  })

  test('com movimento reduzido nada entra animado', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openDelivery(page)
    for (const entry of await Promise.all(entering(page).map(entryOf))) {
      // A regra global deixa 0,01 ms: o bloco aparece já no lugar, sem esperar atraso.
      expect(entry.duration + entry.delay, entry.name).toBeLessThanOrEqual(0.01)
    }
  })

  test('o alfinete do CEP fica dentro do campo, fora do rótulo e do nome', async ({ page }) => {
    await openDelivery(page)
    const cep = cepField(page)
    await expect(cep).toBeVisible()
    await expect(cep).toHaveAccessibleName('Comece pelo CEP')
    const label = form(page).locator(`label[for="${await cep.getAttribute('id')}"]`)
    await expect(label).toHaveText('Comece pelo CEP')
    await expect(label.locator('svg')).toHaveCount(0)

    // O bloco do campo (rótulo, controle e mensagens): o alfinete é o único desenho nele.
    const icon = label.locator('xpath=..').locator('svg')
    await expect(icon).toHaveCount(1)
    await expect(icon).toHaveAttribute('aria-hidden', 'true')
    // As duas medidas vão ao navegador uma depois da outra: com o cartão ainda entrando (a
    // `entrada` de tokens.css o traz de baixo), ele anda entre elas e o centro sai do lugar.
    await waitForFiniteAnimations(page)
    const box = (await cep.boundingBox())!
    const pin = (await icon.boundingBox())!
    // À esquerda, dentro da caixa e centrado na altura dela.
    expect(pin.x).toBeGreaterThan(box.x)
    expect(pin.x + pin.width).toBeLessThan(box.x + box.width / 4)
    expect(Math.abs(pin.y + pin.height / 2 - (box.y + box.height / 2))).toBeLessThanOrEqual(1)
    // O texto do campo começa depois do alfinete.
    const textStart = await cep.evaluate((input) => parseFloat(getComputedStyle(input).paddingLeft))
    expect(box.x + textStart).toBeGreaterThanOrEqual(pin.x + pin.width)
  })

  /**
   * A Entrega aberta de novo em 320 px, como no celular: o caminho pelo carrinho é de
   * computador (os auxiliares põem 1440 px), então a página recarrega já estreita, e o estado
   * é refeito nela (o CEP do carrinho volta do `localStorage`).
   */
  async function reopenAt320(page: Page) {
    await page.setViewportSize({ width: 320, height: 800 })
    // O estado é refeito do zero em 320 px: sem o rascunho da aba (auditoria 2.8), que traria de
    // volta o que o `show` de 1440 px digitou.
    await page.evaluate(() => sessionStorage.removeItem('checkout_entrega'))
    await page.reload()
    await expectDeliveryReady(page)
  }

  /** No celular (320 px), no estado em que a tela está: nada rola de lado e todo toque tem 44 px. */
  async function expectFitsPhone(page: Page) {
    await waitForFiniteAnimations(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    expect(await smallTouchTargets(page)).toEqual([])
  }

  /**
   * Os estados da Entrega além do vazio (este é medido em checkout.e2e.spec.ts): `open` chega
   * à Entrega pelo carrinho; `show` faz o estado na tela, em qualquer largura.
   */
  const STATES: {
    name: string
    open: (page: Page) => Promise<unknown>
    show: (page: Page) => Promise<void>
  }[] = [
    {
      name: 'com o resumo de erros',
      open: openDelivery,
      show: async (page) => {
        await continueButton(page).click()
        await expect(errorSummary(page)).toBeFocused()
      },
    },
    {
      name: 'com o endereço e as opções',
      open: async (page) => {
        await rioWithPacInCart(page)
        await cartToDelivery(page)
      },
      show: async (page) => {
        await expectRioAddress(page)
        await switchRioToSaoPaulo(page)
        await expect(field(page, 'Rua / Avenida')).toBeVisible()
      },
    },
    {
      // "Trocar CEP" sem CEP novo e o envio válido: o endereço volta com o aviso, e o foco nele.
      name: 'com o aviso de conferir o endereço',
      open: async (page) => {
        await rioWithPacInCart(page)
        await cartToDelivery(page)
      },
      show: async (page) => {
        await expectRioAddress(page)
        await fillValidDelivery(page)
        await changeCep(page).click()
        await continueButton(page).click()
        await expect(
          form(page).locator('p', { hasText: 'Confira o endereço antes de continuar.' }),
        ).toBeVisible()
        await expect(field(page, 'Número')).toBeFocused()
        expect(page.url()).toBe(entrega)
      },
    },
    {
      // O serviço de frete fora: o aviso com "Tentar de novo", e o de preencher o endereço à mão.
      name: 'sem cotação',
      open: openDelivery,
      show: async (page) => {
        await typeInto(page, 'Comece pelo CEP', NO_QUOTE_CEP)
        await expect(form(page).getByRole('button', { name: 'Tentar de novo' })).toBeVisible()
        await expect(field(page, 'Rua / Avenida')).toBeVisible()
      },
    },
    {
      name: 'com o CEP recusado',
      open: openDelivery,
      show: async (page) => {
        await typeInto(page, 'Comece pelo CEP', UNKNOWN_CEP)
        // a frase também está na região do leitor de tela: aqui, a do campo
        await expect(
          form(page)
            .locator('[id$="postalCode-error"]')
            .getByText('CEP não encontrado. Confira os números.'),
        ).toBeVisible()
      },
    },
  ]

  // O nome acessível é conta do navegador: aqui, o que o Chrome entrega ao leitor de tela.
  test('a opção vazia da UF: vazia na tela (o texto não caberia no campo) e "Selecione" para o leitor de tela', async ({
    page,
  }) => {
    await rioWithPacInCart(page)
    await cartToDelivery(page)
    await expectRioAddress(page)
    // A lista só existe no CEP que veio sem a cidade (com ela, a UF é a do CEP, só de leitura).
    await changeCep(page).click()
    await expect(cepField(page)).toBeFocused()
    await page.keyboard.type(NO_CITY_CEP)
    await expect(ufSelect(page)).toBeVisible()
    await ufSelect(page).selectOption('')
    expect(
      await ufSelect(page).evaluate(
        (select: HTMLSelectElement) => select.selectedOptions[0]?.textContent,
      ),
    ).toBe('')
    await expect(ufSelect(page)).toMatchAriaSnapshot(`
      - combobox "UF":
        - option "Selecione" [selected]
    `)
  })

  for (const { name, open, show } of STATES) {
    test(`axe sem violações ${name} (1440 e 320 px)`, async ({ page }) => {
      await open(page)
      await show(page)
      await expectNoAxeViolations(page)
      // em 320 px, a tela aberta já estreita (não a de 1440 encolhida)
      await reopenAt320(page)
      await show(page)
      await expectNoAxeViolations(page)
    })

    test(`toque mínimo de 44 px e sem rolagem lateral ${name} (320 px)`, async ({ page }) => {
      await open(page)
      await reopenAt320(page)
      await show(page)
      await expectFitsPhone(page)
    })
  }
})
