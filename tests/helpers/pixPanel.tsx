import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'

import { CheckoutStateProvider } from '@/components/Checkout/CheckoutState'
import { PaymentStep } from '@/components/Checkout/PaymentStep'
import type { CheckoutDelivery } from '@/lib/checkout/contract'
import { TURNSTILE_TEST_SITE_KEY } from '@/lib/turnstile'

import { memoryStorage } from './memoryStorage'
import { checkout, CONTACT, CPF, EMAIL, Probe, VELA } from './paymentStep'
import { device, guard, plugin, router, turnstile } from './pixPanelFakes'

/**
 * O painel do Pix gera o código e espera o pagamento, com o código reaberto ao abrir a
 * tela (spec "Telas" 14, 15 e 16, Servidor 2, 3, 7 e 8). A guarda, o carrinho do plugin, o
 * roteador e o Turnstile são falsos (em `pixPanelFakes.ts`); o estado do checkout e o cliente do pagamento (`api.ts`) são os de
 * verdade, com o `fetch` falso respondendo como o `initiate` do plugin, a rota do Pix aberto e
 * a do estado da compra. Aqui fica o preparo comum dos arquivos
 * `tests/int/checkout-pix-*.int.spec.tsx`.
 */

export const DELIVERY: CheckoutDelivery = {
  postalCode: '20040020',
  street: 'Avenida Rio Branco',
  number: '156',
  complement: 'Sala 3',
  district: 'Centro',
  city: 'Rio de Janeiro',
  state: 'RJ',
}
export const PAC = {
  service: 'pac',
  seenCents: 2490,
  minDays: 5,
  maxDays: 7,
  chegaAte: '2026-11-26',
} as const

/**
 * O "agora" de todos os testes: 2 minutos antes de o Pix de teste vencer. O relógio é
 * falso no arquivo inteiro: com o de verdade, depois das 18:30 UTC de 01/12/2026 o código
 * já nasceria vencido e sairia da tela.
 */
const NOW = new Date('2026-12-01T18:28:00.000Z')
/** O Pix pendente que o `initiate` devolve: vence às 15:30 de São Paulo (18:30 UTC). */
export const PIX = {
  qrCode: '00020126580014BR.GOV.BCB.PIX0136codigo-de-teste',
  qrCodeBase64: 'iVBORw0KGgoAAAANSUhEUg==',
  expiresAt: '2026-12-01T18:30:00.000Z',
  /** O valor que o servidor cobra neste Pix: R$ 60,00 − 5% + R$ 24,90 de frete. */
  totalCents: 8190,
}
export const CREATED = { reference: 'ref-pix-1', status: 'pending', pix: PIX }
/** O Pix criado com outro valor (o servidor cobra o que ele recalculou). */
export const createdFor = (totalCents: number) => ({ ...CREATED, pix: { ...PIX, totalCents } })
/**
 * O aviso do total dos produtos mudado sem o servidor dizer (texto do dono, 07/12/2026), com o
 * total da forma à vista.
 */
export const productsChanged = (total: string) =>
  new RegExp(
    `^O valor dos produtos mudou\\. O novo total é R\\$\\s${total}\\. Confira e confirme\\.$`,
  )
/** Erro esperado do servidor: o plugin responde 200 com o erro no corpo. */
export const refused = (status: number, message: string, extra: object = {}) => ({
  error: true,
  status,
  message,
  ...extra,
})

/** `date`: a hora da resposta (`Date`), no relógio do servidor. */
export type Reply = { status: number; body: unknown; date?: string }
/** O `initiate` falso: recebe o corpo enviado; cada teste diz o que ele responde. */
export const initiate = vi.fn<(body: Record<string, unknown>) => Promise<Reply> | Reply>()
/** A rota do Pix aberto (`POST /checkout/pix-aberto`); por padrão, nenhum. */
export const openPix = vi.fn<(body: Record<string, unknown>) => Reply>()
/** O estado da compra (`GET /checkout/estado?ref=`) pela referência; por padrão, aguardando. */
export const estado = vi.fn<(ref: string) => Reply | Promise<Reply>>()
/** O pagamento anterior (`POST /checkout/anterior`, P-1112); por padrão, conferindo. */
export const anterior = vi.fn<(body: Record<string, unknown>) => Reply>()
/** Quem está logado neste navegador (`GET /api/users/me`); por padrão, a conta da tela (9). */
export const me = vi.fn<() => Reply | Promise<Reply>>()
export async function fakeFetch(url: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const path = String(url)
  let reply: Reply
  if (path === '/api/payments/mercadopago/initiate' && init?.method === 'POST') {
    reply = await initiate(JSON.parse(String(init.body)))
  } else if (path === '/checkout/pix-aberto' && init?.method === 'POST') {
    reply = openPix(JSON.parse(String(init.body)))
  } else if (path.startsWith('/checkout/estado?ref=')) {
    reply = await estado(decodeURIComponent(path.slice('/checkout/estado?ref='.length)))
  } else if (path === '/checkout/anterior' && init?.method === 'POST') {
    reply = anterior(JSON.parse(String(init.body)))
  } else if (path === '/api/users/me') {
    reply = await me()
  } else {
    throw new Error(`pedido inesperado: ${path}`)
  }
  return new Response(JSON.stringify(reply.body), {
    status: reply.status,
    headers: { 'Content-Type': 'application/json', ...(reply.date ? { Date: reply.date } : {}) },
  })
}
export const bodies = () => initiate.mock.calls.map(([body]) => body)

