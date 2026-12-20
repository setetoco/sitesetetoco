import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'

import { CheckoutStateProvider } from '@/components/Checkout/CheckoutState'
import { PaymentStep } from '@/components/Checkout/PaymentStep'
import type { CardPaymentSettings } from '@/components/Checkout/useMercadoPago'
import { refusalKindOf } from '@/lib/checkout/cardMessages'
import type { CheckoutDelivery } from '@/lib/checkout/contract'
import { NOT_CHARGING } from '@/lib/checkout/notCharging'
import { TURNSTILE_TEST_SITE_KEY } from '@/lib/turnstile'

import { api, device, guard, plugin, router, turnstile } from './cardPanelFakes'
import { memoryStorage } from './memoryStorage'
import { checkout, CONTACT, CPF, EMAIL, Probe, VELA } from './paymentStep'

/**
 * Etapa 11, tarefas 16A e 16B1: o Card Payment Brick montado no painel do Cartão e o
 * "Pagar" dele (spec "Telas" 15 e 16; plano, Tarefa 16). O SDK JS v2 do Mercado Pago é o falso, por
 * `window.MercadoPago` (o hook só baixa o script oficial quando ele não está na página);
 * a guarda, o carrinho do plugin, o roteador, o Turnstile e a rota do Pix aberto são
 * falsos como em checkout-payment-step.int.spec.tsx (o `initiate`, vigiado; os falsos em
 * `cardPanelFakes.ts`); o estado do checkout é o de verdade. Aqui fica o preparo comum dos
 * arquivos `tests/int/checkout-card-*.int.spec.tsx`.
 */

export const PUBLIC_KEY = 'TEST-chave-publica-de-teste'
const SDK_URL = 'https://sdk.mercadopago.com/js/v2'

export const DELIVERY: CheckoutDelivery = {
  postalCode: '20040020',
  street: 'Avenida Rio Branco',
  number: '156',
  district: 'Centro',
  city: 'Rio de Janeiro',
  state: 'RJ',
}
/** O PAC de R$ 24,90: com as 2 velas, o Total da tela é R$ 84,90. */
export const PAC = {
  service: 'pac',
  seenCents: 2490,
  minDays: 5,
  maxDays: 7,
  chegaAte: '2026-11-26',
}

export type Brick = {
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
export const sdk = {
  instances: [] as unknown[][],
  bricks: [] as Brick[],
  autoReady: true,
  createError: null as Error | null,
}
export function fakeSdk() {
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

/** Deixa as promessas pendentes (o Pix aberto, o `create`, o `onReady`) terminarem. */
export const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

export function tree(publicKey = PUBLIC_KEY) {
  return (
    <CheckoutStateProvider>
      <Probe />
      <PaymentStep turnstileSiteKey={TURNSTILE_TEST_SITE_KEY} mercadoPagoPublicKey={publicKey} />
    </CheckoutStateProvider>
  )
}

/** A tela pronta com a Entrega gravada e o CPF em memória (como depois de "Continuar"). */
export async function renderStep(publicKey = PUBLIC_KEY) {
  const view = render(tree(publicKey))
  act(() => checkout.save({ cpf: CPF }))
  await settle()
  return view
}

const methods = () => screen.getByRole('radiogroup', { name: 'Forma de pagamento' })
export const radio = (name: string) => within(methods()).getByRole('radio', { name })
export const choose = async (name: string) => {
  act(() => fireEvent.click(radio(name)))
  await settle()
}
export const cardPanel = () => document.querySelector<HTMLElement>('[data-slot="card-panel"]')
export const sdkScripts = () => document.querySelectorAll(`script[src="${SDK_URL}"]`)
export const lastBrick = () => sdk.bricks.at(-1)!

/** O preparo de cada teste: os falsos zerados, a Entrega gravada e o SDK falso na página. */
export function setupCardPanel() {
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
}

// O "Pagar" do Cartão (`describe('CardPanel — envio')`, dividido em vários arquivos).

/** O titular do cartão (não é a compradora). */
export const HOLDER_CPF = '11144477735'
/**
 * O que o "Pagar" do Brick entrega (doc "Card Payment Brick", `cardFormData`): o token,
 * nunca o número do cartão. O `transaction_amount` dele nunca vai ao servidor.
 */
export const FORM = {
  token: 'token-do-cartao',
  issuer_id: '24',
  payment_method_id: 'master',
  transaction_amount: 1,
  installments: 3,
  payer: { email: EMAIL, identification: { type: 'CPF', number: HOLDER_CPF } },
}

/** A resposta do `initiate`: na recusa, só a categoria do motivo (P-1132). */
export const charged = (status: string, statusDetail?: string) => ({
  ok: true,
  reference: 'ref-1',
  status,
  ...(NOT_CHARGING.has(status) ? { recusa: refusalKindOf(statusDetail) } : {}),
})
export const refused = (status: number, message: string, extra: Record<string, unknown> = {}) => ({
  ok: false,
  status,
  message,
  ...extra,
})

/** "Pagar" no Brick: como a Promise do `onSubmit` acabou. */
export async function pay(formData: unknown = FORM) {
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
export const focusedText = () => document.activeElement?.textContent
export const sent = (call = 0) => api.initiate.mock.calls[call]![0]
export const brickPlace = () => document.querySelector('[data-slot="card-brick"]')
