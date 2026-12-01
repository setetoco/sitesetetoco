import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CheckoutStateProvider, useCheckoutState } from '@/components/Checkout/CheckoutState'
import { PaymentStep } from '@/components/Checkout/PaymentStep'
import type { CartLineData } from '@/lib/cart/lines'
import type { CheckoutContact, CheckoutDelivery } from '@/lib/checkout/contract'
import { installmentPlan } from '@/lib/payment'
import { TURNSTILE_TEST_SITE_KEY } from '@/lib/turnstile'

import { axeViolations } from '../helpers/axe'
import { brickMarkup } from '../helpers/brickMarkup'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 11, tarefa 16A: o Card Payment Brick montado no painel do Cartão, sem cobrar
 * (spec "Telas" 15; plano, Tarefa 16). O SDK JS v2 do Mercado Pago é o falso, por
 * `window.MercadoPago` (o hook só baixa o script oficial quando ele não está na página);
 * a guarda, o carrinho do plugin, o roteador, o Turnstile e a rota do Pix aberto são
 * falsos como em checkout-payment-step.int.spec.tsx; o estado do checkout é o de verdade.
 */

const guard = vi.hoisted(() => ({ lines: [] as CartLineData[] }))
vi.mock('@/components/Checkout/useCheckoutGuard', () => ({
  useCheckoutGuard: () => ({ status: 'ready', lines: guard.lines }),
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useCart: () => ({ cart: { id: 42 }, refreshCart: async () => undefined }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/components/Checkout/useTurnstile', () => ({
  useTurnstile: () => ({
    getToken: vi.fn(async () => ({ token: 'token-1' })),
    container: { current: null },
  }),
}))
/** O cliente do pagamento: sem Pix aberto; o `initiate` vigiado (nesta tarefa, nunca chamado). */
const api = vi.hoisted(() => ({ initiate: vi.fn(), openPix: vi.fn() }))
vi.mock('@/components/Checkout/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/Checkout/api')>()),
  initiateCheckoutPayment: api.initiate,
  fetchOpenPix: api.openPix,
}))

const PUBLIC_KEY = 'TEST-chave-publica-de-teste'
const SDK_URL = 'https://sdk.mercadopago.com/js/v2'
const FAILED = 'Não foi possível carregar o pagamento com cartão. Use o Pix ou tente de novo.'
const NOT_YET = 'O pagamento com cartão ainda não está disponível. Use o Pix.'

const VELA: CartLineData = {
  id: 'linha-1',
  status: 'ok',
  productId: 7,
  variantId: 21,
  title: 'Vela de 7 dias',
  category: 'Velas',
  variantLabel: 'Cor: Branca',
  href: '/produto/vela-de-7-dias?variacao=branca',
  photo: null,
  unitCents: 3000,
  quantity: 2,
  max: 5,
  itemStock: 5,
  lineCents: 6000,
}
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

/** Os callbacks e o que mais a tela passa ao Brick (a parte que o teste lê). */
type BrickSettings = {
  initialization: {
    amount: number
    payer?: { email?: string; identification?: { type: string; number: string } }
  }
  customization: {
    paymentMethods: { maxInstallments: number; types: { excluded: string[] } }
    visual: { hideFormTitle: boolean; style: { customVariables: Record<string, string> } }
  }
  callbacks: {
    onReady: () => void
    onError: (error: { type: string; cause: string; message: string }) => void
    onSubmit: (formData: unknown) => Promise<unknown>
  }
}
type Brick = {
  name: string
  container: HTMLElement | null
  settings: BrickSettings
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
        create: async (name: string, containerId: string, settings: BrickSettings) => {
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
  api.initiate.mockReset()
  api.openPix.mockReset()
  api.openPix.mockResolvedValue(null)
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
    expect(container.parentElement!.className).toMatch(/\bmin-h-134\b.*\bsm:min-h-104\b/)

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

describe('CardPanel — envio (nesta tarefa, nada é cobrado)', () => {
  test('onSubmit rejeita, não chama o initiate e mostra que o cartão ainda não está disponível, com o foco', async () => {
    await renderStep()
    await choose('Cartão de crédito')
    let outcome: unknown
    await act(async () => {
      outcome = await lastBrick()
        .settings.callbacks.onSubmit({ token: 'tok', installments: 1 })
        .then(
          () => 'resolveu',
          () => 'rejeitou',
        )
    })
    expect(outcome).toBe('rejeitou')
    expect(api.initiate).not.toHaveBeenCalled()
    expect(document.activeElement?.textContent).toBe(NOT_YET)
    expect(await axeViolations(cardPanel()!)).toEqual([])
  })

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
})