/** Deixa as promessas pendentes (o token, o `fetch`, o corpo) terminarem. */
export const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)))

/**
 * A tela pronta com a Entrega gravada e o CPF em memória (como depois de "Continuar"),
 * já com a resposta da rota do Pix aberto; `{ cpf: false }`: depois de um F5;
 * `mercadoPagoPublicKey`: com ela o Cartão monta o Brick (sem, ele fica na falha de carga).
 */
export async function renderStep({ cpf = true, mercadoPagoPublicKey = '' } = {}) {
  const view = render(
    <CheckoutStateProvider>
      <Probe />
      <PaymentStep
        turnstileSiteKey={TURNSTILE_TEST_SITE_KEY}
        mercadoPagoPublicKey={mercadoPagoPublicKey}
      />
    </CheckoutStateProvider>,
  )
  if (cpf) act(() => checkout.save({ cpf: CPF }))
  await settle()
  return view
}

export const choosePix = () =>
  act(() =>
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Forma de pagamento' })).getByRole('radio', {
        name: 'Pix',
      }),
    ),
  )
export const button = (name: string) => screen.getByRole('button', { name })
/** Um clique como o de verdade: o botão recebe o foco antes (o `fireEvent` sozinho não o move). */
export const click = (element: HTMLElement) =>
  act(async () => {
    element.focus()
    fireEvent.click(element)
  })
export const generate = () => click(button('Gerar código Pix'))
export const panel = () => document.querySelector<HTMLElement>('[data-slot="payment-panel"]')!
/** A mensagem do painel: o elemento em foco tem de ser ela. */
export const focusedText = () =>
  (document.activeElement?.textContent ?? '').replace(/\s+/g, ' ').trim()
export const summaryShipping = () =>
  within(screen.getByRole('complementary', { name: 'Resumo do pedido' }))
    .getByText('Entrega')
    .parentElement!.textContent!.replace(/\s+/g, ' ')

export let clipboardWrite: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>

/**
 * O preparo de cada teste: o relógio falso no "agora", o `fetch` falso, a área de
 * transferência, os falsos zerados e a Entrega gravada.
 */
export function setupPixPanel() {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.stubGlobal('sessionStorage', memoryStorage())
    vi.stubGlobal('localStorage', memoryStorage())
    vi.stubGlobal('fetch', fakeFetch)
    clipboardWrite = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: clipboardWrite },
      configurable: true,
    })
    guard.lines = [VELA]
    plugin.cart = { id: 42 }
    openPix.mockReturnValue({ status: 200, body: { reference: null } })
    estado.mockReturnValue({ status: 200, body: { estado: 'aguardando' } })
    anterior.mockReturnValue({ status: 200, body: { estado: 'conferindo' } })
    me.mockReturnValue({ status: 200, body: { user: { id: 9 } } })
    let issued = 0
    turnstile.getToken.mockImplementation(async () => ({ token: `token-${++issued}` }))
    turnstile.siteKeys = []
    localStorage.setItem('cart_secret', 'segredo-do-convidado')
    sessionStorage.setItem(
      'checkout',
      JSON.stringify({
        version: 3,
        account: 9,
        email: EMAIL,
        contact: CONTACT,
        delivery: DELIVERY,
        shipping: PAC,
      }),
    )
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    initiate.mockReset()
    openPix.mockReset()
    estado.mockReset()
    anterior.mockReset()
    me.mockReset()
    turnstile.getToken.mockReset()
    device.id = undefined
    plugin.refreshCart.mockClear()
    router.push.mockReset()
    router.replace.mockReset()
    Reflect.deleteProperty(navigator, 'clipboard')
  })
}
