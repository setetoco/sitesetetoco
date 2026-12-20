import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode, useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CheckoutStateProvider, useCheckoutState } from '@/components/Checkout/CheckoutState'
import { PaymentStep } from '@/components/Checkout/PaymentStep'
import { CONFIRMING_WAIT_MS } from '@/components/Checkout/paymentRefusal'
import type { CardPaymentSettings } from '@/components/Checkout/useMercadoPago'
import type { CartLineData } from '@/lib/cart/lines'
import {
  CARD_PAUSED,
  CARD_PAUSED_CHECK,
  refusalKindOf,
  refusalMessage,
} from '@/lib/checkout/cardMessages'
import type { CheckoutContact, CheckoutDelivery } from '@/lib/checkout/contract'
import { CHECK_WINDOW_MS, PAYMENT_DEADLINE_MS } from '@/lib/checkout/deadline'
import { NOT_CHARGING } from '@/lib/checkout/notCharging'
import { installmentPlan } from '@/lib/payment'
import { TURNSTILE_TEST_SITE_KEY } from '@/lib/turnstile'

import { axeViolations } from '../helpers/axe'
import { brickMarkup } from '../helpers/brickMarkup'
import { memoryStorage } from '../helpers/memoryStorage'

/** O texto da tela para um `status_detail` (pela categoria que o servidor manda). */
const cardRejectionMessage = (statusDetail: string) => refusalMessage(refusalKindOf(statusDetail))

/**
 * Etapa 11, tarefas 16A e 16B1: o Card Payment Brick montado no painel do Cartão e o
 * "Pagar" dele (spec "Telas" 15 e 16; plano, Tarefa 16). O SDK JS v2 do Mercado Pago é o falso, por
 * `window.MercadoPago` (o hook só baixa o script oficial quando ele não está na página);
 * a guarda, o carrinho do plugin, o roteador, o Turnstile e a rota do Pix aberto são
 * falsos como em checkout-payment-step.int.spec.tsx (o `initiate`, vigiado); o estado do
 * checkout é o de verdade.
 */

const guard = vi.hoisted(() => ({
  lines: [] as CartLineData[],
  /** O `paying` de cada desenho: a tela acompanha um pagamento deste carrinho? */
  paying: [] as boolean[],
}))
vi.mock('@/components/Checkout/useCheckoutGuard', () => ({
  useCheckoutGuard: (_step: string, options: { paying?: boolean } = {}) => {
    guard.paying.push(options.paying === true)
    return { status: 'ready', lines: guard.lines }
  },
}))
const plugin = vi.hoisted(() => ({
  cart: { id: 42 },
  refreshCart: vi.fn(async () => undefined),
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({ useCart: () => plugin }))
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
/** O Turnstile falso: um token novo a cada pedido (`token-1`, `token-2`…), ou o que o teste disser. */
const turnstile = vi.hoisted(() => ({
  getToken:
    vi.fn<
      () => Promise<{ token: string } | { token: null; reason: 'blocked' | 'failed' | 'left' }>
    >(),
}))
vi.mock('@/components/Checkout/useTurnstile', () => ({
  useTurnstile: () => ({ getToken: turnstile.getToken, container: { current: null } }),
}))
/**
 * A identificação do aparelho falsa (o hook de verdade é provado em
 * checkout-device-id.int.spec.tsx): `id` é o que o script de segurança criou; nenhum, por padrão.
 */
const device = vi.hoisted(() => ({ id: undefined as string | undefined }))
vi.mock('@/components/Checkout/useDeviceId', () => ({ useDeviceId: () => () => device.id }))
/** O cliente do pagamento: sem Pix aberto; o `initiate` e o estado da compra vigiados. */
const api = vi.hoisted(() => ({
  initiate: vi.fn(),
  openPix: vi.fn(),
  status: vi.fn(),
  attempt: vi.fn(),
  previous: vi.fn(),
}))
vi.mock('@/components/Checkout/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/Checkout/api')>()),
  initiateCheckoutPayment: api.initiate,
  fetchOpenPix: api.openPix,
  fetchCheckoutStatus: api.status,
  fetchCheckoutAttempt: api.attempt,
  fetchPreviousAttempt: api.previous,
}))

const PUBLIC_KEY = 'TEST-chave-publica-de-teste'
const SDK_URL = 'https://sdk.mercadopago.com/js/v2'
const FAILED = 'Não foi possível carregar o pagamento com cartão. Use o Pix ou tente de novo.'

const VELA: CartLineData = {
  id: 'linha-1',
  status: 'ok',
  productId: 7,
  variantId: 21,
  title: 'Vela de 7 dias',
  category: 'Velas',
  categoryIcon: null,
  variantLabel: 'Cor: Branca',
  href: '/produto/vela-de-7-dias?variacao=branca',
  photo: null,
  unitCents: 3000,
  quantity: 2,
  max: 5,
  itemStock: 5,
  lineCents: 6000,
}
/** O Pix desta compra sendo gerado, no Cartão (texto A do plano v3 do P-1106, D-0063). */
const CARD_PIX_GENERATING =
  'Seu código Pix ainda está sendo gerado. Aguarde um instante para pagar com cartão.'
const EMAIL = 'maria@exemplo.com'
const CPF = '52998224725'
const CONTACT: CheckoutContact = { name: 'Maria da Silva', phone: '11987654321' }
const DELIVERY: CheckoutDelivery = {
  postalCode: '20040020',
  street: 'Avenida Rio Branco',
  number: '156',
  district: 'Centro',
  city: 'Rio de Janeiro',
  state: 'RJ',
}
/** O PAC de R$ 24,90: com as 2 velas, o Total da tela é R$ 84,90. */
const PAC = { service: 'pac', seenCents: 2490, minDays: 5, maxDays: 7, chegaAte: '2026-11-26' }

type Brick = {
  name: string
  container: HTMLElement | null
  settings: CardPaymentSettings
  unmount: ReturnType<typeof vi.fn>
}

/**
 * O SDK falso: cada `new MercadoPago` e cada Brick criado ficam aqui. `autoReady` diz se
 * o Brick fica pronto sozinho (`onReady` logo depois do `create`); `createError` faz o
 * `create` rejeitar.
 */
const sdk = {
  instances: [] as unknown[][],
  bricks: [] as Brick[],
  autoReady: true,
  createError: null as Error | null,
}
function fakeSdk() {
  return class MercadoPago {
    constructor(...args: unknown[]) {
      sdk.instances.push(args)
    }
    bricks() {
      return {
        create: async (name: string, containerId: string, settings: CardPaymentSettings) => {
          if (sdk.createError) throw sdk.createError
          const brick: Brick = {
            name,
            container: document.getElementById(containerId),
            settings,
            unmount: vi.fn(),
          }
          sdk.bricks.push(brick)
          if (sdk.autoReady) queueMicrotask(() => settings.callbacks.onReady())
          return { unmount: brick.unmount }
        },
      }
    }
  }
}

let checkout: ReturnType<typeof useCheckoutState>
function Probe() {
  const state = useCheckoutState()
  useEffect(() => {
    checkout = state
  })
  return null
}

/** Deixa as promessas pendentes (o Pix aberto, o `create`, o `onReady`) terminarem. */
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

function tree(publicKey = PUBLIC_KEY) {
  return (
    <CheckoutStateProvider>
      <Probe />
      <PaymentStep turnstileSiteKey={TURNSTILE_TEST_SITE_KEY} mercadoPagoPublicKey={publicKey} />
    </CheckoutStateProvider>
  )
}

/** A tela pronta com a Entrega gravada e o CPF em memória (como depois de "Continuar"). */
async function renderStep(publicKey = PUBLIC_KEY) {
  const view = render(tree(publicKey))
  act(() => checkout.save({ cpf: CPF }))
  await settle()
  return view
}

const methods = () => screen.getByRole('radiogroup', { name: 'Forma de pagamento' })
const radio = (name: string) => within(methods()).getByRole('radio', { name })
const choose = async (name: string) => {
  act(() => fireEvent.click(radio(name)))
  await settle()
}
const cardPanel = () => document.querySelector<HTMLElement>('[data-slot="card-panel"]')
const skeleton = () => document.querySelector('[data-slot="card-skeleton"]')
const sdkScripts = () => document.querySelectorAll(`script[src="${SDK_URL}"]`)
const lastBrick = () => sdk.bricks.at(-1)!

