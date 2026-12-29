import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, expect, vi, type Mock } from 'vitest'

import { CheckoutStateProvider, useCheckoutState } from '@/components/Checkout/CheckoutState'
import { DeliveryForm } from '@/components/Checkout/DeliveryForm'
import type { CheckoutContact, CheckoutDelivery } from '@/lib/checkout/contract'

import type { CartLineData } from '@/lib/cart/lines'
import type { QuoteBody } from '@/lib/shipping/contract'

import { fakeQuoteRoute, type QuoteReply } from './fakeQuoteRoute'
import { memoryStorage } from './memoryStorage'

/**
 * O formulário da Entrega, cartões Identificação e Endereço (spec "Telas" 13 e
 * 14). O estado do checkout é o de verdade; o `Probe` o expõe ao teste (o que o Pagamento leria).
 */

export const EMAIL = 'maria@exemplo.com.br'

export const ACCOUNT_EMAIL = 'conta@exemplo.com.br'

export const CPF = '52998224725'

export const CONTACT: CheckoutContact = { name: 'Maria Silva', phone: '11987654321' }

export const DELIVERY: CheckoutDelivery = {
  postalCode: '01310100',
  street: 'Avenida Paulista',
  number: '1000',
  district: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
}

export let checkout: ReturnType<typeof useCheckoutState>

export function Probe() {
  const state = useCheckoutState()
  useEffect(() => {
    checkout = state
  })
  return null
}

/** Uma linha vendável da guarda (a 13D passa as linhas do carrinho). */
export const VELA: CartLineData = {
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

export const LINES = [VELA]

/**
 * A tela da Entrega: o estado do checkout (do layout) e o formulário. Sem linha
 * vendável (o padrão dos testes da 13C1) nada é cotado e os campos ficam à vista.
 */
export const page = (form = true, lines: CartLineData[] = []) => (
  <CheckoutStateProvider>
    <Probe />
    {form ? <DeliveryForm lines={lines} /> : null}
  </CheckoutStateProvider>
)

/** Com linha vendável: o endereço vem pelo CEP (13C2). */
export const shop = (form = true) => page(form, LINES)

/** O `fetch` da página: só a rota de frete; cada teste diz o que ela responde. */
const { route, fetch: fakeFetch } = fakeQuoteRoute()
export { route }

export const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement

export const change = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } })

export const submitButton = () => screen.getByRole('button', { name: 'Continuar para o pagamento' })

export const submit = (button = submitButton()) => act(async () => void fireEvent.click(button))

export const summary = () => screen.queryByRole('region', { name: 'Corrija os campos marcados:' })

/** Os textos dos links do resumo, na ordem em que aparecem (sem resumo, nenhum). */
export const summaryTexts = () => {
  const region = summary()
  return region
    ? within(region)
        .getAllByRole('link')
        .map((link) => link.textContent)
    : []
}

/** O e-mail não se digita: é o da conta (`EMAIL`, a conta padrão dos testes). */
export function fillValid({ number = true, state = true } = {}) {
  change('Nome completo', CONTACT.name)
  change('Celular / WhatsApp', CONTACT.phone)
  change('CPF', CPF)
  change('Comece pelo CEP', DELIVERY.postalCode)
  change('Rua / Avenida', DELIVERY.street)
  if (number) change('Número', DELIVERY.number)
  change('Bairro', DELIVERY.district)
  change('Cidade', DELIVERY.city)
  if (state) change('UF', DELIVERY.state)
}

export let local: ReturnType<typeof memoryStorage>

/**
 * Toda escrita no `localStorage` a partir daqui: gravar, apagar e chave posta direto no
 * objeto. Sem escrita nenhuma, devolve `NO_WRITES` (espiar só o `setItem` deixaria passar o
 * `removeItem` que apaga o CEP do carrinho).
 */
export function watchLocal() {
  const setItem = vi.spyOn(local, 'setItem')
  const removeItem = vi.spyOn(local, 'removeItem')
  const own = Object.keys(local)
  return () => ({
    setItem: setItem.mock.calls,
    removeItem: removeItem.mock.calls,
    added: Object.keys(local).filter((key) => !own.includes(key)),
  })
}