beforeEach(() => {
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('MercadoPago', fakeSdk())
  sdk.instances = []
  sdk.bricks = []
  sdk.autoReady = true
  sdk.createError = null
  guard.lines = [VELA]
  guard.paying = []
  api.initiate.mockReset()
  plugin.refreshCart.mockReset()
  plugin.refreshCart.mockResolvedValue(undefined)
  router.push.mockReset()
  router.replace.mockReset()
  let tokens = 0
  turnstile.getToken.mockReset()
  turnstile.getToken.mockImplementation(async () => ({ token: `token-${++tokens}` }))
  device.id = undefined
  api.openPix.mockReset()
  api.openPix.mockResolvedValue({ kind: 'none' })
  api.status.mockReset()
  api.status.mockResolvedValue({ ok: true, status: { estado: 'aguardando' } })
  api.attempt.mockReset()
  api.attempt.mockResolvedValue({ estado: 'nenhuma' })
  api.previous.mockReset()
  api.previous.mockResolvedValue({ estado: 'conferindo' })
  sessionStorage.setItem(
    'checkout',
    JSON.stringify({
      version: 2,
      email: EMAIL,
      contact: CONTACT,
      delivery: DELIVERY,
      shipping: PAC,
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  for (const script of sdkScripts()) script.remove()
  document.documentElement.removeAttribute('style')
})

describe('CardPanel — o Brick montado', () => {
  test('só ao marcar o Cartão: o SDK com a chave pública em pt-BR e o cardPayment num lugar do painel', async () => {
    await renderStep()
    expect(sdk.instances).toEqual([])
    expect(cardPanel()).toBeNull()

    await choose('Cartão de crédito')
    expect(sdk.instances).toEqual([[PUBLIC_KEY, { locale: 'pt-BR' }]])
    expect(sdk.bricks).toHaveLength(1)
    expect(lastBrick().name).toBe('cardPayment')
    expect(cardPanel()!.contains(lastBrick().container)).toBe(true)
  })

  // G10c-cartão: medido no Brick real (tests/net/card-brick.net.spec.ts): apertar o "Pagar"
  // com o cursor num campo recém-mexido tirava o foco, o erro do campo descia o botão 26 px
  // e o clique se perdia. A regra do apertar fica na caixa onde o Brick monta.
  test('apertar um botão do Brick com o ponteiro não tira o foco do campo; apertar um campo de texto dele, sim', async () => {
    await renderStep()
    await choose('Cartão de crédito')
    const place = lastBrick().container!
    const pay = place.appendChild(document.createElement('button'))
    const name = place.appendChild(document.createElement('input'))
    expect(fireEvent.mouseDown(pay)).toBe(false)
    expect(fireEvent.mouseDown(name)).toBe(true)
  })

  test('amount = o Total da tela; e-mail e CPF da Entrega no initialization', async () => {
    await renderStep()
    await choose('Cartão de crédito')
    const { initialization } = lastBrick().settings
    // 2 × R$ 30,00 + PAC R$ 24,90, o mesmo Total do resumo
    expect(initialization.amount).toBe(84.9)
    expect(
      within(screen.getByRole('complementary', { name: 'Resumo do pedido' })).getAllByText(
        /^R\$\s84,90$/,
      ).length,
    ).toBeGreaterThan(0)
    expect(initialization.payer).toEqual({
      email: EMAIL,
      identification: { type: 'CPF', number: CPF },
    })
  })

  test('sem o CPF em memória (Pix reaberto depois do F5): só o e-mail, o Brick pede o documento', async () => {
    render(tree())
    await settle()
    await choose('Cartão de crédito')
    expect(lastBrick().settings.initialization.payer).toEqual({ email: EMAIL })
  })

  test('maxInstallments = installmentPlan(Total).count; sem parcelamento, 1', async () => {
    await renderStep()
    await choose('Cartão de crédito')
    expect(lastBrick().settings.customization.paymentMethods.maxInstallments).toBe(
      installmentPlan(8490)!.count,
    )
    cleanup()

    // R$ 4,00 + frete de R$ 5,00: abaixo de 2 parcelas mínimas
    guard.lines = [{ ...VELA, quantity: 1, unitCents: 400, lineCents: 400 }]
    sessionStorage.setItem(
      'checkout',
      JSON.stringify({
        version: 2,
        email: EMAIL,
        contact: CONTACT,
        delivery: DELIVERY,
        shipping: { ...PAC, seenCents: 500 },
      }),
    )
    await renderStep()
    await choose('Cartão de crédito')
    expect(installmentPlan(900)).toBeNull()
    expect(lastBrick().settings.customization.paymentMethods.maxInstallments).toBe(1)
  })

  test('o tema vem dos tokens da página (nenhuma cor, raio ou tamanho escrito no código)', async () => {
    // Cada token com um valor marcador: o que chega ao Brick tem de ser o do token.
    const root = document.documentElement
    const names = [
      '--color-texto-primario',
      '--color-texto-secundario',
      '--color-superficie-cartao',
      '--color-acao-destaque-forte',
      '--color-acao-destaque-forte-hover',
      '--color-texto-sobre-destaque',
      '--color-feedback-erro-texto',
      '--color-feedback-sucesso-texto',
      '--color-borda-enfase',
      '--color-borda-padrao',
      '--radius-miudo',
      '--radius-controle',
      '--radius-cartao',
      '--text-xs',
      '--text-sm',
      '--text-base',
      '--text-lg',
      '--font-weight-regular',
      '--font-weight-semiforte',
    ]
    for (const name of names) root.style.setProperty(name, `marcador${name}`)
    root.style.setProperty('--spacing', '0.25rem')
    await renderStep()
    await choose('Cartão de crédito')
    const { inputVerticalPadding, formPadding, ...fromTokens } =
      lastBrick().settings.customization.visual.style.customVariables
    const values = Object.values(fromTokens)
    expect(values.length).toBe(21)
    for (const value of values) expect(value).toMatch(/^marcador--(color|radius|text|font-weight)-/)
    expect(values.join(' ')).not.toMatch(/#[0-9a-f]{3}/i)
    expect(fromTokens).toMatchObject({
      textPrimaryColor: 'marcador--color-texto-primario',
      baseColor: 'marcador--color-acao-destaque-forte',
      buttonTextColor: 'marcador--color-texto-sobre-destaque',
      errorColor: 'marcador--color-feedback-erro-texto',
      borderRadiusMedium: 'marcador--radius-controle',
      fontSizeLarge: 'marcador--text-base',
    })
    // os campos com 3,5 passos da escala de espaço por dentro (toque ≥ 44 px), em px (os
    // campos seguros não entendem `rem` nem `calc`); sem margem própria
    expect(inputVerticalPadding).toBe('14px')
    expect(formPadding).toBe('0')
  })

  test('token que falta na página fica de fora (o Brick usa o dele, nunca um valor vazio)', async () => {
    document.documentElement.style.setProperty('--color-texto-primario', 'marcador')
    await renderStep()
    await choose('Cartão de crédito')
    expect(lastBrick().settings.customization.visual.style.customVariables).toEqual({
      textPrimaryColor: 'marcador',
      formPadding: '0',
    })
  })

  test('medida em rem vai ao Brick em px, pela fonte da raiz', async () => {
    const root = document.documentElement
    root.style.setProperty('--radius-controle', '0.625rem')
    root.style.setProperty('--text-base', '1rem')
    root.style.setProperty('--spacing', '0.25rem')
    root.style.setProperty('font-size', '20px')
    await renderStep()
    await choose('Cartão de crédito')
    expect(lastBrick().settings.customization.visual.style.customVariables).toMatchObject({
      borderRadiusMedium: '12.5px',
      fontSizeLarge: '20px',
      inputVerticalPadding: '17.5px',
    })
  })

  test('só crédito (débito e pré-pago de fora) e sem o título do Brick (seria um 2º h1)', async () => {
    await renderStep()
    await choose('Cartão de crédito')
    const { customization } = lastBrick().settings
    expect(customization.paymentMethods.types).toEqual({
      excluded: ['debit_card', 'prepaid_card'],
    })
    expect(customization.paymentMethods.types.excluded).not.toContain('credit_card')
    expect(customization.visual.hideFormTitle).toBe(true)
  })

  test('pronto: o remendo de acessibilidade roda no Brick, e a cada redesenho dele', async () => {
    sdk.autoReady = false
    await renderStep()
    await choose('Cartão de crédito')
    const container = lastBrick().container!
    container.innerHTML = brickMarkup()
    act(() => lastBrick().settings.callbacks.onReady())
    expect(container.querySelector('iframe[name="cardNumber"]')!.getAttribute('title')).toBe(
      'Número do cartão',
    )
    expect(await axeViolations(cardPanel()!)).toEqual([])

    container.innerHTML = brickMarkup({ errors: true })
    await settle()
    expect(await axeViolations(cardPanel()!)).toEqual([])
  })
})

describe('CardPanel — esqueleto, troca e desmontagem', () => {
  test('até o onReady, o esqueleto reserva o lugar e o Brick fica escondido; pronto, o esqueleto sai', async () => {
    sdk.autoReady = false
    await renderStep()
    await choose('Cartão de crédito')
    expect(skeleton()).toBeTruthy()
    const container = lastBrick().container!
    expect(container.closest('.invisible')).toBeTruthy()
    // o lugar guarda a altura do Brick pronto (medida com o real), também a partir de `sm`
    expect(container.closest('[data-slot="card-brick"]')!.parentElement!.className).toMatch(
      /\bmin-h-134\b.*\bsm:min-h-104\b/,
    )

    act(() => lastBrick().settings.callbacks.onReady())
    expect(skeleton()).toBeNull()
    expect(container.closest('.invisible')).toBeNull()
  })

  test('trocar para Pix desmonta o Brick (uma vez) e mostra o painel do Pix', async () => {
    await renderStep()
    await choose('Cartão de crédito')
    const brick = lastBrick()
    expect(brick.unmount).not.toHaveBeenCalled()
    await choose('Pix')
    expect(brick.unmount).toHaveBeenCalledTimes(1)
    expect(cardPanel()).toBeNull()
    expect(screen.getByRole('button', { name: 'Gerar código Pix' })).toBeTruthy()

    // de volta ao Cartão: um Brick novo (o SDK é o mesmo)
    await choose('Cartão de crédito')
    expect(sdk.bricks).toHaveLength(2)
    expect(sdk.instances).toHaveLength(1)
    expect(brick.unmount).toHaveBeenCalledTimes(1)
  })

  test('sair da tela desmonta o Brick', async () => {
    const view = await renderStep()
    await choose('Cartão de crédito')
    view.unmount()
    expect(lastBrick().unmount).toHaveBeenCalledTimes(1)
  })

  test('o Total muda: desmonta e remonta com o amount novo', async () => {
    const view = await renderStep()
    await choose('Cartão de crédito')
    const first = lastBrick()
    guard.lines = [{ ...VELA, quantity: 3, lineCents: 9000 }]
    view.rerender(tree())
    await settle()
    expect(first.unmount).toHaveBeenCalledTimes(1)
    expect(sdk.bricks).toHaveLength(2)
    // um lugar novo (o Brick novo não desenha sobre o antigo), com o esqueleto até ficar pronto
    expect(lastBrick().container).not.toBe(first.container)
    expect(lastBrick().settings.initialization.amount).toBe(114.9)
    expect(lastBrick().settings.customization.paymentMethods.maxInstallments).toBe(3)
  })

  test('o CPF da Entrega muda com o Brick na tela: outro Brick, num lugar novo, com o esqueleto até ficar pronto', async () => {
    await renderStep()
    await choose('Cartão de crédito')
    const first = lastBrick()
    expect(skeleton()).toBeNull()
    sdk.autoReady = false
    act(() => checkout.save({ cpf: '11144477735' }))
    await settle()
    expect(first.unmount).toHaveBeenCalledTimes(1)
    expect(sdk.bricks).toHaveLength(2)
    expect(lastBrick().container).not.toBe(first.container)
    expect(lastBrick().settings.initialization.payer?.identification?.number).toBe('11144477735')
    expect(skeleton()).not.toBeNull()
  })

  test('desmontado antes de o create terminar: o Brick que chega é desmontado', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const Sdk = fakeSdk()
    vi.stubGlobal(
      'MercadoPago',
      class extends Sdk {
        bricks() {
          const builder = super.bricks()
          return {
            create: async (...args: Parameters<typeof builder.create>) => {
              await gate
              return builder.create(...args)
            },
          }
        }
      },
    )
    await renderStep()
    await choose('Cartão de crédito')
    await choose('Pix')
    release()
    await settle()
    expect(sdk.bricks).toHaveLength(1)
    expect(lastBrick().unmount).toHaveBeenCalledTimes(1)
  })

  test('montado de novo com o SDK já carregado e o efeito rodando 2 vezes (StrictMode do dev): o desmonte atrasado do 1º Brick não apaga o 2º', async () => {
    // Como o SDK real: o `create` desenha no lugar e o `unmount` o esvazia.
    const Sdk = fakeSdk()
    vi.stubGlobal(
      'MercadoPago',
      class extends Sdk {
        bricks() {
          const builder = super.bricks()
          return {
            create: async (...args: Parameters<typeof builder.create>) => {
              const place = document.getElementById(args[1])!
              place.innerHTML = brickMarkup()
              const created = await builder.create(...args)
              const { unmount } = created
              unmount.mockImplementation(() => {
                place.innerHTML = ''
              })
              return created
            },
          }
        }
      },
    )
    const view = render(<StrictMode>{tree()}</StrictMode>)
    act(() => checkout.save({ cpf: CPF }))
    await settle()
    await choose('Cartão de crédito')
    // De volta ao Cartão com o SDK já carregado: o Brick monta na hora, e o StrictMode roda o
    // efeito, desfaz e roda de novo.
    await choose('Pix')
    await choose('Cartão de crédito')
    const live = sdk.bricks.filter((brick) => brick.unmount.mock.calls.length === 0)
    expect(live).toHaveLength(1)
    const place = cardPanel()!.querySelector('[data-slot="card-brick"]')!
    expect(place.querySelector('iframe[name="cardNumber"]')).not.toBeNull()
    expect(skeleton()).toBeNull()
    view.unmount()
  })
})

describe('CardPanel — falhas de carga (o Pix segue)', () => {
  /** A falha do cartão: a mensagem, "Tentar de novo" e o Pix ainda utilizável. */
  async function expectFailureAndPixWorks() {
    expect(cardPanel()!.textContent).toContain(FAILED)
    expect(within(cardPanel()!).getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
    expect(skeleton()).toBeNull()
    await choose('Pix')
    expect((radio('Pix') as HTMLInputElement).checked).toBe(true)
    expect(screen.getByRole('button', { name: 'Gerar código Pix' })).toBeTruthy()
  }

  test('o SDK não carregou (bloqueador): a mensagem, e "Tentar de novo" baixa de novo', async () => {
    vi.stubGlobal('MercadoPago', undefined)
    await renderStep()
    await choose('Cartão de crédito')
    expect(sdkScripts()).toHaveLength(1)
    expect(skeleton()).toBeTruthy()
    act(() => void sdkScripts()[0]!.dispatchEvent(new Event('error')))
    await settle()
    // o script que falhou sai da página
    expect(sdkScripts()).toHaveLength(0)
    expect(cardPanel()!.textContent).toContain(FAILED)

    // agora o script chega
    act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Tentar de novo' })))
    await settle()
    expect(sdkScripts()).toHaveLength(1)
    expect(document.activeElement).toBe(cardPanel())
    vi.stubGlobal('MercadoPago', fakeSdk())
    act(() => void sdkScripts()[0]!.dispatchEvent(new Event('load')))
    await settle()
    expect(sdk.bricks).toHaveLength(1)
    expect(cardPanel()!.textContent).not.toContain(FAILED)
  })

  test('o SDK não carregou: o Pix segue funcionando', async () => {
    vi.stubGlobal('MercadoPago', undefined)
    await renderStep()
    await choose('Cartão de crédito')
    act(() => void sdkScripts()[0]!.dispatchEvent(new Event('error')))
    await settle()
    await expectFailureAndPixWorks()
  })

  test('chave pública vazia: a mesma mensagem, sem baixar o script', async () => {
    vi.stubGlobal('MercadoPago', undefined)
    await renderStep('')
    await choose('Cartão de crédito')
    expect(sdkScripts()).toHaveLength(0)
    expect(sdk.instances).toEqual([])
    await expectFailureAndPixWorks()
  })

  test('o create do Brick rejeita: a mensagem', async () => {
    sdk.createError = new Error('incorrect_initialization')
    await renderStep()
    await choose('Cartão de crédito')
    await expectFailureAndPixWorks()
  })

  test('erro crítico do Brick: a mensagem e o Brick desmontado; erro não crítico: o Brick mostra o dele', async () => {
    await renderStep()
    await choose('Cartão de crédito')
    act(() =>
      lastBrick().settings.callbacks.onError({
        type: 'non_critical',
        cause: 'card_token_creation_failed',
        message: 'Failed to create card token',
      }),
    )
    expect(cardPanel()!.textContent).not.toContain(FAILED)
    expect(lastBrick().unmount).not.toHaveBeenCalled()

    act(() =>
      lastBrick().settings.callbacks.onError({
        type: 'critical',
        cause: 'fields_setup_failed',
        message: 'The integration with Secure Fields failed',
      }),
    )
    expect(lastBrick().unmount).toHaveBeenCalledTimes(1)
    await expectFailureAndPixWorks()
    // trocar de forma depois da falha não desmonta de novo
    expect(lastBrick().unmount).toHaveBeenCalledTimes(1)
  })

  // O Brick só mostra "Ocorreu um erro. Por favor, tente novamente mais tarde." para o cartão
  // de débito ou pré-pago (tipos que a loja exclui): a loja diz o que aceita.
  describe('cartão de um tipo que a loja não aceita (débito, pré-pago)', () => {
    const CREDIT_ONLY = 'Aceitamos só cartão de crédito. Use um cartão de crédito ou pague com Pix.'
    const notAllowed = () =>
      act(() =>
        lastBrick().settings.callbacks.onError({
          type: 'non_critical',
          cause: 'missing_payment_information',
          message: 'payment_method_not_in_allowed_types',
        }),
      )

    test('o Brick avisa o tipo não aceito → "Aceitamos só cartão de crédito…" anunciado, com o Brick na tela', async () => {
      await renderStep()
      await choose('Cartão de crédito')
      const live = cardPanel()!.querySelector('[aria-live="polite"]')!
      expect(live.textContent).toBe('')
      notAllowed()
      expect(live.textContent).toBe(CREDIT_ONLY)
      expect(lastBrick().unmount).not.toHaveBeenCalled()
      expect(cardPanel()!.textContent).not.toContain(FAILED)
      expect(within(cardPanel()!).queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
      expect(await axeViolations(cardPanel()!)).toEqual([])
    })

    test('o cliente digita outro número (o BIN muda): o aviso sai', async () => {
      await renderStep()
      await choose('Cartão de crédito')
      notAllowed()
      act(() => lastBrick().settings.callbacks.onBinChange?.('503143'))
      expect(cardPanel()!.textContent).not.toContain(CREDIT_ONLY)
    })

    // O Brick real tira a mensagem dele quando o cliente apaga o número, sem avisar a
    // mudança (tests/net/card-brick.net.spec.ts): o aviso da loja sai junto.
    test('a mensagem de erro do Brick sai (o cliente apagou o número): o aviso da loja sai junto', async () => {
      await renderStep()
      await choose('Cartão de crédito')
      const place = lastBrick().container!
      // o Brick desenha outra coisa antes da mensagem dele: o aviso fica
      notAllowed()
      act(() => void place.insertAdjacentHTML('beforeend', '<span>parcelas</span>'))
      await settle()
      expect(cardPanel()!.textContent).toContain(CREDIT_ONLY)
      act(
        () =>
          void place.insertAdjacentHTML(
            'beforeend',
            '<div data-testid="erro"><svg role="img"></svg> <p>Ocorreu um erro. Por favor, tente novamente mais tarde.</p></div>',
          ),
      )
      await settle()
      expect(cardPanel()!.textContent).toContain(CREDIT_ONLY)

      act(() => place.querySelector('[data-testid="erro"]')!.remove())
      await settle()
      expect(cardPanel()!.textContent).not.toContain(CREDIT_ONLY)
    })

    test('a mensagem do cartão sai e as de outros campos ficam (o "Pagar" vazio de antes): o aviso da loja sai do mesmo jeito', async () => {
      await renderStep()
      await choose('Cartão de crédito')
      const place = lastBrick().container!
      // as mensagens de um "Pagar" vazio: a de um campo e o resumo, ao lado do botão
      act(
        () =>
          void place.insertAdjacentHTML(
            'beforeend',
            `<div><label for="HOLDER_NAME">Nome</label><div><input name="HOLDER_NAME" /></div><div><svg role="img"></svg> <p>Dado obrigatório</p></div></div>
             <div data-testid="submit-wrapper"><div><svg role="img"></svg> <p>Preencha todos os dados para continuar</p></div><button type="submit">Pagar</button></div>`,
          ),
      )
      await settle()
      notAllowed()
      await settle()
      act(
        () =>
          void place.insertAdjacentHTML(
            'afterbegin',
            '<div data-testid="erro"><div><svg role="img"></svg> <p>Ocorreu um erro. Por favor, tente novamente mais tarde.</p></div></div>',
          ),
      )
      await settle()
      expect(cardPanel()!.textContent).toContain(CREDIT_ONLY)

      act(() => place.querySelector('[data-testid="erro"]')!.remove())
      await settle()
      expect(place.textContent).toContain('Dado obrigatório')
      expect(cardPanel()!.textContent).not.toContain(CREDIT_ONLY)
    })

    test('outro erro não crítico (BIN desconhecido): só a mensagem do Brick, nada da loja', async () => {
      await renderStep()
      await choose('Cartão de crédito')
      act(() =>
        lastBrick().settings.callbacks.onError({
          type: 'non_critical',
          cause: 'missing_payment_information',
          message: 'no_payment_method_for_provided_bin',
        }),
      )
      expect(cardPanel()!.textContent).not.toContain(CREDIT_ONLY)
    })
  })

  describe('erro crítico e o foco', () => {
    const fail = () =>
      act(() =>
        lastBrick().settings.callbacks.onError({
          type: 'critical',
          cause: 'fields_setup_failed',
          message: 'The integration with Secure Fields failed',
        }),
      )

    test('com o foco dentro do Brick: o foco vai à mensagem da falha (não cai no body)', async () => {
      await renderStep()
      await choose('Cartão de crédito')
      const field = document.createElement('input')
      lastBrick().container!.append(field)
      field.focus()
      expect(document.activeElement).toBe(field)
      fail()
      await settle()
      expect(document.activeElement?.textContent).toBe(FAILED)
      expect(document.activeElement).not.toBe(document.body)
    })

    test('com o foco fora do Brick: o foco fica onde estava', async () => {
      await renderStep()
      await choose('Cartão de crédito')
      const card = radio('Cartão de crédito')
      act(() => card.focus())
      fail()
      await settle()
      expect(document.activeElement).toBe(card)
    })
  })

  test('a mensagem de falha é anunciada (região viva desde o 1º desenho do painel)', async () => {
    sdk.autoReady = false
    await renderStep()
    await choose('Cartão de crédito')
    const live = cardPanel()!.querySelector('[aria-live="polite"]')!
    expect(live).toBeTruthy()
    expect(live.textContent).toBe('')
    act(() =>
      lastBrick().settings.callbacks.onError({ type: 'critical', cause: 'x', message: 'x' }),
    )
    expect(live.textContent).toContain(FAILED)
    expect(await axeViolations(cardPanel()!)).toEqual([])
  })

  describe('sem onReady no prazo (temporizador falso)', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    })
    afterEach(() => {
      vi.useRealTimers()
    })
    const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

    test('30 s sem o Brick pronto: a mensagem (a tela nunca fica no esqueleto para sempre)', async () => {
      sdk.autoReady = false
      render(tree())
      act(() => checkout.save({ cpf: CPF }))
      await advance(0)
      act(() => fireEvent.click(radio('Cartão de crédito')))
      await advance(29_999)
      expect(skeleton()).toBeTruthy()
      await advance(1)
      expect(skeleton()).toBeNull()
      expect(cardPanel()!.textContent).toContain(FAILED)
      expect(lastBrick().unmount).toHaveBeenCalledTimes(1)
    })

    test('pronto no prazo: o prazo é desfeito', async () => {
      render(tree())
      act(() => checkout.save({ cpf: CPF }))
      await advance(0)
      act(() => fireEvent.click(radio('Cartão de crédito')))
      await advance(0)
      await advance(60_000)
      expect(skeleton()).toBeNull()
      expect(cardPanel()!.textContent).not.toContain(FAILED)
    })
  })
})

describe('CardPanel — envio', () => {
  test('o CPF não vai ao sessionStorage nem ao localStorage', async () => {
    const written: string[] = []
    for (const name of ['sessionStorage', 'localStorage']) {
      const storage = memoryStorage()
      const setItem = storage.setItem
      storage.setItem = (key, value) => {
        written.push(`${key}=${value}`)
        setItem(key, value)
      }
      if (name === 'sessionStorage')
        storage.setItem('checkout', sessionStorage.getItem('checkout')!)
      vi.stubGlobal(name, storage)
    }
    await renderStep()
    await choose('Cartão de crédito')
    expect(lastBrick().settings.initialization.payer?.identification?.number).toBe(CPF)
    expect(written.join(' ')).not.toContain(CPF)
  })

  /** O titular do cartão (não é a compradora). */
  const HOLDER_CPF = '11144477735'
  /**
   * O que o "Pagar" do Brick entrega (doc "Card Payment Brick", `cardFormData`): o token,
   * nunca o número do cartão. O `transaction_amount` dele nunca vai ao servidor.
   */
  const FORM = {
    token: 'token-do-cartao',
    issuer_id: '24',
    payment_method_id: 'master',
    transaction_amount: 1,
    installments: 3,
    payer: { email: EMAIL, identification: { type: 'CPF', number: HOLDER_CPF } },
  }
  const CPF_ONLY = 'Use o CPF do titular do cartão.'
  const SENDING = 'Seu pagamento com cartão está sendo enviado. Aguarde a resposta.'
  const ROBOT = 'Não conseguimos confirmar que você não é um robô. Tente de novo.'
  const BLOCKED =
    'Não conseguimos carregar a verificação de segurança. Confira a internet, desative o bloqueador de anúncios para este site e tente de novo.'
  const GENERIC = 'Não foi possível iniciar o pagamento. Tente de novo.'
  const CHANGED = 'O total dos produtos mudou para R$ 90,00. Confira o novo total e confirme.'

  /** A resposta do `initiate`: na recusa, só a categoria do motivo (P-1132). */
  const charged = (status: string, statusDetail?: string) => ({
    ok: true,
    reference: 'ref-1',
    status,
    ...(NOT_CHARGING.has(status) ? { recusa: refusalKindOf(statusDetail) } : {}),
  })
  const refused = (status: number, message: string, extra: Record<string, unknown> = {}) => ({
    ok: false,
    status,
    message,
    ...extra,
  })

  /** "Pagar" no Brick: como a Promise do `onSubmit` acabou. */
  async function pay(formData: unknown = FORM) {
    let result: string | undefined
    await act(async () => {
      result = await lastBrick()
        .settings.callbacks.onSubmit(
          formData as Parameters<Brick['settings']['callbacks']['onSubmit']>[0],
        )
        .then(
          () => 'resolveu',
          () => 'rejeitou',
        )
    })
    await settle()
    return result
  }
  const focusedText = () => document.activeElement?.textContent
  const sent = (call = 0) => api.initiate.mock.calls[call]![0]
  const summaryTotal = () =>
    within(screen.getByRole('complementary', { name: 'Resumo do pedido' }))
      .getByText('Total')
      .parentElement!.textContent!.replace(/\s+/g, ' ')
  const brickPlace = () => document.querySelector('[data-slot="card-brick"]')

  test('onSubmit leva token, bandeira, parcelas e CPF do titular ao initiate, com a Entrega da tela (nunca o valor do Brick nem o emissor, que a API de Orders não usa)', async () => {
    api.initiate.mockResolvedValue(charged('approved', 'accredited'))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('resolveu')
    expect(api.initiate).toHaveBeenCalledTimes(1)
    expect(sent()).toEqual({
      cartID: 42,
      secret: null,
      currency: 'BRL',
      customerEmail: EMAIL,
      payment: {
        method: 'card',
        token: 'token-do-cartao',
        paymentMethodID: 'master',
        installments: 3,
        holderCpf: HOLDER_CPF,
      },
      payer: { cpf: CPF },
      contact: CONTACT,
      delivery: DELIVERY,
      shipping: { service: 'pac', seenCents: 2490, seenMaxDays: 7 },
      seenProductsCents: 6000,
      turnstileToken: 'token-1',
      // o código do clique (G10a-2): um UUID novo por "Pagar"
      click: expect.stringMatching(/^[0-9a-f-]{36}$/),
    })
  })

  test('a identificação do aparelho (script de segurança) vai no deviceId, lida na hora de pagar', async () => {
    api.initiate.mockResolvedValue(charged('approved', 'accredited'))
    await renderStep()
    await choose('Cartão de crédito')
    device.id = 'armor.aparelho-cartao'
    expect(await pay()).toBe('resolveu')
    expect(api.initiate).toHaveBeenCalledTimes(1)
    expect(sent().deviceId).toBe('armor.aparelho-cartao')
  })

  test('sem a identificação do aparelho (o script falhou ou travou): o pagamento segue, sem deviceId', async () => {
    api.initiate.mockResolvedValue(charged('approved', 'accredited'))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('resolveu')
    expect(api.initiate).toHaveBeenCalledTimes(1)
    expect(sent().deviceId).toBeUndefined()
    expect(router.replace).toHaveBeenCalledTimes(1)
  })

  test('o CPF do titular vai só com os números', async () => {
    api.initiate.mockResolvedValue(charged('approved'))
    await renderStep()
    await choose('Cartão de crédito')
    await pay({
      ...FORM,
      payer: { identification: { type: 'CPF', number: '111.444.777-35' } },
    })
    expect(sent().payment).toEqual({
      method: 'card',
      token: 'token-do-cartao',
      paymentMethodID: 'master',
      installments: 3,
      holderCpf: HOLDER_CPF,
    })
  })

  test.each(['approved', 'in_process', 'pending'])(
    '%s → a Confirmação da tentativa, e o Brick fica sabendo que deu certo',
    async (status) => {
      api.initiate.mockResolvedValue({ ...charged(status), reference: 'ref 1/a' })
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('resolveu')
      expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref%201%2Fa')
      expect(cardPanel()!.querySelector('p[tabindex="-1"]')).toBeNull()
    },
  )

  // `authorized` e `in_mediation` podem ter o valor reservado; o inventado é um status que
  // o Mercado Pago ainda não tem. Para o servidor, os 3 contam como cobrança.
  test.each(['authorized', 'in_mediation', 'status_que_nao_existe'])(
    '%s (o servidor não o tem como recusa) → a Confirmação, nunca a mensagem de recusa',
    async (status) => {
      api.initiate.mockResolvedValue(charged(status))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('resolveu')
      expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-1')
      expect(cardPanel()!.querySelector('p[tabindex="-1"]')).toBeNull()
    },
  )

  // Cobrado, a tela nunca diz "tente de novo": o cliente pagaria outra vez.
  test('cobrado e o roteador falha ao abrir a Confirmação → a Confirmação numa carga nova, sem mensagem de erro', async () => {
    api.initiate.mockResolvedValueOnce(charged('approved'))
    router.replace.mockImplementationOnce(() => {
      throw new Error('roteador')
    })
    const replace = vi.fn()
    vi.stubGlobal('location', { ...window.location, replace })
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('resolveu')
    expect(replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-1')
    expect(cardPanel()!.querySelector('p[tabindex="-1"]')).toBeNull()
    expect(guard.paying.at(-1)).toBe(true)
  })

  test('os status que não cobram são uma lista só, a do servidor e da tela', () => {
    expect([...NOT_CHARGING].sort()).toEqual(['cancelled', 'charged_back', 'refunded', 'rejected'])
  })

  test.each([...NOT_CHARGING])(
    '%s (não cobra) → a mensagem de recusa, sem ir à Confirmação',
    async (status) => {
      api.initiate.mockResolvedValueOnce(charged(status))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(cardRejectionMessage(''))
      expect(router.replace).not.toHaveBeenCalled()
    },
  )

  test.each([
    ['CNPJ', { type: 'CNPJ', number: '11222333000181' }],
    ['sem documento', undefined],
  ])(
    '%s → "Use o CPF do titular do cartão." com o foco, sem chamar o servidor',
    async (_, identification) => {
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay({ ...FORM, payer: { email: EMAIL, identification } })).toBe('rejeitou')
      expect(focusedText()).toBe(CPF_ONLY)
      expect(turnstile.getToken).not.toHaveBeenCalled()
      expect(api.initiate).not.toHaveBeenCalled()
      expect(lastBrick().unmount).not.toHaveBeenCalled()
    },
  )

  test.each([
    ['failed', ROBOT],
    ['blocked', BLOCKED],
  ] as const)(
    'Turnstile sem token (%s) → a mensagem do Pix, nada enviado',
    async (reason, text) => {
      turnstile.getToken.mockResolvedValueOnce({ token: null, reason })
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(text)
      expect(api.initiate).not.toHaveBeenCalled()
    },
  )

  test('sem o CPF da compradora em memória: volta à Entrega, sem pedir token nem cobrar', async () => {
    render(tree())
    await settle()
    await choose('Cartão de crédito')
    // nada foi pago: o Brick não pode ouvir "deu certo"
    expect(await pay()).toBe('rejeitou')
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
    // G11b: a Entrega abre com o foco no CPF.
    expect(checkout.takeFocusRequest()).toBe('cpf')
    expect(turnstile.getToken).not.toHaveBeenCalled()
    expect(api.initiate).not.toHaveBeenCalled()
    expect(cardPanel()!.querySelector('p[tabindex="-1"]')).toBeNull()
    expect(guard.paying.at(-1)).toBe(false)
  })

  test('envio duplo → uma chamada só; as duas Promises acabam com ela', async () => {
    let answer!: () => void
    api.initiate.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve(charged('approved')))),
    )
    await renderStep()
    await choose('Cartão de crédito')
    const { onSubmit } = lastBrick().settings.callbacks
    const results: string[] = []
    const track = (promise: Promise<void>) =>
      promise.then(
        () => results.push('resolveu'),
        () => results.push('rejeitou'),
      )
    let both!: Promise<unknown>
    act(() => {
      both = Promise.all([track(onSubmit(FORM as never)), track(onSubmit(FORM as never))])
    })
    await settle()
    expect(turnstile.getToken).toHaveBeenCalledTimes(1)
    expect(api.initiate).toHaveBeenCalledTimes(1)
    // G11b: nenhuma das duas acaba antes da resposta do servidor (a 2ª espera a 1ª).
    expect(results).toEqual([])
    await act(async () => {
      answer()
      await both
    })
    expect(results).toEqual(['resolveu', 'resolveu'])
    expect(router.replace).toHaveBeenCalledTimes(1)
  })

  // O carrinho que chega comprado no meio do envio não pode tirar o cliente do Pagamento
  // (o vigia da loja, `PurchasedCartWatch`): ele perderia a Confirmação com o nº do pedido.
  describe('o envio do cartão conta como pagamento acompanhado (`paying` da guarda)', () => {
    /** Um envio em voo: `answer` responde o `initiate`. */
    async function sending() {
      let answer!: (outcome: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
      await renderStep()
      await choose('Cartão de crédito')
      expect(guard.paying.at(-1)).toBe(false)
      let done!: Promise<unknown>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .catch(() => undefined)
      })
      await settle()
      return async (outcome: unknown) => {
        await act(async () => {
          answer(outcome)
          await done
        })
        await settle()
      }
    }

    test('em voo → `paying`; aprovado → segue `paying` até a tela sair para a Confirmação', async () => {
      const answer = await sending()
      expect(guard.paying.at(-1)).toBe(true)
      await answer(charged('approved'))
      expect(router.replace).toHaveBeenCalledTimes(1)
      expect(guard.paying.at(-1)).toBe(true)
    })

    test.each([
      ['recusado pelo banco', () => charged('rejected', 'cc_rejected_other_reason')],
      ['recusado pelo servidor', () => refused(400, 'Dados de pagamento inválidos.')],
    ])('%s → o Brick volta e `paying` acaba', async (_case, outcome) => {
      const answer = await sending()
      expect(guard.paying.at(-1)).toBe(true)
      await answer(outcome())
      expect(guard.paying.at(-1)).toBe(false)
    })

    // Trocar de forma e voltar monta um painel novo: o envio em voo é guardado por quem
    // monta a tela, e o painel novo não cobra de novo.
    test('trocar de forma no meio do envio e voltar: só o aviso do envio, sem Brick para outro cartão; recusado, a mensagem com o foco e o Brick', async () => {
      const answer = await sending()
      await choose('Pix')
      expect(guard.paying.at(-1)).toBe(true)
      await choose('Cartão de crédito')
      // o resultado que vem é do cartão já enviado: nada a digitar nem a pagar agora
      expect(within(cardPanel()!).getByText(SENDING)).toBeTruthy()
      expect(brickPlace()).toBeNull()
      expect(within(cardPanel()!).queryByRole('button')).toBeNull()
      expect(sdk.bricks).toHaveLength(1)
      expect(guard.paying.at(-1)).toBe(true)

      await answer(charged('rejected', 'cc_rejected_other_reason'))
      expect(api.initiate).toHaveBeenCalledTimes(1)
      expect(guard.paying.at(-1)).toBe(false)
      expect(within(cardPanel()!).queryByText(SENDING)).toBeNull()
      expect(focusedText()).toBe(cardRejectionMessage('cc_rejected_other_reason'))
      expect(brickPlace()).not.toBeNull()
    })

    test('cobrado com o painel de volta: o aviso fica até a tela sair, sem montar outro Brick', async () => {
      const answer = await sending()
      await choose('Pix')
      await choose('Cartão de crédito')
      await answer(charged('approved'))
      expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-1')
      expect(within(cardPanel()!).getByText(SENDING)).toBeTruthy()
      expect(brickPlace()).toBeNull()
      expect(sdk.bricks).toHaveLength(1)
    })

    test('o painel que enviou segue com o Brick dele durante o envio (o aviso é só do painel que voltou)', async () => {
      const answer = await sending()
      expect(within(cardPanel()!).queryByText(SENDING)).toBeNull()
      expect(brickPlace()).not.toBeNull()
      await answer(charged('approved'))
    })

    // Um pagamento por vez na tela (decisão do dono, 03/12/2026): com o cartão em envio, o
    // Pix não gera outro código nem mostra um que já esteja na tela.
    const pixPanel = () => document.querySelector<HTMLElement>('[data-slot="pix-panel"]')!
    const generatePix = () =>
      act(() => fireEvent.click(screen.getByRole('button', { name: 'Gerar código Pix' })))

    test('cartão em envio, o Pix marcado: o aviso do envio no lugar do "Gerar código Pix"; recusado o cartão, o botão volta', async () => {
      const answer = await sending()
      await choose('Pix')
      expect(within(pixPanel()).getByText(SENDING)).toBeTruthy()
      expect(within(pixPanel()).queryByRole('button', { name: 'Gerar código Pix' })).toBeNull()

      await answer(charged('rejected', 'cc_rejected_other_reason'))
      expect(within(pixPanel()).queryByText(SENDING)).toBeNull()
      expect(within(pixPanel()).getByRole('button', { name: 'Gerar código Pix' })).toBeTruthy()
    })

    test('cartão em envio com um código Pix já gerado: o Pix mostra o aviso, sem o QR', async () => {
      api.initiate.mockResolvedValueOnce({
        ok: true,
        reference: 'ref-pix',
        status: 'pending',
        pix: {
          qrCode: 'codigo-pix',
          qrCodeBase64: 'iVBORw0KGgo=',
          expiresAt: '2099-01-01T00:00:00.000Z',
          // o valor que este Pix cobra: R$ 60,00 − 5% + R$ 24,90 (o total da tela)
          totalCents: 8190,
        },
      })
      let answer!: (outcome: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()
      expect(within(pixPanel()).getByRole('img', { name: /QR Code do Pix/ })).toBeTruthy()

      await choose('Cartão de crédito')
      let done!: Promise<unknown>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .catch(() => undefined)
      })
      await settle()
      await choose('Pix')
      expect(within(pixPanel()).getByText(SENDING)).toBeTruthy()
      expect(within(pixPanel()).queryByRole('img', { name: /QR Code do Pix/ })).toBeNull()
      expect(within(pixPanel()).queryByRole('textbox')).toBeNull()

      await act(async () => {
        answer(charged('rejected', 'cc_rejected_other_reason'))
        await done
      })
      await settle()
    })

    test('Pix sendo gerado, o Cartão marcado e "Pagar": o cartão espera o Pix responder antes de ir ao servidor', async () => {
      let answerPix!: (outcome: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answerPix = resolve)))
      api.initiate.mockResolvedValueOnce(charged('approved'))
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(1)

      await choose('Cartão de crédito')
      let result: string | undefined
      let done!: Promise<void>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .then(
            () => void (result = 'resolveu'),
            () => void (result = 'rejeitou'),
          )
      })
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(1)
      expect(result).toBeUndefined()
      // O token do cartão é pedido antes da espera, com o painel na tela: o "Pagar" segue
      // mesmo se o cliente voltar ao Pix enquanto espera (o painel sai, o envio fica).
      expect(turnstile.getToken).toHaveBeenCalledTimes(2)
      await choose('Pix')

      await act(async () => {
        answerPix(refused(403, ROBOT, { code: 'turnstile' }))
        await done
      })
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(2)
      expect(sent(1).payment.method).toBe('card')
      expect(result).toBe('resolveu')
    })

    // Decisão do dono (07/12/2026): o frete recotado e ainda não confirmado fica marcado no
    // estado do checkout (`shipping.confirmMessage`); com a marca, nem o "Pagar" nem o "Gerar
    // código Pix" vão ao servidor: a mensagem e "Confirmar". Nunca cobra sem "Confirmar".
    const FRETE_MUDOU = 'O frete mudou para R$ 31,90. Confira o novo total e confirme.'
    const freteMudou = (details: Record<string, unknown> = { cents: 3190 }) =>
      refused(409, FRETE_MUDOU, { code: 'frete_mudou', details })
    const confirmCard = async () => {
      act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Confirmar' })))
      await settle()
    }

    test('Pix muda o frete enquanto o Cartão espera a vez: o cartão não vai ao servidor, mostra a mensagem e "Confirmar"; confirmado, vai com o frete novo', async () => {
      let answerPix!: (outcome: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answerPix = resolve)))
      api.initiate.mockResolvedValueOnce(charged('approved'))
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()

      await choose('Cartão de crédito')
      let result: string | undefined
      let done!: Promise<void>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .then(
            () => void (result = 'resolveu'),
            () => void (result = 'rejeitou'),
          )
      })
      await settle()
      await act(async () => {
        // A recotação A do Pix (a do cartão, se fosse ao servidor, poderia ser outra: outro
        // preço, ou o "chega até" depois da meia-noite).
        answerPix(freteMudou({ cents: 3190, prazoMin: 8, prazoMax: 11, chegaAte: '2026-12-16' }))
        await done
      })
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(1)
      expect(result).toBe('rejeitou')
      expect(within(cardPanel()!).getByText(FRETE_MUDOU)).toBeTruthy()

      await confirmCard()
      expect(await pay()).toBe('resolveu')
      expect(api.initiate).toHaveBeenCalledTimes(2)
      expect(sent(1).shipping).toEqual({ service: 'pac', seenCents: 3190, seenMaxDays: 11 })
    })

    // /code-review (07/12/2026): o Pix que o cartão esperou gravou o prazo dele; o frete segue o do
    // clique (mesmo serviço e valor), e a recusa do cartão pede "Confirmar", nunca some calada.
    test('o Cartão esperou o Pix, que gravou o prazo dele; o frete_mudou do cartão pede "Confirmar", nunca acaba calado', async () => {
      let answerPix!: (outcome: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answerPix = resolve)))
      api.initiate.mockResolvedValueOnce(freteMudou())
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()

      await choose('Cartão de crédito')
      let result: string | undefined
      let done!: Promise<void>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .then(
            () => void (result = 'resolveu'),
            () => void (result = 'rejeitou'),
          )
      })
      await settle()
      await act(async () => {
        answerPix({
          ok: true,
          reference: 'ref-pix',
          status: 'pending',
          pix: {
            qrCode: 'codigo-pix',
            qrCodeBase64: 'iVBORw0KGgo=',
            expiresAt: '2099-01-01T00:00:00.000Z',
            totalCents: 8190,
          },
          days: { minDays: 3, maxDays: 5, chegaAte: '2026-12-08' },
        })
        await done
      })
      await settle()

      expect(api.initiate).toHaveBeenCalledTimes(2)
      expect(result).toBe('rejeitou')
      expect(within(cardPanel()!).getByText(FRETE_MUDOU)).toBeTruthy()
      expect(within(cardPanel()!).getByRole('button', { name: 'Confirmar' })).toBeTruthy()
    })

    test('o Pix pediu "Confirmar" e a cliente trocou para o Cartão: o "Pagar" mostra a mesma mensagem e "Confirmar", sem ir ao servidor', async () => {
      api.initiate.mockResolvedValueOnce(freteMudou())
      api.initiate.mockResolvedValueOnce(charged('approved'))
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()

      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(api.initiate).toHaveBeenCalledTimes(1)
      // nem o anti-robô: nenhum desafio antes de a cliente saber que precisa confirmar
      expect(turnstile.getToken).toHaveBeenCalledTimes(1)
      expect(within(cardPanel()!).getByText(FRETE_MUDOU)).toBeTruthy()

      await confirmCard()
      expect(await pay()).toBe('resolveu')
      expect(sent(1).shipping).toMatchObject({ seenCents: 3190 })
      // confirmado: a marca sai do estado
      expect(checkout.shipping?.confirmMessage).toBeUndefined()
    })

    // Revisão (07/12/2026): o QR que não bate mais tem o cancelamento pedido mesmo com o painel
    // do Pix fechado (a cliente pode fechar a aba sem voltar ao Pix).
    test('QR na tela, o Cartão recebe o frete novo: o cancelamento do Pix antigo é pedido na hora, sem a cliente voltar ao Pix', async () => {
      api.initiate.mockResolvedValueOnce({
        ok: true,
        reference: 'ref-pix',
        status: 'pending',
        pix: {
          qrCode: 'codigo-pix',
          qrCodeBase64: 'iVBORw0KGgo=',
          expiresAt: '2099-01-01T00:00:00.000Z',
          totalCents: 8190,
        },
      })
      api.initiate.mockResolvedValueOnce(freteMudou())
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()
      api.openPix.mockClear()

      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(api.openPix).toHaveBeenCalledTimes(1)
      expect(api.openPix.mock.calls[0]![0]).toMatchObject({
        shipping: { service: 'pac', seenCents: 3190 },
      })
    })

    test('F5 com o frete novo não confirmado: a marca sobrevive, e nem o Cartão nem o Pix vão ao servidor antes do "Confirmar"', async () => {
      api.initiate.mockResolvedValueOnce(freteMudou())
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()
      cleanup()

      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(within(cardPanel()!).getByText(FRETE_MUDOU)).toBeTruthy()
      await choose('Pix')
      await generatePix()
      await settle()
      expect(screen.getByText(FRETE_MUDOU)).toBeTruthy()
      expect(api.initiate).toHaveBeenCalledTimes(1)
    })

    test('o "Confirmar" de uma mensagem velha não tira a marca nova: o "Pagar" seguinte mostra a mensagem de agora, sem ir ao servidor', async () => {
      const newer = 'O frete mudou para R$ 35,00. Confira o novo total e confirme.'
      api.initiate.mockResolvedValueOnce(freteMudou())
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(within(cardPanel()!).getByText(FRETE_MUDOU)).toBeTruthy()
      // Outra recotação (a do Pix, por exemplo) gravou uma marca nova enquanto a velha estava na tela.
      act(() =>
        checkout.save({
          shipping: { ...checkout.shipping!, seenCents: 3500, confirmMessage: newer },
        }),
      )

      await confirmCard()
      expect(checkout.shipping?.confirmMessage).toBe(newer)
      expect(await pay()).toBe('rejeitou')
      expect(api.initiate).toHaveBeenCalledTimes(1)
      expect(within(cardPanel()!).getByText(newer)).toBeTruthy()
    })

    test('depois do F5, a Entrega que grava o mesmo frete (mesmo serviço, valor e prazo) mantém a marca; outro frete nasce sem ela', async () => {
      api.initiate.mockResolvedValueOnce(freteMudou())
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      const { confirmMessage: _mark, ...same } = checkout.shipping!
      act(() => checkout.save({ shipping: { ...same } }))
      expect(checkout.shipping?.confirmMessage).toBe(FRETE_MUDOU)
      act(() => checkout.save({ shipping: { ...same, service: 'sedex', seenCents: 3990 } }))
      expect(checkout.shipping?.confirmMessage).toBeUndefined()
    })

    test('frete_mudou atrasado cuja recotação a cliente já escolheu (sem marca) na Entrega: nada a confirmar, silêncio', async () => {
      let answer!: (outcome: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
      await renderStep()
      await choose('Cartão de crédito')
      let result: string | undefined
      let done!: Promise<void>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .then(
            () => void (result = 'resolveu'),
            () => void (result = 'rejeitou'),
          )
      })
      await settle()
      // Enquanto o pedido ia, a Entrega gravou exatamente a recotação (sem marca: ela a viu lá).
      const chosen = { ...PAC, service: 'pac' as const, seenCents: 3190 }
      act(() => checkout.save({ shipping: chosen }))
      await act(async () => {
        answer(freteMudou())
        await done
      })
      await settle()
      expect(result).toBe('rejeitou')
      expect(within(cardPanel()!).queryByText(FRETE_MUDOU)).toBeNull()
      expect(within(cardPanel()!).queryByRole('button', { name: 'Confirmar' })).toBeNull()
      expect(checkout.shipping?.confirmMessage).toBeUndefined()
    })

    // Falha fechada: sem a marca legível, o frete recotado nunca vai ao servidor como visto;
    // a cliente escolhe o frete de novo na Entrega (vendo o preço), com o resto preenchido.
    test('a marca gravada fora do formato derruba o frete gravado (escolher de novo na Entrega), nunca o resto', async () => {
      sessionStorage.setItem(
        'checkout',
        JSON.stringify({
          ...JSON.parse(sessionStorage.getItem('checkout')!),
          shipping: { ...PAC, seenCents: 3190, confirmMessage: 'x'.repeat(301) },
        }),
      )
      await renderStep()
      expect(checkout.delivery).not.toBeNull()
      expect(checkout.contact).not.toBeNull()
      expect(checkout.email).not.toBeNull()
      expect(checkout.shipping).toBeNull()
    })

    test('a marca no navegador guarda só a mensagem do frete (valor e data), nada da cliente', async () => {
      api.initiate.mockResolvedValueOnce(freteMudou())
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()

      const stored = JSON.parse(sessionStorage.getItem('checkout')!) as {
        shipping: { confirmMessage?: string }
      }
      expect(stored.shipping.confirmMessage).toBe(FRETE_MUDOU)
      for (const personal of [
        checkout.email!,
        checkout.contact!.name,
        checkout.contact!.phone,
        checkout.delivery!.postalCode,
        CPF,
      ]) {
        expect(stored.shipping.confirmMessage).not.toContain(personal)
      }
      expect(sessionStorage.getItem('checkout')).not.toContain(CPF)
    })

    // A recusa do Pix que chega com o cartão em envio (o anti-robô dele ainda sem resposta)
    // fica para depois dele: o foco não pula para o aviso do envio. O cartão que para antes
    // do servidor deixa a recusa do Pix à vista, e ela leva o foco aí.
    test('Pix recusado com o cartão em envio e o Pix na tela: a recusa leva o foco só quando aparece, depois do cartão', async () => {
      const UNAVAILABLE =
        'Pagamento indisponível no momento. Nada foi cobrado. Tente de novo em alguns minutos.'
      let answerPix!: (outcome: unknown) => void
      api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answerPix = resolve)))
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()

      let cardToken!: (result: { token: null; reason: 'failed' }) => void
      turnstile.getToken.mockImplementationOnce(
        () => new Promise((resolve) => (cardToken = resolve)),
      )
      await choose('Cartão de crédito')
      let done!: Promise<unknown>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .catch(() => undefined)
      })
      await settle()
      await choose('Pix')

      const before = document.activeElement
      await act(async () => answerPix(refused(503, UNAVAILABLE)))
      await settle()
      expect(within(pixPanel()).getByText(SENDING)).toBeTruthy()
      // nada muda de foco enquanto a mensagem à vista é o aviso do cartão
      expect(document.activeElement).toBe(before)

      await act(async () => {
        cardToken({ token: null, reason: 'failed' })
        await done
      })
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(1)
      expect(focusedText()).toBe(UNAVAILABLE)
    })

    // G10a-2 (decisões do dono de 03, 06 e 07/12/2026): sem a resposta do "Pagar" não se
    // sabe se cobrou. Nunca "tente de novo" no cartão: a mensagem e "Conferir", que pergunta
    // pela tentativa daquele clique (`fetchCheckoutAttempt`).
    describe('resposta perdida e "Conferir" (relógio falso)', () => {
      const LOST = 'Não conseguimos confirmar se o pagamento passou. Não pague de novo.'
      const NOT_FOUND = 'Não encontramos pagamento nesta compra. Você pode tentar de novo.'
      const STILL = 'Ainda processando. Não feche esta página.'
      const CONFIRMING = 'Seu pagamento está sendo confirmado. Não pague de novo.'
      const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
      const lostOutcome = {
        ok: false,
        status: 0,
        message: 'Sem conexão. Confira a internet e tente de novo.',
        lost: true,
      }
      const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
      const chooseNow = async (name: string) => {
        act(() => fireEvent.click(radio(name)))
        await advance(0)
      }
      const conferir = () => screen.getByRole('button', { name: 'Conferir' })
      const clickConferir = async () => {
        act(() => fireEvent.click(conferir()))
        await advance(0)
      }
      afterEach(() => {
        vi.useRealTimers()
      })

      /** O "Pagar" sem resposta: a tela na mensagem da resposta perdida; relógio falso daqui em diante. */
      async function lost() {
        api.initiate.mockResolvedValueOnce(lostOutcome)
        const view = await renderStep()
        await choose('Cartão de crédito')
        expect(await pay()).toBe('rejeitou')
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
        return view
      }

      // Revisão do G10a-2: o painel que volta à tela depois da resposta perdida.
      test('resposta perdida, ida ao Pix e volta ao Cartão: a mesma mensagem e "Conferir" (nunca o aviso do envio)', async () => {
        await lost()
        await chooseNow('Pix')
        await chooseNow('Cartão de crédito')
        expect(cardPanel()!.textContent).toContain(LOST)
        expect(cardPanel()!.textContent).not.toContain(SENDING)
        expect(conferir()).toBeTruthy()
        expect(brickPlace()).toBeNull()
      })

      test('"Conferir" para de perguntar quando a tela de Pagamento sai', async () => {
        const view = await lost()
        await clickConferir()
        await advance(4_000)
        const asked = api.attempt.mock.calls.length
        view.unmount()
        await advance(20_000)
        expect(api.attempt.mock.calls.length).toBe(asked)
      })

      test('sem resposta: a mensagem com o foco e "Conferir", sem o Brick e sem "Tentar de novo"; o Pix mostra a mesma mensagem, sem gerar', async () => {
        await lost()
        expect(focusedText()).toBe(LOST)
        expect(conferir()).toBeTruthy()
        expect(brickPlace()).toBeNull()
        expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
        expect(guard.paying.at(-1)).toBe(true)
        await chooseNow('Pix')
        expect(within(pixPanel()).getByText(LOST)).toBeTruthy()
        expect(within(pixPanel()).queryByRole('button', { name: 'Gerar código Pix' })).toBeNull()
      })

      test('cada "Pagar" leva um código de clique novo (UUID), e o "Conferir" pergunta pelo do último', async () => {
        await lost()
        const click = sent().click as string
        expect(click).toMatch(UUID)
        await clickConferir()
        expect(api.attempt).toHaveBeenCalledWith({ cartID: 42, click })
      })

      test('"Conferir" acha a tentativa do clique → a tela a acompanha ("sendo confirmado"); paga → a Confirmação', async () => {
        await lost()
        api.attempt.mockResolvedValueOnce({ estado: 'encontrada', reference: 'ref-perdida' })
        api.status.mockResolvedValue({ ok: true, status: { estado: 'aguardando' } })
        await clickConferir()
        await advance(0)
        expect(api.status.mock.calls.map(([reference]) => reference)).toContain('ref-perdida')
        expect(cardPanel()!.textContent).toContain(CONFIRMING)
        expect(cardPanel()!.textContent).not.toContain(NOT_FOUND)
        expect(brickPlace()).toBeNull()
        api.status.mockResolvedValue({ ok: true, status: { estado: 'pago', pedido: 7 } })
        await advance(5_000)
        expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-perdida')
      })

      // A tentativa do próprio clique recusada é recusa deste cartão (não o texto da anterior).
      test('"Conferir" acha a tentativa do clique e ela é recusada → a recusa do cartão (não o texto da tentativa anterior)', async () => {
        await lost()
        api.attempt.mockResolvedValueOnce({ estado: 'encontrada', reference: 'ref-perdida' })
        api.status.mockResolvedValue({ ok: true, status: { estado: 'recusado' } })
        await clickConferir()
        await advance(0)
        expect(cardPanel()!.textContent).toContain(
          'Não foi possível aprovar o pagamento. Use outro cartão ou pague com Pix.',
        )
        expect(cardPanel()!.textContent).not.toContain('O pagamento anterior não foi concluído')
      })

      // Decisão do dono (07/12/2026): o carrinho já pago leva à Confirmação do pedido pago.
      test('"Conferir" com o carrinho já pago (ex.: o Pix aprovado) → a Confirmação do pedido pago, nunca "Não encontramos pagamento"', async () => {
        await lost()
        api.attempt.mockResolvedValueOnce({ estado: 'comprado', reference: 'ref-pix-pago' })
        api.status.mockResolvedValue({ ok: true, status: { estado: 'pago', pedido: 9 } })
        await clickConferir()
        await advance(0)
        expect(cardPanel()?.textContent ?? '').not.toContain(NOT_FOUND)
        expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-pix-pago')
      })

      // A resposta perdida no prazo da tela (100 s): o servidor já passou do corte dele
      // (`ATTEMPT_CUTOFF_MS`), e 10 s de perguntas bastam.
      test('"Conferir" sem tentativa, com a resposta perdida no prazo da tela: repete por 10 s antes de concluir; depois, "Não encontramos pagamento" e o Brick de volta', async () => {
        await lost()
        await advance(PAYMENT_DEADLINE_MS)
        await clickConferir()
        await advance(9_999)
        expect(cardPanel()!.textContent).not.toContain(NOT_FOUND)
        expect(brickPlace()).toBeNull()
        await advance(1)
        await advance(0)
        expect(focusedText()).toBe(NOT_FOUND)
        expect(brickPlace()).not.toBeNull()
        expect(api.attempt.mock.calls.length).toBeGreaterThanOrEqual(5)
        expect(guard.paying.at(-1)).toBe(false)
      })

      // Revisão do passo 1.2: a resposta perdida cedo (rede caída aos 3 s) com o pedido ainda no
      // servidor, que pode criar a tentativa até `ATTEMPT_CUTOFF_MS` depois da chegada. O
      // "Conferir" não conclui "não encontramos" antes de o servidor não poder mais criá-la.
      test('"Conferir" logo depois da resposta perdida: segue perguntando até o prazo da tela mais 10 s do envio; só então "Não encontramos pagamento"', async () => {
        await lost()
        await clickConferir()
        await advance(CHECK_WINDOW_MS)
        expect(cardPanel()!.textContent).not.toContain(NOT_FOUND)
        await advance(PAYMENT_DEADLINE_MS - 2 * CHECK_WINDOW_MS)
        expect(cardPanel()!.textContent).not.toContain(NOT_FOUND)
        expect(brickPlace()).toBeNull()
        expect(cardPanel()!.querySelector('button[aria-busy="true"]')).not.toBeNull()
        // A tentativa do clique aparece no fim: a tela a acompanha, nunca "não encontramos".
        api.attempt.mockResolvedValue({ estado: 'encontrada', reference: 'ref-tardia' })
        await advance(2_000)
        expect(cardPanel()!.textContent).toContain(CONFIRMING)
        expect(cardPanel()!.textContent).not.toContain(NOT_FOUND)
      })

      test('"Conferir" logo depois da resposta perdida e nada no servidor: "Não encontramos pagamento" só depois do prazo da tela mais 10 s do envio', async () => {
        await lost()
        await clickConferir()
        await advance(PAYMENT_DEADLINE_MS + CHECK_WINDOW_MS - 2_500)
        expect(cardPanel()!.textContent).not.toContain(NOT_FOUND)
        await advance(2_500)
        await advance(0)
        expect(focusedText()).toBe(NOT_FOUND)
        expect(brickPlace()).not.toBeNull()
      })

      test('"Conferir" que não alcança o servidor: a mesma mensagem e o "Conferir" de novo (nunca conclui nada)', async () => {
        await lost()
        api.attempt.mockResolvedValue(null)
        await clickConferir()
        await advance(0)
        expect(cardPanel()!.textContent).toContain(LOST)
        expect(cardPanel()!.textContent).not.toContain(NOT_FOUND)
        expect(conferir().getAttribute('aria-disabled')).not.toBe('true')
        expect(brickPlace()).toBeNull()
      })

      test('envio que passa de 10 s: "Ainda processando. Não feche esta página." sob o Brick, até a resposta', async () => {
        let answer!: (outcome: unknown) => void
        api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
        await renderStep()
        await choose('Cartão de crédito')
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
        let done!: Promise<unknown>
        act(() => {
          done = lastBrick()
            .settings.callbacks.onSubmit(FORM as never)
            .catch(() => undefined)
        })
        // a região do anúncio existe desde o envio, vazia (o texto entra nela e é lido)
        const region = cardPanel()!.querySelector('[data-slot="card-slow"][role="status"]')
        expect(region?.textContent).toBe('')
        await advance(9_999)
        expect(cardPanel()!.textContent).not.toContain(STILL)
        await advance(1)
        expect(cardPanel()!.querySelector('[data-slot="card-slow"]')).toBe(region)
        expect(region!.textContent).toBe(STILL)
        await act(async () => {
          answer(charged('rejected', 'cc_rejected_other_reason'))
          await done
        })
        await advance(0)
        expect(cardPanel()!.textContent).not.toContain(STILL)
      })
    })

    test('cobrado: outro "Pagar" antes de a tela sair não chama o servidor de novo', async () => {
      api.initiate.mockResolvedValue(charged('approved'))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('resolveu')
      expect(await pay()).toBe('resolveu')
      expect(api.initiate).toHaveBeenCalledTimes(1)
      expect(router.replace).toHaveBeenCalledTimes(1)
      expect(guard.paying.at(-1)).toBe(true)
    })

    test('a recusa que chega com o Pix marcado aparece na volta ao Cartão, com o foco, uma vez só', async () => {
      const answer = await sending()
      await choose('Pix')
      await answer(charged('rejected', 'cc_rejected_other_reason'))
      expect(guard.paying.at(-1)).toBe(false)
      expect(cardPanel()).toBeNull()

      await choose('Cartão de crédito')
      const text = cardRejectionMessage('cc_rejected_other_reason')
      expect(focusedText()).toBe(text)
      expect(brickPlace()).not.toBeNull()

      // já vista: segue na tela na outra volta, sem levar o foco de novo
      await choose('Pix')
      await choose('Cartão de crédito')
      expect(within(cardPanel()!).getByText(text)).toBeTruthy()
      expect(focusedText()).not.toBe(text)
    })

    // A recusa guardada do Cartão é de antes: o Pix que vai ao servidor muda o estado da
    // compra (o "sendo confirmado" ou o "frete mudou" velhos não falam mais por agora).
    test('um "Gerar código Pix" que vai ao servidor apaga a recusa guardada do Cartão', async () => {
      api.initiate.mockResolvedValueOnce(charged('rejected', 'cc_rejected_other_reason'))
      api.initiate.mockResolvedValueOnce(refused(403, ROBOT, { code: 'turnstile' }))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      await choose('Pix')
      await choose('Cartão de crédito')
      // só trocar de forma não apaga
      expect(cardPanel()!.querySelector('p[tabindex="-1"]')).not.toBeNull()

      await choose('Pix')
      act(() => fireEvent.click(screen.getByRole('button', { name: 'Gerar código Pix' })))
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(2)
      await choose('Cartão de crédito')
      expect(cardPanel()!.querySelector('p[tabindex="-1"]')).toBeNull()
      expect(brickPlace()).not.toBeNull()
    })

    test('o "Gerar código Pix" que para antes do servidor (anti-robô sem token) não apaga a recusa do Cartão', async () => {
      api.initiate.mockResolvedValueOnce(charged('rejected', 'cc_rejected_other_reason'))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      await choose('Pix')
      turnstile.getToken.mockResolvedValueOnce({ token: null, reason: 'failed' })
      act(() => fireEvent.click(screen.getByRole('button', { name: 'Gerar código Pix' })))
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(1)
      await choose('Cartão de crédito')
      expect(
        within(cardPanel()!).getByText(cardRejectionMessage('cc_rejected_other_reason')),
      ).toBeTruthy()
    })

    test('a recusa do Cartão que o cliente ainda não viu não é apagada pelo Pix: aparece na volta, com o foco', async () => {
      const answer = await sending()
      await choose('Pix')
      await answer(charged('rejected', 'cc_rejected_other_reason'))
      api.initiate.mockResolvedValueOnce(refused(403, ROBOT, { code: 'turnstile' }))
      act(() => fireEvent.click(screen.getByRole('button', { name: 'Gerar código Pix' })))
      await settle()
      expect(api.initiate).toHaveBeenCalledTimes(2)
      await choose('Cartão de crédito')
      expect(focusedText()).toBe(cardRejectionMessage('cc_rejected_other_reason'))
    })

    test('aprovado com o Pix marcado → a Confirmação do mesmo jeito', async () => {
      const answer = await sending()
      await choose('Pix')
      await answer(charged('approved'))
      expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-1')
      expect(guard.paying.at(-1)).toBe(true)
    })

    test('o painel sai da tela durante a verificação anti-robô → nada enviado, nenhuma mensagem na volta', async () => {
      let token!: (result: { token: null; reason: 'left' }) => void
      turnstile.getToken.mockImplementationOnce(() => new Promise((resolve) => (token = resolve)))
      await renderStep()
      await choose('Cartão de crédito')
      let done!: Promise<unknown>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .catch(() => 'rejeitou')
      })
      await settle()
      await choose('Pix')
      await act(async () => {
        token({ token: null, reason: 'left' })
        expect(await done).toBe('rejeitou')
      })
      await settle()
      expect(api.initiate).not.toHaveBeenCalled()
      expect(guard.paying.at(-1)).toBe(false)
      await choose('Cartão de crédito')
      expect(cardPanel()!.querySelector('p[tabindex="-1"]')).toBeNull()
    })

    test('o `initiate` lança (rede) → `paying` acaba', async () => {
      api.initiate.mockRejectedValueOnce(new TypeError('fetch failed'))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(guard.paying.at(-1)).toBe(false)
    })
  })

  test('recusado → a mensagem do status_detail com o foco e o Brick pronto para outra tentativa', async () => {
    api.initiate.mockResolvedValueOnce(charged('rejected', 'insufficient_amount'))
    api.initiate.mockResolvedValueOnce(charged('approved'))
    await renderStep()
    await choose('Cartão de crédito')
    const brick = lastBrick()
    expect(await pay()).toBe('rejeitou')
    expect(focusedText()).toBe(
      'O cartão não tem limite disponível para esta compra. Use outro cartão ou pague com Pix.',
    )
    expect(router.replace).not.toHaveBeenCalled()
    // o mesmo Brick, montado: o cliente corrige ou troca o cartão
    expect(brick.unmount).not.toHaveBeenCalled()
    expect(sdk.bricks).toHaveLength(1)
    expect(cardPanel()!.contains(brick.container)).toBe(true)
    expect(await axeViolations(cardPanel()!)).toEqual([])

    // outra tentativa: outra chamada, com token novo do Turnstile
    expect(await pay()).toBe('resolveu')
    expect(api.initiate).toHaveBeenCalledTimes(2)
    expect(sent(1).turnstileToken).toBe('token-2')
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-1')
  })

  test('recusado sem status_detail → a mensagem genérica do cartão', async () => {
    api.initiate.mockResolvedValueOnce(charged('cancelled'))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(focusedText()).toBe(cardRejectionMessage(''))
  })

  test('outro "Pagar" depois de uma recusa: a recusa antiga sai da tela enquanto o envio novo corre', async () => {
    api.initiate.mockResolvedValueOnce(charged('rejected', 'insufficient_amount'))
    let answer!: (outcome: unknown) => void
    api.initiate.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    const message = () => cardPanel()!.querySelector('p[tabindex="-1"]')
    expect(message()).not.toBeNull()

    let done!: Promise<unknown>
    act(() => {
      done = lastBrick()
        .settings.callbacks.onSubmit(FORM as never)
        .catch(() => undefined)
    })
    await settle()
    expect(api.initiate).toHaveBeenCalledTimes(2)
    expect(message()).toBeNull()
    // o mesmo Brick segue montado, com o envio dele
    expect(sdk.bricks).toHaveLength(1)
    await act(async () => {
      answer(charged('approved'))
      await done
    })
  })

  // Teto de recusas (decisão 4 da parte 6): 3 na conta ou 10 no IP numa hora pausam o cartão; o Pix segue.
  describe('o cartão pausado pelo teto de recusas', () => {
    const tryAgain = () => screen.queryByRole('button', { name: 'Tentar de novo' })

    test('429 `cartao_pausado` → a mensagem do servidor com o foco, sem o formulário do cartão nem "Tentar de novo"', async () => {
      api.initiate.mockResolvedValueOnce(refused(429, CARD_PAUSED, { code: 'cartao_pausado' }))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(CARD_PAUSED)
      expect(brickPlace()).toBeNull()
      expect(tryAgain()).toBeNull()
      expect(router.replace).not.toHaveBeenCalled()
      expect(guard.paying.at(-1)).toBe(false)
      expect(await axeViolations(cardPanel()!)).toEqual([])
    })

    test('a recusa que pausou o cartão → a mensagem da pausa no lugar da recusa, sem o formulário', async () => {
      api.initiate.mockResolvedValueOnce({
        ...charged('rejected', 'cc_rejected_other_reason'),
        cardPaused: true,
      })
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(CARD_PAUSED)
      expect(brickPlace()).toBeNull()
      expect(tryAgain()).toBeNull()
    })

    // O pagamento pode ter sido aprovado (erro técnico, pagamento igual): antes do Pix, conferir.
    test.each(['processing_error', 'cc_rejected_duplicated_payment'])(
      'a recusa que pausou pede para conferir (%s) → conferir no app antes de pagar de novo',
      async (statusDetail) => {
        api.initiate.mockResolvedValueOnce({
          ...charged('rejected', statusDetail),
          cardPaused: true,
        })
        await renderStep()
        await choose('Cartão de crédito')
        expect(await pay()).toBe('rejeitou')
        expect(focusedText()).toBe(CARD_PAUSED_CHECK)
        expect(brickPlace()).toBeNull()
      },
    )

    test('a recusa sem a pausa segue com o formulário (a 1ª e a 2ª recusa)', async () => {
      api.initiate.mockResolvedValueOnce(charged('rejected', 'cc_rejected_other_reason'))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(refusalMessage('banco'))
      expect(brickPlace()).not.toBeNull()
    })

    test('pausado, o Pix segue: trocar para Pix mostra "Gerar código Pix"', async () => {
      api.initiate.mockResolvedValueOnce(refused(429, CARD_PAUSED, { code: 'cartao_pausado' }))
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      await choose('Pix')
      expect(screen.getByRole('button', { name: 'Gerar código Pix' })).toBeTruthy()
    })

    // P-1190: acabada a pausa com a aba aberta, o cartão só voltava recarregando a página.
    describe('o fim da pausa (temporizador falso)', () => {
      const AGAIN = 'Tentar o cartão de novo'
      const again = () => screen.queryByRole('button', { name: AGAIN })
      const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      })
      afterEach(() => {
        vi.useRealTimers()
      })
      /** O Cartão marcado e o "Pagar" com a resposta dada, no relógio falso. */
      async function pausedOnFakeClock(reply: unknown) {
        api.initiate.mockResolvedValueOnce(reply)
        render(tree())
        act(() => checkout.save({ cpf: CPF }))
        await advance(0)
        act(() => fireEvent.click(radio('Cartão de crédito')))
        await advance(0)
        await act(
          async () =>
            void lastBrick()
              .settings.callbacks.onSubmit(FORM)
              .catch(() => {}),
        )
        await advance(0)
      }

      test.each([
        ['429 `cartao_pausado`', refused(429, CARD_PAUSED, { code: 'cartao_pausado' })],
        [
          'a recusa que pausou',
          { ...charged('rejected', 'cc_rejected_other_reason'), cardPaused: true },
        ],
      ])(
        '%s: só depois da hora inteira da pausa, "Tentar o cartão de novo", que traz o Brick de volta',
        async (_, reply) => {
          await pausedOnFakeClock(reply)
          expect(focusedText()).toBe(CARD_PAUSED)
          await advance(60 * 60_000 - 1)
          expect(again()).toBeNull()
          expect(brickPlace()).toBeNull()
          await advance(1)
          expect(again()).not.toBeNull()
          // o botão aparece sem tirar o foco da mensagem
          expect(focusedText()).toBe(CARD_PAUSED)

          const bricks = sdk.bricks.length
          act(() => fireEvent.click(again()!))
          await advance(0)
          expect(again()).toBeNull()
          expect(cardPanel()!.textContent).not.toContain(CARD_PAUSED)
          expect(brickPlace()).not.toBeNull()
          expect(sdk.bricks.length).toBe(bricks + 1)
          expect(document.activeElement).toBe(cardPanel())
        },
      )

      test('a aba volta à vista depois da hora (o relógio andou com o aparelho dormindo): o botão na hora', async () => {
        await pausedOnFakeClock(refused(429, CARD_PAUSED, { code: 'cartao_pausado' }))
        // o relógio anda sem os temporizadores (aparelho dormindo)
        vi.setSystemTime(Date.now() + 61 * 60_000)
        expect(again()).toBeNull()
        act(() => void document.dispatchEvent(new Event('visibilitychange')))
        expect(again()).not.toBeNull()
        // o axe não roda no relógio falso
        vi.useRealTimers()
        expect(await axeViolations(cardPanel()!)).toEqual([])
      })
    })
  })

  // P-1112 (opção 1 do dono): o 503 da tentativa anterior não confirmada tem código próprio; a
  // tela, sem o Brick nem botão, pergunta à rota só de leitura do pagamento anterior.
  describe('503 `conferindo_anterior` (o pagamento anterior)', () => {
    const PREVIOUS = 'Estamos conferindo seu pagamento anterior. Não pague de novo.'
    const FREE = 'O pagamento anterior não foi concluído. Você pode pagar com o cartão ou com Pix.'
    const LOST = 'Não conseguimos confirmar se o pagamento passou. Não pague de novo.'
    const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
    const buttons = () =>
      within(cardPanel()!)
        .queryAllByRole('button')
        .map((b) => b.textContent)
    const notice = () => cardPanel()!.querySelector('[data-slot="card-notice"]')!.textContent
    let visibility: DocumentVisibilityState
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      visibility = 'visible'
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => visibility,
      })
    })
    afterEach(() => {
      vi.useRealTimers()
      Reflect.deleteProperty(document, 'visibilityState')
    })

    /** O Cartão marcado e o "Pagar" recusado com o 503 do pagamento anterior, no relógio falso. */
    async function refusedPrevious() {
      api.initiate.mockResolvedValueOnce(refused(503, PREVIOUS, { code: 'conferindo_anterior' }))
      render(tree())
      act(() => checkout.save({ cpf: CPF }))
      await advance(0)
      act(() => fireEvent.click(radio('Cartão de crédito')))
      await advance(0)
      await act(
        async () =>
          void lastBrick()
            .settings.callbacks.onSubmit(FORM)
            .catch(() => {}),
      )
      await advance(0)
    }

    test('a mensagem do servidor com o foco, sem o Brick nem botão; pergunta pelo carrinho na hora e a cada 5 s, sem pagar de novo', async () => {
      await refusedPrevious()
      expect(focusedText()).toBe(PREVIOUS)
      expect(brickPlace()).toBeNull()
      expect(buttons()).toEqual([])
      expect(api.previous).toHaveBeenCalledTimes(1)
      expect(api.previous.mock.calls[0]![0]).toBe(42)
      await advance(5_000)
      expect(api.previous).toHaveBeenCalledTimes(2)
      await advance(60_000)
      expect(api.previous).toHaveBeenCalledTimes(14)
      expect(api.initiate).toHaveBeenCalledTimes(1)
      expect(buttons()).toEqual([])
      // O Pix também não gera enquanto a tela pergunta: a mesma mensagem.
      act(() => fireEvent.click(radio('Pix')))
      await advance(0)
      expect(screen.queryByRole('button', { name: 'Gerar código Pix' })).toBeNull()
      expect(document.querySelector('[data-slot="pix-panel"]')!.textContent).toContain(PREVIOUS)
    })

    test('aba escondida: para de perguntar; ao voltar, pergunta na hora', async () => {
      await refusedPrevious()
      visibility = 'hidden'
      act(() => void document.dispatchEvent(new Event('visibilitychange')))
      await advance(20_000)
      expect(api.previous).toHaveBeenCalledTimes(1)
      visibility = 'visible'
      act(() => void document.dispatchEvent(new Event('visibilitychange')))
      await advance(0)
      expect(api.previous).toHaveBeenCalledTimes(2)
    })

    test('`livre` → o texto do dono, anunciado sem mexer no foco, e "Tentar de novo" traz o Brick; a pergunta para', async () => {
      await refusedPrevious()
      api.previous.mockResolvedValue({ estado: 'livre' })
      await advance(5_000)
      expect(cardPanel()!.textContent).toContain(FREE)
      expect(focusedText()).toBe(FREE)
      expect(notice()).toBe(FREE)
      expect(buttons()).toEqual(['Tentar de novo'])
      const asked = api.previous.mock.calls.length
      await advance(30_000)
      expect(api.previous).toHaveBeenCalledTimes(asked)
      const bricks = sdk.bricks.length
      act(() => fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' })))
      await advance(0)
      expect(brickPlace()).not.toBeNull()
      expect(sdk.bricks.length).toBe(bricks + 1)
      expect(cardPanel()!.textContent).not.toContain(FREE)
      expect(document.activeElement).toBe(cardPanel())
    })

    test('`comprado` → a Confirmação da tentativa que comprou o carrinho', async () => {
      await refusedPrevious()
      api.previous.mockResolvedValue({ estado: 'comprado', reference: 'ref-paga' })
      await advance(5_000)
      expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-paga')
    })

    test('2 min 30 s em `conferindo` → a resposta perdida e "Conferir" (nunca o Brick); "Conferir" pergunta de novo, com o foco na mensagem', async () => {
      await refusedPrevious()
      await advance(149_999)
      expect(buttons()).toEqual([])
      await advance(1)
      await advance(0)
      expect(cardPanel()!.textContent).toContain(LOST)
      expect(notice()).toBe(LOST)
      expect(brickPlace()).toBeNull()
      expect(buttons()).toEqual(['Conferir'])
      const asked = api.previous.mock.calls.length
      await advance(30_000)
      expect(api.previous).toHaveBeenCalledTimes(asked)

      // O clique leva o foco ao botão, que sai da tela: o foco vai à mensagem.
      const confer = screen.getByRole('button', { name: 'Conferir' })
      act(() => confer.focus())
      act(() => fireEvent.click(confer))
      await advance(0)
      expect(api.previous).toHaveBeenCalledTimes(asked + 1)
      expect(focusedText()).toBe(PREVIOUS)
      expect(buttons()).toEqual([])
      api.previous.mockResolvedValue({ estado: 'livre' })
      await advance(5_000)
      expect(buttons()).toEqual(['Tentar de novo'])
    })

    test('sem violações do axe enquanto pergunta', async () => {
      await refusedPrevious()
      // o axe não roda no relógio falso
      vi.useRealTimers()
      expect(await axeViolations(cardPanel()!)).toEqual([])
    })

    test('sem violações do axe com o "Conferir"', async () => {
      await refusedPrevious()
      await advance(150_000)
      await advance(0)
      expect(buttons()).toEqual(['Conferir'])
      vi.useRealTimers()
      expect(await axeViolations(cardPanel()!)).toEqual([])
    })
  })

  describe('total_mudou', () => {
    /** As 3 velas, R$ 90,00: o carrinho lido de novo. */
    const MORE = [{ ...VELA, quantity: 3, lineCents: 9000 }]
    const totalChanged = () =>
      api.initiate.mockResolvedValueOnce(
        refused(409, CHANGED, { code: 'total_mudou', details: { cents: 9000 } }),
      )

    test('total novo no resumo e "Confirmar", sem cobrar; confirmar monta o Brick com o valor novo e paga com ele', async () => {
      totalChanged()
      api.initiate.mockResolvedValueOnce(charged('approved'))
      plugin.refreshCart.mockImplementationOnce(async () => {
        guard.lines = MORE
        checkout.save({})
      })
      await renderStep()
      await choose('Cartão de crédito')
      const first = lastBrick()
      expect(await pay()).toBe('rejeitou')

      expect(focusedText()).toBe(CHANGED)
      expect(plugin.refreshCart).toHaveBeenCalledTimes(1)
      expect(summaryTotal()).toMatch(/R\$\s114,90/)
      // nada a pagar antes de confirmar: o Brick saiu
      expect(first.unmount).toHaveBeenCalledTimes(1)
      expect(brickPlace()).toBeNull()
      expect(api.initiate).toHaveBeenCalledTimes(1)
      // nenhum Brick montado com o valor novo antes do "Confirmar"
      expect(sdk.bricks).toHaveLength(1)

      act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Confirmar' })))
      await settle()
      expect(document.activeElement).toBe(cardPanel())
      expect(lastBrick()).not.toBe(first)
      expect(lastBrick().settings.initialization.amount).toBe(114.9)
      expect(within(cardPanel()!).queryByRole('button', { name: 'Confirmar' })).toBeNull()

      expect(await pay()).toBe('resolveu')
      expect(api.initiate).toHaveBeenCalledTimes(2)
      expect(sent(1)).toMatchObject({ seenProductsCents: 9000, turnstileToken: 'token-2' })
    })

    // Decisão do dono (07/12/2026): o total novo dos produtos também fica marcado até o
    // "Confirmar" dele (`productsConfirm`), como o frete: nunca cobra sem "Confirmar".
    const generatePix = () =>
      act(() => fireEvent.click(screen.getByRole('button', { name: 'Gerar código Pix' })))
    const confirmCard = async () => {
      act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Confirmar' })))
      await settle()
    }
    const refreshesToMore = () =>
      plugin.refreshCart.mockImplementationOnce(async () => {
        guard.lines = MORE
        checkout.save({})
      })

    test('o Pix pediu "Confirmar" do total e a cliente trocou para o Cartão: o "Pagar" mostra a mesma mensagem e "Confirmar", sem ir ao servidor', async () => {
      totalChanged()
      refreshesToMore()
      api.initiate.mockResolvedValueOnce(charged('approved'))
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()

      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(api.initiate).toHaveBeenCalledTimes(1)
      // nem o anti-robô: nenhum desafio antes de a cliente saber que precisa confirmar
      expect(turnstile.getToken).toHaveBeenCalledTimes(1)
      expect(within(cardPanel()!).getByText(CHANGED)).toBeTruthy()

      await confirmCard()
      expect(await pay()).toBe('resolveu')
      expect(sent(1)).toMatchObject({ seenProductsCents: 9000 })
      // confirmado: a marca sai do estado
      expect(checkout.productsConfirm).toBeNull()
    })

    // /code-review (07/12/2026): a marca do servidor é gravada antes de o carrinho ser relido; o
    // código Pix na tela não a troca pela da tela com o total de antes.
    test('código Pix na tela e o Cartão recebe total_mudou: a marca do servidor fica, e o Pix mostra a mensagem dele', async () => {
      api.initiate.mockResolvedValueOnce({
        ok: true,
        reference: 'ref-pix',
        status: 'pending',
        pix: {
          qrCode: 'codigo-pix',
          qrCodeBase64: 'iVBORw0KGgo=',
          expiresAt: '2099-01-01T00:00:00.000Z',
          totalCents: 8190,
        },
      })
      totalChanged()
      // A releitura do carrinho demora (a rede): a marca do servidor já está gravada, e a tela
      // se desenha com as linhas de antes no meio-tempo.
      let finishRefresh!: () => void
      plugin.refreshCart.mockImplementationOnce(
        () =>
          new Promise<undefined>((resolve) => {
            finishRefresh = () => {
              guard.lines = MORE
              checkout.save({})
              resolve(undefined)
            }
          }),
      )
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()

      await choose('Cartão de crédito')
      let done!: Promise<unknown>
      act(() => {
        done = lastBrick()
          .settings.callbacks.onSubmit(FORM as never)
          .catch(() => undefined)
      })
      await settle()
      await act(async () => {
        finishRefresh()
        await done
      })
      await settle()
      expect(checkout.productsConfirm).toEqual({ cents: 9000, message: CHANGED })
      await choose('Pix')
      expect(screen.getByText(CHANGED)).toBeTruthy()
      expect(screen.queryByText(/O valor dos produtos mudou/)).toBeNull()
    })

    // Texto do dono (07/12/2026), com o total da forma à vista: no Cartão, o total do cartão.
    test('o carrinho mudou com o QR na tela (marca da tela): o "Pagar" do Cartão diz o total do cartão e pede "Confirmar", sem ir ao servidor', async () => {
      api.initiate.mockResolvedValueOnce({
        ok: true,
        reference: 'ref-pix',
        status: 'pending',
        pix: {
          qrCode: 'codigo-pix',
          qrCodeBase64: 'iVBORw0KGgo=',
          expiresAt: '2099-01-01T00:00:00.000Z',
          totalCents: 8190,
        },
      })
      api.initiate.mockResolvedValueOnce(charged('approved'))
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()
      act(() => {
        guard.lines = MORE
        checkout.save({})
      })
      await settle()
      expect(checkout.productsConfirm).toEqual({ cents: 9000 })

      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(api.initiate).toHaveBeenCalledTimes(1)
      // R$ 90,00 + R$ 24,90 do PAC: o total do cartão, o mesmo do resumo
      expect(focusedText()).toMatch(
        /^O valor dos produtos mudou\. O novo total é R\$\s114,90\. Confira e confirme\.$/,
      )

      await confirmCard()
      expect(checkout.productsConfirm).toBeNull()
      expect(await pay()).toBe('resolveu')
      expect(sent(1)).toMatchObject({ seenProductsCents: 9000 })
    })

    test('F5 com o total novo não confirmado: a marca sobrevive, e nem o Cartão nem o Pix vão ao servidor antes do "Confirmar"', async () => {
      totalChanged()
      refreshesToMore()
      await renderStep()
      await choose('Pix')
      await generatePix()
      await settle()
      cleanup()

      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(within(cardPanel()!).getByText(CHANGED)).toBeTruthy()
      await choose('Pix')
      await generatePix()
      await settle()
      expect(screen.getByText(CHANGED)).toBeTruthy()
      expect(api.initiate).toHaveBeenCalledTimes(1)
    })

    test('o carrinho mudou de novo depois da marca (o resumo já tem outro total): a marca velha sai e o "Pagar" vai ao servidor, que confere o total do resumo', async () => {
      totalChanged()
      refreshesToMore()
      api.initiate.mockResolvedValueOnce(charged('approved'))
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(checkout.productsConfirm).toEqual({ cents: 9000, message: CHANGED })
      // Outra aba mudou o carrinho de novo: o resumo mostra o total de agora (4 velas).
      act(() => {
        guard.lines = [{ ...VELA, quantity: 4, lineCents: 12000 }]
        checkout.save({})
      })
      await settle()

      expect(await pay()).toBe('resolveu')
      expect(api.initiate).toHaveBeenCalledTimes(2)
      expect(sent(1)).toMatchObject({ seenProductsCents: 12000 })
      expect(checkout.productsConfirm).toBeNull()
    })

    test('a marca do total no navegador guarda só o total e a mensagem, nada da cliente', async () => {
      totalChanged()
      refreshesToMore()
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')

      const stored = JSON.parse(sessionStorage.getItem('checkout')!) as {
        productsConfirm?: unknown
      }
      expect(stored.productsConfirm).toEqual({ cents: 9000, message: CHANGED })
    })

    test('a marca do total gravada fora do formato apaga o estado gravado (a Entrega de novo), nunca cobra sem ela', async () => {
      sessionStorage.setItem(
        'checkout',
        JSON.stringify({
          ...JSON.parse(sessionStorage.getItem('checkout')!),
          productsConfirm: { cents: 9000, message: 'x'.repeat(301) },
        }),
      )
      await renderStep()
      expect(checkout.delivery).toBeNull()
      expect(checkout.productsConfirm).toBeNull()
    })

    test('o carrinho relido não soma o total do servidor → sem "Confirmar": o erro e o Brick para tentar de novo', async () => {
      totalChanged()
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(GENERIC)
      expect(within(cardPanel()!).queryByRole('button', { name: 'Confirmar' })).toBeNull()
      expect(lastBrick().unmount).not.toHaveBeenCalled()
      expect(brickPlace()).toBeTruthy()
    })
  })

  test('frete_mudou → o frete novo gravado e "Confirmar"; confirmar monta o Brick com o Total novo', async () => {
    const message = 'O frete mudou para R$ 31,90. Confira o novo total e confirme.'
    api.initiate.mockResolvedValueOnce(
      refused(409, message, { code: 'frete_mudou', details: { cents: 3190 } }),
    )
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(focusedText()).toBe(message)
    expect(checkout.shipping?.seenCents).toBe(3190)
    expect(brickPlace()).toBeNull()
    expect(sdk.bricks).toHaveLength(1)
    act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Confirmar' })))
    await settle()
    expect(lastBrick().settings.initialization.amount).toBe(91.9)
  })

  test('frete_mudou com o prazo da cotação nova: o prazo novo fica gravado com o frete novo', async () => {
    api.initiate.mockResolvedValueOnce(
      refused(409, 'O frete mudou para R$ 31,90. Confira o novo total e confirme.', {
        code: 'frete_mudou',
        details: { cents: 3190, prazoMin: 8, prazoMax: 11, chegaAte: '2026-12-16' },
      }),
    )
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(checkout.shipping).toMatchObject({
      seenCents: 3190,
      minDays: 8,
      maxDays: 11,
      chegaAte: '2026-12-16',
    })
  })

  test('409 sem código (carrinho já comprado) → o carrinho é lido de novo (comprado, a guarda o tira do navegador) e "Voltar ao carrinho", sem o Brick', async () => {
    const message = 'Este carrinho já foi comprado.'
    api.initiate.mockResolvedValueOnce(refused(409, message))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(plugin.refreshCart).toHaveBeenCalledTimes(1)
    expect(focusedText()).toBe(message)
    expect(
      within(cardPanel()!).getByRole('link', { name: 'Voltar ao carrinho' }).getAttribute('href'),
    ).toBe('/carrinho')
    expect(brickPlace()).toBeNull()
  })

  test('409 sem código e o carrinho não pôde ser lido de novo → a mensagem e "Voltar ao carrinho" do mesmo jeito', async () => {
    const message = 'Este carrinho já foi comprado.'
    api.initiate.mockResolvedValueOnce(refused(409, message))
    plugin.refreshCart.mockRejectedValueOnce(new Error('Failed to fetch cart'))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(plugin.refreshCart).toHaveBeenCalledTimes(1)
    expect(focusedText()).toBe(message)
    const back = within(cardPanel()!).getByRole('link', { name: 'Voltar ao carrinho' })
    // Numa carga nova da página: o carrinho é lido do servidor de novo e, comprado, sai com
    // o aviso; pelo roteador, o `/carrinho` mostraria as linhas compradas que estão na memória.
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    act(() => void back.dispatchEvent(click))
    expect(click.defaultPrevented).toBe(true)
    expect(assign).toHaveBeenCalledExactlyOnceWith('/carrinho')
    // Ctrl/Cmd/Shift/Alt + clique é do navegador (aba ou janela nova): a tela não se mete.
    for (const key of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey']) {
      const modified = new MouseEvent('click', { bubbles: true, cancelable: true, [key]: true })
      act(() => void back.dispatchEvent(modified))
    }
    expect(assign).toHaveBeenCalledTimes(1)
  })

  test('frete_indisponivel → volta à Entrega', async () => {
    const message = 'Esta forma de envio não está mais disponível para o seu CEP. Escolha outra.'
    api.initiate.mockResolvedValueOnce(refused(409, message, { code: 'frete_indisponivel' }))
    await renderStep()
    await choose('Cartão de crédito')
    // nada foi pago: o Brick não pode ouvir "deu certo"
    expect(await pay()).toBe('rejeitou')
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
    // G11b: a Entrega abre com o erro e o foco no CEP.
    expect(checkout.takeFocusRequest()).toEqual({ field: 'postalCode', message })
    expect(cardPanel()!.querySelector('p[tabindex="-1"]')).toBeNull()
    expect(guard.paying.at(-1)).toBe(false)
  })

  // G11b (B5): o 502 do servidor sem código (a recusa do MP na criação ou o erro antes dele:
  // nada cobrado) deixa tentar de novo; o 5xx sem resposta legível não se sabe: "Conferir".
  test('502 sem código (nada cobrado) → a mensagem do servidor com o foco e o Brick pronto', async () => {
    const message = 'Não foi possível iniciar o pagamento. Tente de novo.'
    api.initiate.mockResolvedValueOnce(refused(502, message))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(focusedText()).toBe(message)
    expect(brickPlace()).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Conferir' })).toBeNull()
    expect(guard.paying.at(-1)).toBe(false)
  })

  test('5xx sem resposta legível (`lost`) → "Não pague de novo" e "Conferir", sem o Brick', async () => {
    api.initiate.mockResolvedValueOnce({
      ok: false,
      status: 503,
      message: 'Não foi possível iniciar o pagamento. Tente de novo.',
      lost: true,
    })
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(focusedText()).toBe(
      'Não conseguimos confirmar se o pagamento passou. Não pague de novo.',
    )
    expect(screen.getByRole('button', { name: 'Conferir' })).toBeTruthy()
    expect(brickPlace()).toBeNull()
  })

  test('outra recusa do servidor (Turnstile recusado) → a mensagem dele, o Brick pronto', async () => {
    api.initiate.mockResolvedValueOnce(refused(403, ROBOT, { code: 'turnstile' }))
    await renderStep()
    await choose('Cartão de crédito')
    expect(await pay()).toBe('rejeitou')
    expect(focusedText()).toBe(ROBOT)
    expect(brickPlace()).toBeTruthy()
  })

  describe('a tentativa em curso (`confirmando`, `em_andamento`): a tela espera por ela', () => {
    /** A tentativa que o servidor diz estar em curso (`details.reference`). */
    const ONGOING = 'ref-em-curso'
    const CONFIRMING = 'Seu pagamento está sendo confirmado. Não pague de novo.'
    const IN_PROGRESS =
      'Seu pagamento anterior ainda está em andamento. Aguarde um instante antes de tentar de novo.'
    const RECEIVED =
      'Seu pagamento foi recebido pelo Mercado Pago, mas houve uma falha ao registrá-lo aqui. Não pague de novo: o pedido será confirmado em instantes.'
    const details = { details: { reference: ONGOING } }
    /** O 409 `confirmando` e o 502 do cartão cobrado e não registrado (agora `confirmando`). */
    const CONFIRMING_OUTCOMES = {
      '409 `confirmando`': refused(409, CONFIRMING, { code: 'confirmando', ...details }),
      '502 "pagamento recebido"': refused(502, RECEIVED, { code: 'confirmando', ...details }),
    }
    const confirmingCases = Object.entries(CONFIRMING_OUTCOMES)
    const actions = () =>
      [
        ...within(cardPanel()!).queryAllByRole('button'),
        ...within(cardPanel()!).queryAllByRole('link'),
      ].map((element) => element.textContent)
    const checked = () => api.status.mock.calls.map(([reference]) => reference)
    const attemptState = (estado: string) =>
      api.status.mockResolvedValue({ ok: true, status: { estado } })
    /** A espera acabou sem confirmação: a recusa genérica do cartão, ou o "não conferido". */
    const REJECTED = 'Não foi possível aprovar o pagamento. Use outro cartão ou pague com Pix.'
    /**
     * A espera de uma tentativa ANTERIOR (a do 409) acabou sem cobrar: este cartão nunca foi
     * recusado (texto do dono, 07/12/2026).
     */
    const EARLIER =
      'O pagamento anterior não foi concluído. Você pode pagar com o cartão ou com Pix.'
    /**
     * A espera do cartão que acaba sem notícia (decisão do dono, 07/12/2026): nunca "tente de
     * novo" no cartão sem saber se cobrou; a mensagem da resposta perdida e "Conferir".
     */
    const LOST = 'Não conseguimos confirmar se o pagamento passou. Não pague de novo.'
    /** A mensagem à vista no painel (o parágrafo que recebe o foco). */
    const message = () => cardPanel()!.querySelector('p[tabindex="-1"]')?.textContent
    /** O que o leitor de tela ouve sem o foco mudar. */
    const notice = () => cardPanel()!.querySelector('[data-slot="card-notice"]')
    const tryAgain = () =>
      act(() =>
        fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Tentar de novo' })),
      )
    /** O estado da tentativa em curso só chega quando o teste mandar: a espera fica à vista. */
    function pendingState() {
      let answer!: (reply: unknown) => void
      api.status.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      return (reply: unknown) => act(async () => answer(reply))
    }

    test.each(confirmingCases)(
      '%s → o Brick sai: a mensagem com o foco, sem "Pagar" nem outro botão; a espera confere aquela referência',
      async (_, outcome) => {
        api.initiate.mockResolvedValueOnce(outcome)
        await renderStep()
        await choose('Cartão de crédito')
        const first = lastBrick()
        expect(await pay()).toBe('rejeitou')
        expect(focusedText()).toBe(outcome.message)
        expect(first.unmount).toHaveBeenCalledTimes(1)
        expect(brickPlace()).toBeNull()
        expect(sdk.bricks).toHaveLength(1)
        expect(screen.queryByRole('button', { name: 'Pagar' })).toBeNull()
        expect(actions()).toEqual([])
        expect(checked()).toEqual([ONGOING])
        expect(router.replace).not.toHaveBeenCalled()
        expect(await axeViolations(cardPanel()!)).toEqual([])
      },
    )

    test.each(
      confirmingCases.flatMap(([name, outcome]) =>
        ['pago', 'em_analise', 'conferindo'].map((estado) => [name, estado, outcome] as const),
      ),
    )('%s, a tentativa em curso %s → a Confirmação dela', async (_, estado, outcome) => {
      attemptState(estado)
      api.initiate.mockResolvedValueOnce(outcome)
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      expect(router.replace).toHaveBeenCalledExactlyOnceWith(`/checkout/confirmacao/${ONGOING}`)
      expect(api.initiate).toHaveBeenCalledTimes(1)
    })

    test.each(['recusado', 'cancelado', 'expirado'])(
      'a tentativa anterior (409) %s → o texto da tentativa anterior (nunca a recusa do cartão) e "Tentar de novo", que traz o Brick de volta',
      async (estado) => {
        attemptState(estado)
        api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['409 `confirmando`'])
        api.initiate.mockResolvedValueOnce(charged('approved'))
        await renderStep()
        await choose('Cartão de crédito')
        expect(await pay()).toBe('rejeitou')
        expect(message()).toBe(EARLIER)
        expect(actions()).toEqual(['Tentar de novo'])
        expect(brickPlace()).toBeNull()
        expect(router.replace).not.toHaveBeenCalled()

        tryAgain()
        await settle()
        expect(document.activeElement).toBe(cardPanel())
        expect(sdk.bricks).toHaveLength(2)
        expect(brickPlace()).toBeTruthy()
        expect(cardPanel()!.textContent).not.toContain(CONFIRMING)
        expect(cardPanel()!.textContent).not.toContain(EARLIER)
        expect(actions()).toEqual([])

        // outra tentativa: outra chamada, com token novo do Turnstile
        expect(await pay()).toBe('resolveu')
        expect(sent(1).turnstileToken).toBe('token-2')
        expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/confirmacao/ref-1')
      },
    )

    // 409: a tentativa é anterior (este cartão nunca foi recusado); 502: é a deste clique.
    const endedText = { '409 `confirmando`': EARLIER, '502 "pagamento recebido"': REJECTED }
    test.each(
      confirmingCases.flatMap(([name, outcome]) =>
        ['recusado', 'cancelado', 'expirado'].map(
          (estado) => [name, estado, outcome, endedText[name as keyof typeof endedText]] as const,
        ),
      ),
    )(
      '%s, a tentativa em curso %s → a mensagem dela sai e entra o que houve, anunciado sem mexer no foco, com "Tentar de novo"',
      async (_, estado, outcome, ended) => {
        const answer = pendingState()
        api.initiate.mockResolvedValueOnce(outcome)
        await renderStep()
        await choose('Cartão de crédito')
        expect(await pay()).toBe('rejeitou')
        expect(message()).toBe(outcome.message)
        expect(notice()!.textContent).toBe('')
        expect(actions()).toEqual([])
        // o cliente saiu da mensagem: o fim da espera não traz o foco de volta
        act(() => radio('Pix').focus())

        await answer({ ok: true, status: { estado } })
        expect(message()).toBe(ended)
        expect(cardPanel()!.textContent).not.toContain(outcome.message)
        expect(notice()!.textContent).toBe(ended)
        expect(document.activeElement).toBe(radio('Pix'))
        expect(actions()).toEqual(['Tentar de novo'])
        expect(brickPlace()).toBeNull()
        expect(router.replace).not.toHaveBeenCalled()
        expect(await axeViolations(cardPanel()!)).toEqual([])
      },
    )

    test('a referência que o servidor não conhece (404) → a mensagem da resposta perdida no lugar, anunciada, com "Conferir" (nunca "Tentar de novo")', async () => {
      const answer = pendingState()
      api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['502 "pagamento recebido"'])
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(message()).toBe(RECEIVED)

      await answer({ ok: false, httpStatus: 404 })
      expect(message()).toBe(LOST)
      expect(cardPanel()!.textContent).not.toContain(RECEIVED)
      expect(notice()!.textContent).toBe(LOST)
      expect(actions()).toEqual(['Conferir'])
      expect(brickPlace()).toBeNull()
      expect(checked()).toEqual([ONGOING])
    })

    // O `em_andamento` sem referência não tem o que esperar: a mensagem com o Brick pronto.
    test.each([
      // "sendo confirmado" sem a tentativa indicada: não há o que esperar e pode ter cobrado
      // (decisão do dono, 07/12/2026): a resposta perdida e "Conferir", nunca "Tentar de novo".
      [
        '`confirmando` sem referência',
        refused(409, CONFIRMING, { code: 'confirmando' }),
        ['Conferir'],
        LOST,
      ],
      [
        '`em_andamento` sem referência',
        refused(409, IN_PROGRESS, { code: 'em_andamento' }),
        [],
        IN_PROGRESS,
      ],
    ])(
      'depois de uma espera que acabou em recusa, outra tentativa recusada (%s) mostra a mensagem dela, não o fim da espera anterior',
      async (_, second, buttons, shown) => {
        attemptState('recusado')
        api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['502 "pagamento recebido"'])
        api.initiate.mockResolvedValueOnce(second)
        await renderStep()
        await choose('Cartão de crédito')
        expect(await pay()).toBe('rejeitou')
        expect(message()).toBe(REJECTED)

        tryAgain()
        await settle()
        expect(await pay()).toBe('rejeitou')
        expect(focusedText()).toBe(shown)
        expect(cardPanel()!.textContent).not.toContain(REJECTED)
        expect(notice()!.textContent).toBe('')
        expect(actions()).toEqual(buttons)
        expect(checked()).toEqual([ONGOING])
      },
    )

    describe('o minuto do `confirmando` (temporizador falso)', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      })
      afterEach(() => {
        vi.useRealTimers()
      })
      const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
      /** O Cartão marcado e o "Pagar" recusado com o 409 `confirmando`, no relógio falso. */
      async function refusedOnFakeClock() {
        api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['409 `confirmando`'])
        render(tree())
        act(() => checkout.save({ cpf: CPF }))
        await advance(0)
        act(() => fireEvent.click(radio('Cartão de crédito')))
        await advance(0)
        await act(
          async () =>
            void lastBrick()
              .settings.callbacks.onSubmit(FORM)
              .catch(() => {}),
        )
        await advance(0)
        expect(focusedText()).toBe(CONFIRMING)
        expect(actions()).toEqual([])
      }

      test.each([
        ['`aguardando`', { ok: true, status: { estado: 'aguardando' } }],
        ['rede caída', { ok: false, httpStatus: 0 }],
      ])(
        '2 min 30 s sem confirmação (%s): confere uma última vez e mostra a mensagem da resposta perdida com "Conferir" (nunca "Tentar de novo")',
        async (_, reply) => {
          api.status.mockResolvedValue(reply)
          await refusedOnFakeClock()

          await advance(149_999)
          expect(message()).toBe(CONFIRMING)
          expect(notice()!.textContent).toBe('')
          expect(actions()).toEqual([])
          expect(brickPlace()).toBeNull()
          await advance(1)
          expect(message()).toBe(LOST)
          expect(cardPanel()!.textContent).not.toContain(CONFIRMING)
          expect(notice()!.textContent).toBe(LOST)
          expect(actions()).toEqual(['Conferir'])
          expect(brickPlace()).toBeNull()
          // 1 na hora + 29 a cada 5 s + a última, todas da tentativa em curso
          expect(checked()).toEqual(Array.from({ length: 31 }, () => ONGOING))
          expect(router.replace).not.toHaveBeenCalled()
          await advance(60_000)
          expect(checked()).toHaveLength(31)

          // o Pix também não gera nada: a tentativa pode ter cobrado
          expect(guard.paying.at(-1)).toBe(true)
          act(() => fireEvent.click(radio('Pix')))
          await advance(0)
          const pix = document.querySelector<HTMLElement>('[data-slot="pix-panel"]')!
          expect(within(pix).getByText(LOST)).toBeTruthy()
          expect(within(pix).queryByRole('button', { name: 'Gerar código Pix' })).toBeNull()
          act(() => fireEvent.click(radio('Cartão de crédito')))
          await advance(0)

          // "Conferir" volta a acompanhar a tentativa que o servidor indicou (de outro clique:
          // a deste clique nem existe), sem perguntar pelo clique
          act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Conferir' })))
          await advance(0)
          expect(api.attempt).not.toHaveBeenCalled()
          expect(message()).toBe(CONFIRMING)
          await advance(5_000)
          expect(checked().length).toBeGreaterThan(31)
          expect(checked().every((reference) => reference === ONGOING)).toBe(true)

          // a tentativa anterior vence: o texto dela, nunca a recusa deste cartão
          attemptState('expirado')
          await advance(5_000)
          expect(message()).toBe(EARLIER)
          expect(cardPanel()!.textContent).not.toContain(REJECTED)
        },
      )

      test.each(['recusado', 'cancelado', 'expirado'])(
        'a última consulta da espera diz %s → o texto da tentativa anterior (nada cobrado) e "Tentar de novo"',
        async (estado) => {
          await refusedOnFakeClock()
          await advance(149_999)
          expect(message()).toBe(CONFIRMING)
          attemptState(estado)
          await advance(1)
          expect(message()).toBe(EARLIER)
          expect(notice()!.textContent).toBe(EARLIER)
          expect(actions()).toEqual(['Tentar de novo'])
          expect(checked()).toHaveLength(31)
        },
      )

      // Decisão do dono (07/12/2026): fechada sem nada no Mercado Pago não é recusa do cartão.
      test('a tentativa esperada fechada sem nada no Mercado Pago (`sem_cobranca`) → o texto do dono (nunca a recusa do cartão) e "Tentar de novo"', async () => {
        await refusedOnFakeClock()
        attemptState('sem_cobranca')
        await advance(5_000)
        const NOT_CHARGED =
          'Não encontramos cobrança deste pagamento. Você pode tentar de novo com o cartão ou pagar com Pix.'
        expect(message()).toBe(NOT_CHARGED)
        // nunca com cara de recusa: cor de aviso (dono, 07/12/2026)
        expect(cardPanel()!.querySelector('p[tabindex="-1"]')!.className).toContain(
          'text-feedback-aviso-texto',
        )
        expect(cardPanel()!.textContent).not.toContain(REJECTED)
        expect(notice()!.textContent).toBe(NOT_CHARGED)
        expect(actions()).toEqual(['Tentar de novo'])
      })
    })

    test('durante a espera, trocar para o Pix: a mesma mensagem, sem "Gerar código Pix"; de volta ao Cartão, sem o Brick', async () => {
      api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['409 `confirmando`'])
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      await choose('Pix')
      const pixPanel = document.querySelector<HTMLElement>('[data-slot="pix-panel"]')!
      expect(pixPanel.textContent).toContain(CONFIRMING)
      expect(within(pixPanel).queryAllByRole('button')).toEqual([])
      await choose('Cartão de crédito')
      expect(cardPanel()!.textContent).toContain(CONFIRMING)
      expect(brickPlace()).toBeNull()
      expect(sdk.bricks).toHaveLength(1)
      expect(actions()).toEqual([])
    })

    test('com um código Pix na tela, o Cartão em `confirmando`: a espera confere a tentativa do servidor, e o Pix mostra a mensagem no lugar do código', async () => {
      api.initiate.mockResolvedValueOnce({
        ok: true,
        reference: 'ref-pix',
        status: 'pending',
        pix: {
          qrCode: 'codigo-pix',
          qrCodeBase64: 'iVBORw0KGgo=',
          expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
          // o valor que este Pix cobra: R$ 60,00 − 5% + R$ 24,90 (o total da tela)
          totalCents: 8190,
        },
      })
      api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['409 `confirmando`'])
      await renderStep()
      await choose('Pix')
      act(() => fireEvent.click(screen.getByRole('button', { name: 'Gerar código Pix' })))
      await settle()
      expect(screen.getByRole('img', { name: /^QR Code do Pix/ })).toBeTruthy()

      await choose('Cartão de crédito')
      await pay()
      expect(checked()).toEqual([ONGOING])
      await choose('Pix')
      const pixPanel = document.querySelector<HTMLElement>('[data-slot="pix-panel"]')!
      expect(within(pixPanel).queryByRole('img')).toBeNull()
      expect(within(pixPanel).queryByRole('textbox')).toBeNull()
      expect(pixPanel.textContent).toContain(CONFIRMING)
      expect(within(pixPanel).queryAllByRole('button')).toEqual([])
    })

    test('`em_andamento` com a referência → a mensagem com o foco, sem o Brick e sem "Tentar de novo" enquanto a espera confere ela; recusada → "Tentar de novo"', async () => {
      const answer = pendingState()
      api.initiate.mockResolvedValueOnce(
        refused(409, IN_PROGRESS, { code: 'em_andamento', ...details }),
      )
      await renderStep()
      await choose('Cartão de crédito')
      const first = lastBrick()
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(IN_PROGRESS)
      expect(first.unmount).toHaveBeenCalledTimes(1)
      expect(brickPlace()).toBeNull()
      // a tentativa anterior ainda pode cobrar: nada de pagar de novo enquanto a tela a confere
      expect(actions()).toEqual([])
      expect(checked()).toEqual([ONGOING])
      expect(await axeViolations(cardPanel()!)).toEqual([])

      // a tentativa anterior foi recusada (nada cobrado): aí sim, outro cartão
      await answer({ ok: true, status: { estado: 'recusado' } })
      await settle()
      expect(actions()).toEqual(['Tentar de novo'])
      act(() =>
        fireEvent.click(within(cardPanel()!).getByRole('button', { name: 'Tentar de novo' })),
      )
      await settle()
      expect(document.activeElement).toBe(cardPanel())
      expect(brickPlace()).toBeTruthy()
    })

    test('`em_andamento`, a tentativa em curso pago → a Confirmação dela', async () => {
      attemptState('pago')
      api.initiate.mockResolvedValueOnce(
        refused(409, IN_PROGRESS, { code: 'em_andamento', ...details }),
      )
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      expect(router.replace).toHaveBeenCalledExactlyOnceWith(`/checkout/confirmacao/${ONGOING}`)
    })

    // Sem a referência não há o que esperar: esconder o Brick só custaria um clique a mais.
    test('`em_andamento` sem referência → a mensagem com o foco e o mesmo Brick pronto, nada a conferir', async () => {
      api.initiate.mockResolvedValueOnce(refused(409, IN_PROGRESS, { code: 'em_andamento' }))
      await renderStep()
      await choose('Cartão de crédito')
      const first = lastBrick()
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(IN_PROGRESS)
      expect(first.unmount).not.toHaveBeenCalled()
      expect(brickPlace()).not.toBeNull()
      expect(actions()).toEqual([])
      expect(checked()).toEqual([])
    })

    // P-1106, item 1.2: o Pix desta compra sendo gerado não cobra nada até o código chegar.
    test('`pix_gerando` → o texto do Cartão aprovado (cor de aviso, com o foco) e o mesmo Brick pronto; nunca "sendo confirmado" nem "Conferir"', async () => {
      attemptState('gerando')
      api.initiate.mockResolvedValueOnce(
        refused(
          409,
          'Um código Pix desta compra ainda está sendo gerado. Aguarde um instante e tente de novo.',
          { code: 'pix_gerando', ...details },
        ),
      )
      await renderStep()
      await choose('Cartão de crédito')
      const first = lastBrick()
      expect(await pay()).toBe('rejeitou')
      // texto A do plano v3 do P-1106 (aprovado pelo dono, 17/12/2026; D-0063)
      expect(focusedText()).toBe(CARD_PIX_GENERATING)
      expect(cardPanel()!.querySelector('p[tabindex="-1"]')!.className).toContain(
        'text-feedback-aviso-texto',
      )
      expect(cardPanel()!.textContent).not.toContain(CONFIRMING)
      expect(first.unmount).not.toHaveBeenCalled()
      expect(brickPlace()).not.toBeNull()
      expect(actions()).toEqual([])
      expect(checked()).toEqual([ONGOING])
      expect(await axeViolations(cardPanel()!)).toEqual([])
      expect(router.replace).not.toHaveBeenCalled()
    })

    test('`pix_gerando`, o Pix dela já pago → a Confirmação dela', async () => {
      attemptState('pago')
      api.initiate.mockResolvedValueOnce(
        refused(409, 'Um código Pix desta compra ainda está sendo gerado.', {
          code: 'pix_gerando',
          ...details,
        }),
      )
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      expect(router.replace).toHaveBeenCalledExactlyOnceWith(`/checkout/confirmacao/${ONGOING}`)
    })

    test.each(['recusado', 'cancelado', 'expirado'])(
      '`em_andamento`, a tentativa em curso %s → o que houve no lugar da mensagem, anunciado, com "Tentar de novo"',
      async (estado) => {
        attemptState(estado)
        api.initiate.mockResolvedValueOnce(
          refused(409, IN_PROGRESS, { code: 'em_andamento', ...details }),
        )
        await renderStep()
        await choose('Cartão de crédito')
        expect(await pay()).toBe('rejeitou')
        expect(message()).toBe(EARLIER)
        expect(notice()!.textContent).toBe(EARLIER)
        expect(cardPanel()!.textContent).not.toContain(IN_PROGRESS)
        expect(actions()).toEqual(['Tentar de novo'])
      },
    )

    test('`em_andamento`, a referência que o servidor não conhece (404) → a mensagem da resposta perdida com "Conferir"', async () => {
      api.status.mockResolvedValue({ ok: false, httpStatus: 404 })
      api.initiate.mockResolvedValueOnce(
        refused(409, IN_PROGRESS, { code: 'em_andamento', ...details }),
      )
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(message()).toBe(LOST)
      expect(notice()!.textContent).toBe(LOST)
      expect(actions()).toEqual(['Conferir'])
    })

    test('a espera sai em cor de aviso; a recusa desta tentativa (502) que entra no lugar dela, em cor de erro', async () => {
      const answer = pendingState()
      api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['502 "pagamento recebido"'])
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      const shown = () => cardPanel()!.querySelector('p[tabindex="-1"]')!
      expect(shown().textContent).toBe(RECEIVED)
      expect(shown().className).toContain('text-feedback-aviso-texto')

      await answer({ ok: true, status: { estado: 'recusado' } })
      await settle()
      expect(shown().textContent).toBe(REJECTED)
      expect(shown().className).toContain('text-feedback-erro-texto')
      expect(shown().className).not.toContain('text-feedback-aviso-texto')
    })

    test('o texto da tentativa anterior (409) que entra no lugar da espera: cor de aviso, nunca com cara de recusa', async () => {
      const answer = pendingState()
      api.initiate.mockResolvedValueOnce(CONFIRMING_OUTCOMES['409 `confirmando`'])
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      await answer({ ok: true, status: { estado: 'expirado' } })
      await settle()
      const shown = cardPanel()!.querySelector('p[tabindex="-1"]')!
      expect(shown.textContent).toBe(EARLIER)
      expect(shown.className).toContain('text-feedback-aviso-texto')
      expect(shown.className).not.toContain('text-feedback-erro-texto')
    })
  })

  describe('o desafio do 3DS (D-0039)', () => {
    const CHALLENGE_URL = 'https://www.mercadopago.com.br/3ds/desafio?id=abc'
    const BANK_ORIGIN = 'https://www.mercadopago.com.br'
    const CHALLENGE =
      'Seu banco pediu uma confirmação desta compra. Siga os passos abaixo para concluir o pagamento.'
    const TITLE = 'Confirmação da compra no seu banco'
    const OTHER_CARD = 'Usar outro cartão'
    const CONFIRMING = 'Seu pagamento está sendo confirmado. Não pague de novo.'
    const LOST = 'Não conseguimos confirmar se o pagamento passou. Não pague de novo.'
    const NOT_CHARGED =
      'Não encontramos cobrança deste pagamento. Você pode tentar de novo com o cartão ou pagar com Pix.'
    const AUTH_FAILED =
      'A confirmação no seu banco não foi concluída. Tente de novo, use outro cartão ou pague com Pix.'
    const NO_LIMIT =
      'O cartão não tem limite disponível para esta compra. Use outro cartão ou pague com Pix.'
    const GENERIC_CARD = 'Não foi possível aprovar o pagamento. Use outro cartão ou pague com Pix.'
    /** O `initiate` do cartão com o desafio: a order à espera da cliente, com a página do banco. */
    const challenged = () => ({ ...charged('pending'), challengeUrl: CHALLENGE_URL })
    const frame = () => cardPanel()?.querySelector<HTMLIFrameElement>('iframe') ?? null
    const actions = () =>
      within(cardPanel()!)
        .queryAllByRole('button')
        .map((element) => element.textContent)
    const message = () => cardPanel()!.querySelector('p[tabindex="-1"]')?.textContent
    const checked = () => api.status.mock.calls.map(([reference]) => reference)
    /** A mensagem que a página do banco manda à loja (doc "3DS 2.0" da API de Orders). */
    const post = (
      data: unknown = { status: 'COMPLETE' },
      origin = BANK_ORIGIN,
      source: Window | null = frame()!.contentWindow,
    ) => act(() => void window.dispatchEvent(new MessageEvent('message', { data, origin, source })))

    test('o banco pede a confirmação → a página dele no painel, sem o formulário, com a mensagem em foco e "Usar outro cartão"', async () => {
      api.initiate.mockResolvedValueOnce(challenged())
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(CHALLENGE)
      expect(frame()?.getAttribute('src')).toBe(CHALLENGE_URL)
      expect(frame()?.title).toBe(TITLE)
      expect(brickPlace()).toBeNull()
      expect(actions()).toEqual([OTHER_CARD])
      expect(router.replace).not.toHaveBeenCalled()
      // a página do banco pode concluir a compra: o carrinho comprado não tira a cliente dali
      expect(guard.paying.at(-1)).toBe(true)
      const shown = cardPanel()!.querySelector('p[tabindex="-1"]')!
      expect(shown.className).toContain('text-feedback-aviso-texto')
      expect(await axeViolations(cardPanel()!)).toEqual([])
    })

    // P-1190: sem a página do banco, a cliente esperava a order vencer (até 40 min) em
    // "Confirmando seu pagamento…". O próximo pagamento cancela o desafio antes de cobrar.
    test('o desafio sem a página do banco → nada a esperar: o texto do 3DS não concluído e o formulário, sem ir à Confirmação', async () => {
      api.initiate.mockResolvedValueOnce({ ...charged('pending'), challengeMissing: true })
      await renderStep()
      await choose('Cartão de crédito')
      expect(await pay()).toBe('rejeitou')
      expect(focusedText()).toBe(AUTH_FAILED)
      expect(frame()).toBeNull()
      expect(brickPlace()).not.toBeNull()
      expect(router.replace).not.toHaveBeenCalled()
      expect(guard.paying.at(-1)).toBe(false)
    })

    test('"Usar outro cartão" → o formulário volta, sem a página do banco; a guarda solta o carrinho', async () => {
      api.initiate.mockResolvedValueOnce(challenged())
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      act(() => fireEvent.click(within(cardPanel()!).getByRole('button', { name: OTHER_CARD })))
      await settle()
      expect(frame()).toBeNull()
      expect(brickPlace()).not.toBeNull()
      expect(cardPanel()!.textContent).not.toContain(CHALLENGE)
      expect(guard.paying.at(-1)).toBe(false)
    })

    test('com o desafio na tela, o Pix segue: trocar para Pix mostra "Gerar código Pix" (o servidor cancela o desafio)', async () => {
      api.initiate.mockResolvedValueOnce(challenged())
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      await choose('Pix')
      expect(screen.getByRole('button', { name: 'Gerar código Pix' })).toBeTruthy()
    })

    test('a página do banco conclui (COMPLETE) → ela sai e a tela confere a tentativa, sem botão; paga → a Confirmação', async () => {
      api.initiate.mockResolvedValueOnce(challenged())
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      let answer!: (reply: unknown) => void
      api.status.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      post()
      await settle()
      expect(frame()).toBeNull()
      expect(message()).toBe(CONFIRMING)
      expect(focusedText()).toBe(CONFIRMING)
      expect(actions()).toEqual([])
      expect(brickPlace()).toBeNull()
      expect(checked()).toEqual(['ref-1'])
      await act(async () => answer({ ok: true, status: { estado: 'pago' } }))
      await settle()
      expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-1')
    })

    test.each([
      ['recusa', { estado: 'recusado', recusa: 'autenticacao' }, AUTH_FAILED],
      ['tempo esgotado', { estado: 'recusado', recusa: 'autenticacao' }, AUTH_FAILED],
      ['outra recusa', { estado: 'recusado', recusa: 'limite' }, NO_LIMIT],
      ['recusa sem categoria', { estado: 'recusado' }, GENERIC_CARD],
    ])(
      'a página do banco conclui (COMPLETE) e o banco não aprova (%s) → o texto da recusa',
      async (_case, status, text) => {
        api.initiate.mockResolvedValueOnce(challenged())
        await renderStep()
        await choose('Cartão de crédito')
        await pay()
        api.status.mockResolvedValueOnce({ ok: true, status })
        post()
        await settle()
        expect(frame()).toBeNull()
        expect(message()).toBe(text)
        expect(router.replace).not.toHaveBeenCalled()
      },
    )

    test.each([
      ['de outra origem', () => post({ status: 'COMPLETE' }, 'https://golpe.example')],
      ['de http', () => post({ status: 'COMPLETE' }, 'http://www.mercadopago.com.br')],
      ['de outra janela', () => post({ status: 'COMPLETE' }, BANK_ORIGIN, window)],
      ['sem o COMPLETE', () => post({ status: 'PENDING' })],
      ['em texto', () => post('COMPLETE')],
      ['vazia', () => post(null)],
    ])('a mensagem %s não muda nada: a página do banco segue', async (_, send) => {
      api.initiate.mockResolvedValueOnce(challenged())
      await renderStep()
      await choose('Cartão de crédito')
      await pay()
      await send()
      await settle()
      expect(frame()).not.toBeNull()
      expect(message()).toBe(CHALLENGE)
      expect(api.status).not.toHaveBeenCalled()
    })

    describe('a espera do desafio (temporizador falso)', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      })
      afterEach(() => {
        vi.useRealTimers()
      })
      const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
      async function challengedOnFakeClock() {
        api.initiate.mockResolvedValueOnce(challenged())
        render(tree())
        act(() => checkout.save({ cpf: CPF }))
        await advance(0)
        act(() => fireEvent.click(radio('Cartão de crédito')))
        await advance(0)
        await act(
          async () =>
            void lastBrick()
              .settings.callbacks.onSubmit(FORM)
              .catch(() => {}),
        )
        await advance(0)
        expect(focusedText()).toBe(CHALLENGE)
      }
      const attemptState = (status: Record<string, unknown>) =>
        api.status.mockResolvedValue({ ok: true, status })

      test('sem a mensagem da página, a tela confere a cada 5 s: paga → a Confirmação', async () => {
        await challengedOnFakeClock()
        await advance(4_999)
        expect(checked()).toEqual([])
        await advance(1)
        expect(checked()).toEqual(['ref-1'])
        expect(frame()).not.toBeNull()
        attemptState({ estado: 'em_analise' })
        await advance(5_000)
        expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-1')
      })

      // Paga mas em conferência (carrinho comprado, pagamento com problema): a Confirmação diz.
      test('em conferência → a Confirmação, nunca "tente de novo"', async () => {
        await challengedOnFakeClock()
        attemptState({ estado: 'conferindo' })
        await advance(5_000)
        expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-1')
      })

      test('recusada no banco → a recusa da autenticação com o foco, e o formulário de volta', async () => {
        await challengedOnFakeClock()
        attemptState({ estado: 'recusado', recusa: 'autenticacao', forma: 'card' })
        await advance(5_000)
        expect(frame()).toBeNull()
        expect(focusedText()).toBe(refusalMessage('autenticacao'))
        expect(brickPlace()).not.toBeNull()
        expect(guard.paying.at(-1)).toBe(false)
      })

      test('COMPLETE com a aba escondida: a última consulta, no fim da espera, traz a recusa → o texto dela', async () => {
        await challengedOnFakeClock()
        attemptState({ estado: 'aguardando' })
        await post()
        await advance(0)
        expect(message()).toBe(CONFIRMING)
        // escondida, a tela não pergunta mais a cada 5 s: só a última consulta, no prazo
        const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
        try {
          // a consulta já marcada ainda sai (sem resposta) e não marca outra
          api.status.mockResolvedValueOnce({ ok: false, httpStatus: 503 })
          await advance(5_000)
          attemptState({ estado: 'recusado', recusa: 'autenticacao', forma: 'card' })
          await advance(CONFIRMING_WAIT_MS)
          expect(message()).toBe(refusalMessage('autenticacao'))
        } finally {
          hidden.mockRestore()
        }
      })

      test.each(['cancelado', 'expirado', 'sem_cobranca'])(
        '%s → "não encontramos cobrança", e o formulário de volta',
        async (estado) => {
          await challengedOnFakeClock()
          attemptState({ estado })
          await advance(5_000)
          expect(frame()).toBeNull()
          expect(focusedText()).toBe(NOT_CHARGED)
          expect(brickPlace()).not.toBeNull()
        },
      )

      test('41 min sem notícia → a resposta perdida e "Conferir" (pode ter cobrado), sem o formulário', async () => {
        await challengedOnFakeClock()
        await advance(41 * 60_000 - 1)
        expect(frame()).not.toBeNull()
        expect(message()).toBe(CHALLENGE)
        await advance(1)
        expect(frame()).toBeNull()
        expect(focusedText()).toBe(LOST)
        expect(actions()).toEqual(['Conferir'])
        expect(brickPlace()).toBeNull()
        expect(new Set(checked())).toEqual(new Set(['ref-1']))
        expect(guard.paying.at(-1)).toBe(true)
      })

      test('41 min e a última consulta diz paga → a Confirmação', async () => {
        await challengedOnFakeClock()
        await advance(41 * 60_000 - 1)
        attemptState({ estado: 'pago' })
        await advance(1)
        expect(router.replace).toHaveBeenCalledWith('/checkout/confirmacao/ref-1')
      })

      test('referência que o servidor não conhece (404) → a resposta perdida e "Conferir"', async () => {
        await challengedOnFakeClock()
        api.status.mockResolvedValue({ ok: false, httpStatus: 404 })
        await advance(5_000)
        expect(frame()).toBeNull()
        expect(focusedText()).toBe(LOST)
        expect(actions()).toEqual(['Conferir'])
      })
    })
  })

  test('nenhum dado do cartão nem CPF do titular no armazenamento nem em log', async () => {
    const written: string[] = []
    for (const name of ['sessionStorage', 'localStorage']) {
      const storage = memoryStorage()
      const setItem = storage.setItem
      storage.setItem = (key, value) => {
        written.push(`${key}=${value}`)
        setItem(key, value)
      }
      if (name === 'sessionStorage')
        storage.setItem('checkout', sessionStorage.getItem('checkout')!)
      vi.stubGlobal(name, storage)
    }
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    )
    api.initiate.mockResolvedValueOnce(charged('rejected', 'cc_rejected_other_reason'))
    api.initiate.mockResolvedValueOnce(charged('approved'))
    await renderStep()
    await choose('Cartão de crédito')
    await pay()
    await pay()
    expect(api.initiate).toHaveBeenCalledTimes(2)
    const everything = [
      ...written,
      ...logged.flatMap((spy) => spy.mock.calls.map((call) => JSON.stringify(call))),
    ].join(' ')
    for (const secret of ['token-do-cartao', HOLDER_CPF, 'master', CPF]) {
      expect(everything).not.toContain(secret)
    }
    for (const spy of logged) spy.mockRestore()
  })
})