export const NO_WRITES = { setItem: [], removeItem: [], added: [] }

/** O jsdom não tem `ResizeObserver` (a caixa do Radix mede o input escondido do formulário). */
class NoResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

/* --- 13C2: o endereço pelo CEP ("CEP primeiro" de checkout-entrega.html) --- */

export const PAC = {
  servico: 'pac',
  transportadora: 'Correios',
  nome: 'PAC',
  precoCentavos: 1890,
  prazoMin: 6,
  prazoMax: 9,
  chegaAte: '2026-11-26',
} as const

export const PAULISTA: QuoteBody = {
  local: { cidade: 'São Paulo', uf: 'SP', rua: 'Avenida Paulista', bairro: 'Bela Vista' },
  diasPostagem: 1,
  opcoes: [PAC],
}

export const CENTRO_RIO: QuoteBody = {
  local: { cidade: 'Rio de Janeiro', uf: 'RJ', rua: 'Rua Primeiro de Março', bairro: 'Centro' },
  diasPostagem: 1,
  opcoes: [PAC],
}

export const NO_PLACE: QuoteBody = { local: null, diasPostagem: 1, opcoes: [PAC] }

export const radio = (name: 'PAC' | 'SEDEX') =>
  screen.getByRole('radio', { name: new RegExp(`^Correios ${name},`) }) as HTMLInputElement

/** Escolhe a opção (o rádio) já na tela. */
export const pick = (name: 'PAC' | 'SEDEX') => fireEvent.click(radio(name))

export const UNAVAILABLE_REPLY: QuoteReply = { status: 503, body: { erro: 'indisponivel' } }

/**
 * À vista como o `toBeVisible()` do jest-dom (que o projeto não instala): na
 * página, sem `hidden` nele nem acima e sem `display: none` ou `visibility:
 * hidden`. O jsdom não carrega o Tailwind: o `hidden` é o que esconde.
 */
function isVisible(element: Element | null): boolean {
  if (!element?.isConnected) return false
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (node.hasAttribute('hidden')) return false
    const style = getComputedStyle(node)
    if (style.display === 'none' || style.visibility === 'hidden') return false
  }
  return true
}

export const expectVisible = (element: Element | null, name = '') =>
  expect([name, isVisible(element)]).toEqual([name, true])

/** Na página e escondido: `null` (o elemento nem existe) não passa; aí o teste diz `toBeNull()`. */
export const expectHidden = (element: Element | null, name = '') =>
  expect([name, element?.isConnected ?? false, isVisible(element)]).toEqual([name, true, false])

/** Rua, Bairro, Cidade e UF do cartão Endereço. */
export const expectAddress = (street: string, district: string, city: string, state: string) => {
  expect(field('Rua / Avenida').value).toBe(street)
  expect(field('Bairro').value).toBe(district)
  expect(field('Cidade').value).toBe(city)
  expect(field('UF').value).toBe(state)
}

/** Os campos que a consulta revela (escondidos até haver endereço). */
export const ADDRESS_LABELS = [
  'Rua / Avenida',
  'Número',
  'Complemento (opcional)',
  'Bairro',
  'Cidade',
  'UF',
  'Quem vai receber (opcional)',
  'Ponto de referência (opcional)',
]

export const cepField = () => field('Comece pelo CEP')

export const typeCep = (cep: string) => change('Comece pelo CEP', cep)

/**
 * O erro ao lado do campo do CEP (o `-error` do `FieldShell`, ligado pelo `aria-describedby`).
 * Pelo campo, não pelo texto na tela inteira: a região viva das opções diz o mesmo texto.
 */
export const cepError = () => document.getElementById(`${cepField().id}-error`)

export const cepErrorShown = (message: string) =>
  waitFor(() => expect(cepError()?.textContent).toBe(message))

export const skeleton = () => document.querySelector<HTMLElement>('[data-slot="address-skeleton"]')

/** A linha "bairro, cidade — UF · CEP" (sem o botão). */
export const placeLine = () => document.querySelector<HTMLElement>('[data-slot="cep-place"] p')

export const changeCepButton = () =>
  screen.getByRole('button', { name: 'Trocar CEP', hidden: true })

export const expectAddressVisible = () => {
  for (const label of ADDRESS_LABELS) expectVisible(field(label), label)
}

/** Uma resposta da rota que só chega quando o teste mandar. */
export function pending() {
  let resolve!: (reply: QuoteReply) => void
  const promise = new Promise<QuoteReply>((done) => {
    resolve = done
  })
  return { promise, resolve: (reply: QuoteReply) => act(async () => resolve(reply)) }
}

/** Espera a rota responder e a tela trocar (o endereço à vista). */
export const revealed = () => waitFor(() => expectVisible(field('Rua / Avenida')))

/** Deixa as tarefas pendentes rodarem (o `setTimeout` do hook, o `fetch`). */
export const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

/**
 * Os itens mudam (`rerender` com outras linhas): o mesmo CEP é cotado de novo 400 ms depois
 * (`REQUOTE_DELAY_MS` do hook). O relógio simulado pula essa espera, sem 400 ms de verdade; o
 * `shouldAdvanceTime` deixa o `waitFor` andar.
 */
export async function changeItems(rerender: () => void) {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    rerender()
    await act(async () => void (await vi.advanceTimersByTimeAsync(400)))
  } finally {
    vi.useRealTimers()
  }
}

export function fillIdentification() {
  change('Nome completo', CONTACT.name)
  change('Celular / WhatsApp', CONTACT.phone)
  change('CPF', CPF)
}

/* --- 13C3B: a Forma de envio (cartão "Forma de envio" de checkout-entrega.html) --- */

export const SEDEX = {
  servico: 'sedex',
  transportadora: 'Correios',
  nome: 'SEDEX',
  precoCentavos: 3450,
  prazoMin: 2,
  prazoMax: 3,
  chegaAte: '2026-11-20',
} as const

/** PAC e SEDEX, sem endereço (não mexe no que o teste digita). */
export const BOTH: QuoteBody = { local: null, diasPostagem: 1, opcoes: [PAC, SEDEX] }

/** As regiões vivas que já estão na tela: o aviso que entra depois tem de cair numa delas. */
export const liveRegions = () => new Set(document.querySelectorAll('[role="status"]'))

/** O que as regiões vivas de `root` dizem agora (as vazias, à espera de um aviso, não contam). */
export const saidIn = (root: HTMLElement = document.body) =>
  within(root)
    .queryAllByRole('status')
    .map((region) => region.textContent)
    .filter(Boolean)

/** A região viva que diz `text`. */
export const regionOf = (text: string) =>
  screen
    .getAllByText(text)
    .map((element) => element.closest('[role="status"]'))
    .find((region) => region !== null)

export const shippingCard = () => screen.getByRole('region', { name: 'Forma de envio' })

/**
 * O preparo de cada arquivo de teste da Entrega (`checkout-delivery-form`, `-cep`, `-shipping`
 * e `-draft`): os armazenamentos e o `fetch` falsos antes, e depois a limpeza da tela e dos
 * falsos. Os `vi.mock` (conta, rotas e guarda da tela) ficam no arquivo de teste, que passa
 * aqui os objetos deles.
 */
export function setupDeliveryTests({
  auth,
  router,
  guard,
}: {
  auth: { user: { id: number; email?: string } | undefined }
  router: { push: Mock; replace: Mock }
  guard: { status: 'checking' | 'ready' }
}): void {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', memoryStorage())
    local = memoryStorage()
    vi.stubGlobal('localStorage', local)
    vi.stubGlobal('ResizeObserver', NoResizeObserver)
    vi.stubGlobal('fetch', fakeFetch)
    auth.user = { id: 9, email: EMAIL }
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    router.push.mockReset()
    router.replace.mockReset()
    route.mockReset()
    guard.status = 'ready'
  })
}
