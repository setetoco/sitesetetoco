import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode, useEffect } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CheckoutStateProvider, useCheckoutState } from '@/components/Checkout/CheckoutState'
import { DeliveryForm } from '@/components/Checkout/DeliveryForm'
import {
  deliverySchema,
  type CheckoutContact,
  type CheckoutDelivery,
} from '@/lib/checkout/contract'

import type { CartLineData } from '@/lib/cart/lines'
import type { QuoteBody } from '@/lib/shipping/contract'

import { axeViolations } from '../helpers/axe'
import { memoryStorage } from '../helpers/memoryStorage'

/** O cliente da conta: `undefined` enquanto carrega, `null` sem login. */
const auth = vi.hoisted(() => ({ user: null as { email: string } | null | undefined }))
vi.mock('@/providers/Auth', () => ({ useAuth: () => auth }))

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))

/**
 * Etapa 11, tarefa 13C1: o formulário da Entrega, cartões Identificação e
 * Endereço (spec "Telas" 13 e 14). O estado do checkout é o de verdade; o
 * `Probe` o expõe ao teste (o que o Pagamento leria).
 */

const EMAIL = 'maria@exemplo.com.br'
const ACCOUNT_EMAIL = 'conta@exemplo.com.br'
const CPF = '52998224725'
const CONTACT: CheckoutContact = { name: 'Maria Silva', phone: '11987654321' }
const DELIVERY: CheckoutDelivery = {
  postalCode: '01310100',
  street: 'Avenida Paulista',
  number: '1000',
  district: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
}

let checkout: ReturnType<typeof useCheckoutState>
function Probe() {
  const state = useCheckoutState()
  useEffect(() => {
    checkout = state
  })
  return null
}

/** Uma linha vendável da guarda (a 13D passa as linhas do carrinho). */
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
const LINES = [VELA]

/**
 * A tela da Entrega: o estado do checkout (do layout) e o formulário. Sem linha
 * vendável (o padrão dos testes da 13C1) nada é cotado e os campos ficam à vista.
 */
const page = (form = true, lines: CartLineData[] = []) => (
  <CheckoutStateProvider>
    <Probe />
    {form ? <DeliveryForm lines={lines} /> : null}
  </CheckoutStateProvider>
)
/** Com linha vendável: o endereço vem pelo CEP (13C2). */
const shop = (form = true) => page(form, LINES)

type Reply = { status: number; body: unknown }
const ok = (body: QuoteBody): Reply => ({ status: 200, body })
/** O `fetch` da página: só a rota de frete; cada teste diz o que ela responde. */
const route = vi.fn<(request: { cep: string; itens: unknown[] }) => Promise<Reply> | Reply>()
async function fakeFetch(url: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (String(url) !== '/carrinho/frete' || init?.method !== 'POST') {
    throw new Error(`pedido inesperado: ${String(url)}`)
  }
  const { status, body } = await route(JSON.parse(String(init.body)))
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement
const change = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } })
const submitButton = () => screen.getByRole('button', { name: 'Continuar para o pagamento' })
const submit = (button = submitButton()) => act(async () => void fireEvent.click(button))
const summary = () => screen.queryByRole('region', { name: 'Corrija os campos marcados:' })
/** Os textos dos links do resumo, na ordem em que aparecem (sem resumo, nenhum). */
const summaryTexts = () => {
  const region = summary()
  return region
    ? within(region)
        .getAllByRole('link')
        .map((link) => link.textContent)
    : []
}

function fillValid({ number = true, email = true, state = true } = {}) {
  if (email) change('E-mail', EMAIL)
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

let local: ReturnType<typeof memoryStorage>

/** O jsdom não tem `ResizeObserver` (a caixa do Radix mede o input escondido do formulário). */
class NoResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal('sessionStorage', memoryStorage())
  local = memoryStorage()
  vi.stubGlobal('localStorage', local)
  vi.stubGlobal('ResizeObserver', NoResizeObserver)
  vi.stubGlobal('fetch', fakeFetch)
  auth.user = null
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  router.push.mockReset()
  router.replace.mockReset()
  route.mockReset()
})

describe('DeliveryForm: campos e textos', () => {
  test('autocomplete e tipo de cada campo (spec "Telas" 13)', () => {
    render(page())
    const expected: [string, string][] = [
      ['E-mail', 'email'],
      ['Nome completo', 'name'],
      ['Celular / WhatsApp', 'tel-national'],
      ['Comece pelo CEP', 'postal-code'],
      ['Rua / Avenida', 'address-line1'],
      ['Complemento (opcional)', 'address-line2'],
      ['Cidade', 'address-level2'],
      ['UF', 'address-level1'],
    ]
    for (const [label, autocomplete] of expected) {
      expect([label, field(label).getAttribute('autocomplete')]).toEqual([label, autocomplete])
    }
    expect(field('E-mail').type).toBe('email')
    // a UF é a lista das 27 (mais a opção vazia)
    expect(within(field('UF')).getAllByRole('option')).toHaveLength(28)
  })

  test('ajudas do spec ligadas aos campos', () => {
    render(page())
    const help = (label: string) =>
      (field(label).getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent)
    expect(help('Celular / WhatsApp')).toContain(
      'Para a transportadora falar com você, se precisar.',
    )
    expect(help('CPF')).toContain('Obrigatório para emissão da nota fiscal.')
    screen.getByText('Usamos o e-mail para confirmar a compra e acompanhar o pedido.')
    screen.getByText('Informe onde o pedido deve chegar. Nada é cobrado nesta etapa.')
  })

  test('"Não sei meu CEP" abre a busca dos Correios em nova aba, dito no nome', () => {
    render(page())
    const link = screen.getByRole('link', { name: 'Não sei meu CEP (abre em nova aba)' })
    expect(link.getAttribute('href')).toBe(
      'https://buscacepinter.correios.com.br/app/endereco/index.php',
    )
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
  })

  test('ações: voltar ao carrinho, continuar (não bloqueado antes de tentar) e o aviso', () => {
    render(page())
    expect(screen.getByRole('link', { name: 'Voltar ao carrinho' }).getAttribute('href')).toBe(
      '/carrinho',
    )
    expect(submitButton().getAttribute('aria-disabled')).toBeNull()
    expect(submitButton().getAttribute('type')).toBe('submit')
    screen.getByText('Você ainda não será cobrado nesta etapa.')
  })

  test('axe sem violações, vazio e com os erros do envio', async () => {
    const { container } = render(page())
    expect(await axeViolations(container)).toEqual([])
    await submit()
    await waitFor(() => expect(summary()).not.toBeNull())
    expect(await axeViolations(container)).toEqual([])
  })
})

describe('DeliveryForm: valores iniciais (spec "Telas" 14)', () => {
  test('volta do Pagamento ("Alterar"): os campos nascem do estado, CPF em memória incluso', () => {
    const { rerender } = render(page(false))
    act(() =>
      checkout.save({
        email: EMAIL,
        contact: CONTACT,
        cpf: CPF,
        delivery: { ...DELIVERY, number: 'S/N', complement: 'Apto 12' },
      }),
    )
    rerender(page())
    expect(field('E-mail').value).toBe(EMAIL)
    expect(field('Nome completo').value).toBe('Maria Silva')
    expect(field('Celular / WhatsApp').value).toBe('(11) 98765-4321')
    expect(field('CPF').value).toBe('529.982.247-25')
    expect(field('Comece pelo CEP').value).toBe('01310-100')
    expect(field('Rua / Avenida').value).toBe('Avenida Paulista')
    expect(field('Número').value).toBe('S/N')
    expect(field('Número').disabled).toBe(true)
    expect(screen.getByRole('checkbox', { name: 'Sem número' }).getAttribute('aria-checked')).toBe(
      'true',
    )
    expect(field('Complemento (opcional)').value).toBe('Apto 12')
    expect(field('Bairro').value).toBe('Bela Vista')
    expect(field('Cidade').value).toBe('São Paulo')
    expect(field('UF').value).toBe('SP')
  })

  test('F5 (hidratação): o que o sessionStorage guardou entra depois de hidratar, sem o CPF', () => {
    sessionStorage.setItem(
      'checkout',
      JSON.stringify({
        version: 1,
        email: EMAIL,
        contact: CONTACT,
        delivery: DELIVERY,
        shipping: null,
      }),
    )
    const container = document.createElement('div')
    container.innerHTML = renderToString(page())
    document.body.append(container)
    render(page(), { container, hydrate: true })
    expect(field('Nome completo').value).toBe('Maria Silva')
    expect(field('Comece pelo CEP').value).toBe('01310-100')
    expect(field('CPF').value).toBe('')
  })

  test('aplica uma vez só: o que o cliente digitou ou apagou fica', () => {
    const { rerender } = render(page(false))
    act(() => checkout.save({ email: EMAIL, contact: CONTACT, delivery: DELIVERY }))
    rerender(page())
    change('Nome completo', 'Joana Souza')
    change('Rua / Avenida', '')
    act(() => checkout.save({ email: 'outro@exemplo.com.br' }))
    expect(field('Nome completo').value).toBe('Joana Souza')
    expect(field('Rua / Avenida').value).toBe('')
    expect(field('E-mail').value).toBe(EMAIL)
  })

  test('CEP do carrinho (localStorage["frete"]); o do estado vence; nada é gravado lá', () => {
    local.setItem('frete', JSON.stringify({ cep: '09010000', servico: 'pac' }))
    const setItem = vi.spyOn(local, 'setItem')
    const first = render(page())
    expect(field('Comece pelo CEP').value).toBe('09010-000')
    first.unmount()

    const { rerender } = render(page(false))
    act(() => checkout.save({ delivery: DELIVERY }))
    rerender(page())
    expect(field('Comece pelo CEP').value).toBe('01310-100')
    expect(setItem).not.toHaveBeenCalled()
  })
})

describe('DeliveryForm: erros', () => {
  test('enviar vazio: resumo com foco e um link por erro, na ordem dos campos', async () => {
    render(page())
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    const links = within(summary()!).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual([
      'Digite seu e-mail.',
      'Digite seu nome e sobrenome.',
      'Informe o celular.',
      'Informe o CPF.',
      'Informe o CEP.',
      'Digite a rua.',
      'Digite o número ou marque "Sem número".',
      'Digite o bairro.',
      'Digite a cidade.',
      'Selecione a UF.',
    ])
    // ao lado do campo, o rótulo já diz qual é: o texto curto do contrato fica
    screen.getByText('Obrigatório.')
    screen.getByText('Selecione.')
    // cada link leva ao input real do campo (no BrField, o da máscara)
    const targets = [
      'E-mail',
      'Nome completo',
      'Celular / WhatsApp',
      'CPF',
      'Comece pelo CEP',
      'Rua / Avenida',
      'Número',
      'Bairro',
      'Cidade',
      'UF',
    ]
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      targets.map((label) => `#${field(label).id}`),
    )
    expect(router.push).not.toHaveBeenCalled()
  })

  test('número longo demais: o resumo mostra o erro do limite, não o texto do campo vazio', async () => {
    render(page())
    fillValid()
    change('Número', '12345678901')
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual(['Use no máximo 10 caracteres.']))
  })

  test('o resumo segue a ordem dos campos na tela, não a ordem em que os erros surgiram', async () => {
    render(page())
    fillValid({ state: false })
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual(['Selecione a UF.']))
    // o erro do nome surge depois (no blur), mas o campo vem antes da UF na tela
    change('Nome completo', '')
    fireEvent.blur(field('Nome completo'))
    await waitFor(() =>
      expect(summaryTexts()).toEqual(['Digite seu nome e sobrenome.', 'Selecione a UF.']),
    )
  })

  test('e-mail inválido sem blur: o envio chega ao formulário e o erro vai ao resumo', async () => {
    render(page())
    fillValid()
    // sem `noValidate`, o navegador barraria o envio com o balão dele (`type="email"`)
    change('E-mail', 'maria@')
    await submit()
    await waitFor(() =>
      expect(summaryTexts()).toEqual(['Digite um e-mail válido, como nome@exemplo.com.']),
    )
    expect(router.push).not.toHaveBeenCalled()
  })

  test('cada novo envio com erro devolve o foco ao resumo', async () => {
    render(page())
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    field('CPF').focus()
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
  })

  test('o resumo que volta por um erro no blur (sem novo envio) não move o foco', async () => {
    render(page())
    fillValid()
    change('Nome completo', '')
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    // corrigido no blur: o resumo some
    change('Nome completo', 'Maria Silva')
    fireEvent.blur(field('Nome completo'))
    await waitFor(() => expect(summary()).toBeNull())
    // errado de novo no blur: o resumo volta, o foco fica onde o cliente está
    change('Nome completo', 'Maria')
    fireEvent.blur(field('Nome completo'))
    const phone = field('Celular / WhatsApp')
    phone.focus()
    await waitFor(() => expect(summary()).not.toBeNull())
    expect(document.activeElement).toBe(phone)
  })

  test('e-mail inválido no blur: o que houve + como resolver', async () => {
    render(page())
    change('E-mail', 'maria@')
    fireEvent.blur(field('E-mail'))
    await screen.findByText('Digite um e-mail válido, como nome@exemplo.com.')
  })

  test('erro no blur antes do 1º envio: só no campo, sem resumo e sem mover o foco', async () => {
    render(page())
    const name = field('Nome completo')
    name.focus()
    change('Nome completo', 'Maria')
    fireEvent.blur(name)
    const phone = field('Celular / WhatsApp')
    phone.focus()
    await screen.findByText('Digite seu nome e sobrenome.')
    expect(summary()).toBeNull()
    expect(document.activeElement).toBe(phone)
  })
})

describe('DeliveryForm: "Sem número"', () => {
  test('marcar grava S/N e desliga o campo; desmarcar limpa e religa; o foco fica na caixa', async () => {
    render(page())
    const box = screen.getByRole('checkbox', { name: 'Sem número' })
    change('Número', '12')
    box.focus()
    fireEvent.click(box)
    expect(field('Número').value).toBe('S/N')
    expect(field('Número').disabled).toBe(true)
    expect(document.activeElement).toBe(box)

    fireEvent.click(box)
    expect(field('Número').value).toBe('')
    expect(field('Número').disabled).toBe(false)
    expect(document.activeElement).toBe(box)

    // o react-hook-form tira do envio o campo `disabled`: o S/N tem de chegar ao `save`
    fillValid({ number: false })
    fireEvent.click(box)
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalled())
    expect(checkout.delivery?.number).toBe('S/N')
  })
})

describe('DeliveryForm: envio válido', () => {
  test('salva só os campos do contrato, o CPF só em memória, e vai ao Pagamento', async () => {
    render(page())
    fillValid()
    change('Complemento (opcional)', 'Apto 12')
    change('Quem vai receber (opcional)', 'João Silva')
    change('Ponto de referência (opcional)', 'Perto do mercado')
    const button = submitButton()
    await submit(button)
    await waitFor(() => expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/pagamento'))

    expect(checkout.email).toBe(EMAIL)
    expect(checkout.cpf).toBe(CPF)
    expect(checkout.contact).toEqual(CONTACT)
    expect(checkout.delivery).toEqual({
      ...DELIVERY,
      complement: 'Apto 12',
      recipient: 'João Silva',
      reference: 'Perto do mercado',
    })
    for (const key of Object.keys(checkout.delivery ?? {})) {
      expect(Object.hasOwn(deliverySchema.shape, key)).toBe(true)
    }
    expect(sessionStorage.getItem('checkout')).not.toContain(CPF)
    // durante o envio (e até a troca de tela) o botão fica bloqueado, sem perder o foco
    expect(button.getAttribute('aria-disabled')).toBe('true')
  })

  test('o CPF não é gravado em nenhum armazenamento, nem em dígitos nem com máscara', async () => {
    const sessionSetItem = vi.spyOn(sessionStorage, 'setItem')
    const localSetItem = vi.spyOn(local, 'setItem')
    render(page())
    fillValid()
    for (const control of [...screen.getAllByRole('textbox'), screen.getByRole('combobox')]) {
      fireEvent.blur(control)
    }
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalled())

    // o espião está ligado: o envio gravou o estado do checkout
    expect(sessionSetItem).toHaveBeenCalled()
    const stored = [...sessionSetItem.mock.calls, ...localSetItem.mock.calls]
    for (const [key, value] of stored) {
      expect([key, value.includes(CPF)]).toEqual([key, false])
      expect([key, value.includes('529.982.247-25')]).toEqual([key, false])
    }
  })

  test('nada pessoal vai ao localStorage', async () => {
    const setItem = vi.spyOn(local, 'setItem')
    render(page())
    fillValid()
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalled())
    expect(setItem).not.toHaveBeenCalled()
  })
})

describe('DeliveryForm: cliente logado', () => {
  test('e-mail da conta, só leitura e dito na ajuda (vence o do estado)', async () => {
    auth.user = { email: ACCOUNT_EMAIL }
    const { rerender } = render(page(false))
    act(() => checkout.save({ email: EMAIL }))
    rerender(page())
    const email = field('E-mail')
    expect(email.value).toBe(ACCOUNT_EMAIL)
    expect(email.readOnly).toBe(true)
    expect(email.disabled).toBe(false)
    const help = (email.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
    expect(help).toContain('É o e-mail da sua conta.')

    // campo só leitura: o cliente não digita nele
    fillValid({ email: false })
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalled())
    expect(checkout.email).toBe(ACCOUNT_EMAIL)
  })

  test('o login chega depois da 1ª renderização: o e-mail trava quando ele chega', () => {
    auth.user = undefined
    const { rerender } = render(page())
    expect(field('E-mail').readOnly).toBe(false)
    auth.user = { email: ACCOUNT_EMAIL }
    rerender(page())
    expect(field('E-mail').value).toBe(ACCOUNT_EMAIL)
    expect(field('E-mail').readOnly).toBe(true)
  })
})

describe('DeliveryForm: pedido de foco do Pagamento', () => {
  test('sob StrictMode, consumido uma vez: o foco vai ao CPF', async () => {
    const tree = (form: boolean) => <StrictMode>{page(form)}</StrictMode>
    const { rerender } = render(tree(false))
    act(() => checkout.requestFocus('cpf'))
    rerender(tree(true))
    await waitFor(() => expect(document.activeElement).toBe(field('CPF')))
    expect(field('CPF').tagName).toBe('INPUT')
    expect(checkout.takeFocusRequest()).toBeNull()
  })

  test('sem pedido, o foco não é movido', async () => {
    render(page())
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
    expect(document.activeElement).toBe(document.body)
  })
})

/* --- 13C2: o endereço pelo CEP ("CEP primeiro" de checkout-entrega.html) --- */

const PAC = {
  servico: 'pac',
  transportadora: 'Correios',
  nome: 'PAC',
  precoCentavos: 1890,
  prazoMin: 6,
  prazoMax: 9,
  chegaAte: '2026-11-26',
} as const
const PAULISTA: QuoteBody = {
  local: { cidade: 'São Paulo', uf: 'SP', rua: 'Avenida Paulista', bairro: 'Bela Vista' },
  diasPostagem: 1,
  opcoes: [PAC],
}
const CENTRO_RIO: QuoteBody = {
  local: { cidade: 'Rio de Janeiro', uf: 'RJ', rua: 'Rua Primeiro de Março', bairro: 'Centro' },
  diasPostagem: 1,
  opcoes: [PAC],
}
/** CEP geral da cidade: o ViaCEP não traz rua nem bairro. */
const SANTO_ANDRE: QuoteBody = {
  local: { cidade: 'Santo André', uf: 'SP' },
  diasPostagem: 1,
  opcoes: [PAC],
}
const NO_PLACE: QuoteBody = { local: null, diasPostagem: 1, opcoes: [PAC] }
const UNAVAILABLE_REPLY: Reply = { status: 503, body: { erro: 'indisponivel' } }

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
const expectVisible = (element: Element | null, name = '') =>
  expect([name, isVisible(element)]).toEqual([name, true])
const expectHidden = (element: Element | null, name = '') =>
  expect([name, isVisible(element)]).toEqual([name, false])
/** Rua, Bairro, Cidade e UF do cartão Endereço. */
const expectAddress = (street: string, district: string, city: string, state: string) => {
  expect(field('Rua / Avenida').value).toBe(street)
  expect(field('Bairro').value).toBe(district)
  expect(field('Cidade').value).toBe(city)
  expect(field('UF').value).toBe(state)
}

/** Os campos que a consulta revela (escondidos até haver endereço). */
const ADDRESS_LABELS = [
  'Rua / Avenida',
  'Número',
  'Complemento (opcional)',
  'Bairro',
  'Cidade',
  'UF',
  'Quem vai receber (opcional)',
  'Ponto de referência (opcional)',
]
const cepField = () => field('Comece pelo CEP')
const typeCep = (cep: string) => change('Comece pelo CEP', cep)
const skeleton = () => document.querySelector<HTMLElement>('[data-slot="address-skeleton"]')
/** A linha "bairro, cidade — UF · CEP" (sem o botão). */
const placeLine = () => document.querySelector<HTMLElement>('[data-slot="cep-place"] p')
const changeCepButton = () => screen.getByRole('button', { name: 'Trocar CEP', hidden: true })
const expectAddressHidden = () => {
  for (const label of ADDRESS_LABELS) expectHidden(field(label), label)
}
const expectAddressVisible = () => {
  for (const label of ADDRESS_LABELS) expectVisible(field(label), label)
}
/** Uma resposta da rota que só chega quando o teste mandar. */
function pending() {
  let resolve!: (reply: Reply) => void
  const promise = new Promise<Reply>((done) => {
    resolve = done
  })
  return { promise, resolve: (reply: Reply) => act(async () => resolve(reply)) }
}
/** Espera a rota responder e a tela trocar (o endereço à vista). */
const revealed = () => waitFor(() => expectVisible(field('Rua / Avenida')))
/** Deixa as tarefas pendentes rodarem (o `setTimeout` do hook, o `fetch`). */
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

function fillIdentification() {
  change('E-mail', EMAIL)
  change('Nome completo', CONTACT.name)
  change('Celular / WhatsApp', CONTACT.phone)
  change('CPF', CPF)
}

describe('DeliveryForm: endereço pelo CEP (13C2)', () => {
  test('sem CEP: só o CEP à vista, com a dica e "Não sei meu CEP"; nada é cotado', async () => {
    render(shop())
    expectVisible(cepField())
    const hint = screen.getByText('Só o CEP — a gente preenche o resto.')
    expectVisible(hint)
    expect((cepField().getAttribute('aria-describedby') ?? '').split(' ')).toContain(hint.id)
    expectVisible(screen.getByRole('link', { name: 'Não sei meu CEP (abre em nova aba)' }))
    expectAddressHidden()
    expectHidden(placeLine())
    // CEP incompleto ou inválido também não cota
    typeCep('0131010')
    await settle()
    expect(route).not.toHaveBeenCalled()
    expect(skeleton()).toBeNull()
  })

  test('8 números: cota já; consultando, o esqueleto (aria-hidden, sem aria-busy nem anúncio próprio)', async () => {
    const reply = pending()
    route.mockReturnValue(reply.promise)
    const { container } = render(shop())
    typeCep('01310100')
    await waitFor(() =>
      expect(route).toHaveBeenCalledExactlyOnceWith({
        cep: '01310100',
        itens: [{ produto: 7, variacao: 21, quantidade: 2 }],
      }),
    )
    expectVisible(skeleton())
    expect(skeleton()!.getAttribute('aria-hidden')).toBe('true')
    expect(container.querySelector('[aria-busy]')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    expectAddressHidden()
    await reply.resolve(ok(PAULISTA))
    await revealed()
    expect(skeleton()).toBeNull()
  })

  test('resposta com local: preenche rua, bairro, cidade e UF; campos e a linha com "Trocar CEP" à vista', async () => {
    route.mockResolvedValue(ok(PAULISTA))
    render(shop())
    typeCep('01310100')
    await revealed()
    expectAddressVisible()
    expectAddress('Avenida Paulista', 'Bela Vista', 'São Paulo', 'SP')
    expect(field('Número').value).toBe('')
    expectVisible(placeLine())
    expect(placeLine()!.textContent).toBe('Bela Vista, São Paulo — SP · CEP 01310-100')
    expectVisible(changeCepButton())
    // o CEP grande (e a dica) sai da tela
    expectHidden(cepField())
    expectHidden(screen.queryByText('Só o CEP — a gente preenche o resto.'))
  })

  test('CEP geral da cidade (sem rua nem bairro): a linha "cidade — UF"', async () => {
    route.mockResolvedValue(ok(SANTO_ANDRE))
    render(shop())
    typeCep('09010000')
    await revealed()
    expect(placeLine()!.textContent).toBe('Santo André — SP · CEP 09010-000')
    expectAddress('', '', 'Santo André', 'SP')
  })

  test('UF fora das 27 não é preenchida: a UF fica vazia e é o 1º campo vazio (recebe o foco)', async () => {
    const elsewhere: QuoteBody = {
      ...PAULISTA,
      local: { cidade: 'Cidade Nova', uf: 'XX', rua: 'Rua A', bairro: 'Bairro B' },
    }
    route.mockResolvedValueOnce(ok(PAULISTA)).mockResolvedValueOnce(ok(elsewhere))
    render(shop())
    typeCep('01310100')
    await revealed()
    change('Número', '1000')
    // "Trocar CEP" leva o foco ao CEP; a nova consulta o tira de lá
    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await revealed()
    expect(field('Cidade').value).toBe('Cidade Nova')
    expect(field('UF').value).toBe('')
    // a UF ficou vazia de verdade (não só na tela): o foco a acha como o 1º campo vazio
    expect(document.activeElement).toBe(field('UF'))
  })

  test.each([
    ['sem local (ViaCEP fora ou CEP sem cadastro)', ok(NO_PLACE)],
    ['Melhor Envio fora (indisponivel)', UNAVAILABLE_REPLY],
  ])('%s: campos à vista e vazios, a linha só com o CEP', async (_, reply) => {
    route.mockResolvedValue(reply)
    render(shop())
    typeCep('01310100')
    await revealed()
    expectAddressVisible()
    for (const label of ['Rua / Avenida', 'Bairro', 'Cidade', 'UF']) {
      expect(field(label).value, label).toBe('')
    }
    expect(placeLine()!.textContent).toBe('CEP 01310-100')
    expectVisible(changeCepButton())
  })

  test.each([
    ['cep', 400, 'Informe um CEP válido (8 números).'],
    ['naoEncontrado', 404, 'CEP não encontrado. Confira os números.'],
  ])(
    'CEP recusado (%s): erro no campo do CEP, campos escondidos, o foco fica',
    async (erro, status, message) => {
      const reply = pending()
      route.mockReturnValue(reply.promise)
      render(shop())
      typeCep('01310100')
      // o cliente já está em outro campo quando a recusa chega
      const name = field('Nome completo')
      name.focus()
      await reply.resolve({ status, body: { erro } })
      await screen.findByText(message)
      expectVisible(cepField())
      expect(cepField().getAttribute('aria-invalid')).toBe('true')
      expect(document.activeElement).toBe(name)
      expectAddressHidden()
      expect(skeleton()).toBeNull()
      // o blur não apaga o erro da rota (o CEP tem 8 números válidos)
      fireEvent.blur(cepField())
      await settle()
      expectVisible(screen.getByText(message))
    },
  )

  test('endereço salvo ("Alterar"): campos à vista ao abrir, e a consulta não pisa no que veio do estado', async () => {
    route.mockResolvedValue(ok(CENTRO_RIO))
    const { rerender } = render(shop(false))
    act(() => checkout.save({ email: EMAIL, contact: CONTACT, delivery: DELIVERY }))
    rerender(shop())
    expectAddressVisible()
    expectHidden(cepField())
    await waitFor(() => expect(route).toHaveBeenCalled())
    await settle()
    expectAddress('Avenida Paulista', 'Bela Vista', 'São Paulo', 'SP')
    expectAddressVisible()
  })

  test('endereço salvo ("Alterar") e outro CEP: rua, bairro, cidade e UF passam a ser os do CEP novo; número e complemento ficam', async () => {
    route.mockResolvedValueOnce(ok(PAULISTA)).mockResolvedValueOnce(ok(CENTRO_RIO))
    const { rerender } = render(shop(false))
    act(() =>
      checkout.save({
        email: EMAIL,
        contact: CONTACT,
        cpf: CPF,
        delivery: { ...DELIVERY, complement: 'Apto 12' },
      }),
    )
    rerender(shop())
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    await settle()
    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await revealed()
    expect(placeLine()!.textContent).toBe('Centro, Rio de Janeiro — RJ · CEP 20010-000')
    expectAddress('Rua Primeiro de Março', 'Centro', 'Rio de Janeiro', 'RJ')
    expect(field('Número').value).toBe('1000')
    expect(field('Complemento (opcional)').value).toBe('Apto 12')
    // o que é gravado é o endereço do CEP novo, não a Paulista com o CEP do Rio
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/pagamento'))
    expect(checkout.delivery).toMatchObject({
      postalCode: '20010000',
      street: 'Rua Primeiro de Março',
      number: '1000',
      complement: 'Apto 12',
      district: 'Centro',
      city: 'Rio de Janeiro',
      state: 'RJ',
    })
  })

  test('F5: o endereço guardado no sessionStorage deixa os campos à vista depois de hidratar', async () => {
    route.mockResolvedValue(ok(PAULISTA))
    sessionStorage.setItem(
      'checkout',
      JSON.stringify({
        version: 1,
        email: EMAIL,
        contact: CONTACT,
        delivery: DELIVERY,
        shipping: null,
      }),
    )
    const container = document.createElement('div')
    container.innerHTML = renderToString(shop())
    document.body.append(container)
    render(shop(), { container, hydrate: true })
    expectAddressVisible()
    expect(field('Rua / Avenida').value).toBe('Avenida Paulista')
    await settle()
  })

  test('"Trocar CEP": o CEP volta com foco e texto selecionado; os campos somem guardando o que foi digitado', async () => {
    route.mockResolvedValue(ok(PAULISTA))
    render(shop())
    typeCep('01310100')
    await revealed()
    change('Número', '1000')
    changeCepButton().focus()
    fireEvent.click(changeCepButton())
    expectVisible(cepField())
    expect(document.activeElement).toBe(cepField())
    expect([cepField().selectionStart, cepField().selectionEnd]).toEqual([0, 9])
    expectAddressHidden()
    expectHidden(placeLine())
    expect(field('Número').value).toBe('1000')
    expect(field('Rua / Avenida').value).toBe('Avenida Paulista')
    // com o mesmo CEP no campo, nada volta sozinho
    await settle()
    expectAddressHidden()
  })

  test.each([
    [
      'com rua e bairro',
      '20010000',
      CENTRO_RIO,
      ['Rua Primeiro de Março', 'Centro', 'Rio de Janeiro', 'RJ'],
      'Centro, Rio de Janeiro — RJ · CEP 20010-000',
    ],
    [
      'geral da cidade, sem rua nem bairro',
      '09010000',
      SANTO_ANDRE,
      ['', '', 'Santo André', 'SP'],
      'Santo André — SP · CEP 09010-000',
    ],
  ] as const)(
    'novo CEP depois de "Trocar CEP" (%s): rua, bairro, cidade e UF passam a ser os dele, também os que o cliente digitou',
    async (_, cep, reply, [street, district, city, state], line) => {
      route.mockResolvedValueOnce(ok(PAULISTA)).mockResolvedValueOnce(ok(reply))
      render(shop())
      typeCep('01310100')
      await revealed()
      // o cliente digita a rua e o bairro à mão: valem para este CEP
      change('Rua / Avenida', 'Alameda Santos')
      change('Bairro', 'Jardins')
      change('Número', '1000')
      change('Complemento (opcional)', 'Apto 12')
      fireEvent.click(changeCepButton())
      typeCep(cep)
      await revealed()
      expect(placeLine()!.textContent).toBe(line)
      expectAddress(street, district, city, state)
      // o que a consulta nunca toca
      expect(field('Número').value).toBe('1000')
      expect(field('Complemento (opcional)').value).toBe('Apto 12')
    },
  )

  test('novo CEP sem local depois de "Trocar CEP": rua, bairro, cidade e UF ficam vazios para preencher à mão, também os que o cliente digitou', async () => {
    route.mockResolvedValueOnce(ok(PAULISTA)).mockResolvedValueOnce(ok(NO_PLACE))
    render(shop())
    typeCep('01310100')
    await revealed()
    change('Cidade', 'São Paulo (capital)')
    change('Número', '1000')
    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await waitFor(() => expect(placeLine()!.textContent).toBe('CEP 20010-000'))
    await revealed()
    expectAddress('', '', '', '')
    expect(field('Número').value).toBe('1000')
  })

  test('o mesmo CEP respondido de novo (recotação): a rua que o cliente corrigiu fica', async () => {
    const again: QuoteBody = {
      ...PAULISTA,
      local: { ...PAULISTA.local!, rua: 'Av. Paulista', bairro: 'Cerqueira César' },
    }
    route.mockResolvedValueOnce(ok(PAULISTA)).mockResolvedValueOnce(ok(again))
    const { rerender } = render(shop())
    typeCep('01310100')
    await revealed()
    change('Rua / Avenida', 'Alameda Santos')
    rerender(page(true, [{ ...VELA, quantity: 3 }]))
    // a nova resposta chegou à tela (a linha do lugar é dela)
    await waitFor(
      () =>
        expect(placeLine()!.textContent).toBe('Cerqueira César, São Paulo — SP · CEP 01310-100'),
      { timeout: 2000 },
    )
    // a rua é do cliente; o bairro, que a consulta preencheu e ele não mexeu, segue a resposta
    expectAddress('Alameda Santos', 'Cerqueira César', 'São Paulo', 'SP')
  })

  test('o que o cliente digita durante a consulta do CEP novo já é do CEP novo: fica quando a resposta chega', async () => {
    const reply = pending()
    route.mockResolvedValueOnce(ok(PAULISTA)).mockReturnValueOnce(reply.promise)
    render(shop())
    fillIdentification()
    typeCep('01310100')
    await revealed()
    change('Número', '1000')
    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    // o envio durante a consulta põe os campos (já vazios) à vista
    await submit()
    await waitFor(() => expectAddressVisible())
    expectAddress('', '', '', '')
    change('Rua / Avenida', 'Rua do Ouvidor')
    await reply.resolve(ok(CENTRO_RIO))
    await waitFor(() =>
      expect(placeLine()!.textContent).toBe('Centro, Rio de Janeiro — RJ · CEP 20010-000'),
    )
    expectAddress('Rua do Ouvidor', 'Centro', 'Rio de Janeiro', 'RJ')
    expect(field('Número').value).toBe('1000')
  })

  test('o mesmo CEP digitado de novo revela os campos sem esperar outra resposta', async () => {
    route.mockResolvedValueOnce(ok(PAULISTA)).mockReturnValue(new Promise<Reply>(() => {}))
    render(shop())
    typeCep('01310100')
    await revealed()
    fireEvent.click(changeCepButton())
    typeCep('0131010')
    expectAddressHidden()
    typeCep('01310100')
    expectAddressVisible()
    expect(field('Rua / Avenida').value).toBe('Avenida Paulista')
  })

  test('recotação (os itens mudam) não esconde os campos já à vista', async () => {
    route.mockResolvedValueOnce(ok(PAULISTA)).mockReturnValue(new Promise<Reply>(() => {}))
    const { rerender } = render(shop())
    typeCep('01310100')
    await revealed()
    rerender(page(true, [{ ...VELA, quantity: 3 }]))
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    expectAddressVisible()
    expect(skeleton()).toBeNull()
  })

  test('sem linha vendável: campos à vista e nada é cotado', async () => {
    render(page())
    typeCep('01310100')
    await settle()
    expectAddressVisible()
    expectVisible(cepField())
    // a dica prometeria preencher o que já está à vista
    expectHidden(screen.queryByText('Só o CEP — a gente preenche o resto.'))
    expect(route).not.toHaveBeenCalled()
  })

  test('com a cotação do frete, nada é gravado no localStorage: da resposta ao envio (o "frete" é só leitura)', async () => {
    const setItem = vi.spyOn(local, 'setItem')
    route.mockResolvedValue(ok(PAULISTA))
    render(shop())
    fillIdentification()
    typeCep('01310100')
    // a resposta da cotação chegou: o endereço veio dela
    await revealed()
    expectAddress('Avenida Paulista', 'Bela Vista', 'São Paulo', 'SP')
    change('Número', '1000')
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/pagamento'))
    expect(setItem).not.toHaveBeenCalled()
    expect(local.getItem('frete')).toBeNull()
  })

  test('axe sem violações consultando e com o endereço à vista', async () => {
    const reply = pending()
    route.mockReturnValue(reply.promise)
    const { container } = render(shop())
    typeCep('01310100')
    await waitFor(() => expect(skeleton()).not.toBeNull())
    expect(await axeViolations(container)).toEqual([])
    await reply.resolve(ok(PAULISTA))
    await revealed()
    expect(await axeViolations(container)).toEqual([])
  })
})

describe('DeliveryForm: foco quando o CEP sai da tela (13C2)', () => {
  test('estava no CEP: depois da consulta, vai ao Número', async () => {
    route.mockResolvedValue(ok(PAULISTA))
    render(shop())
    cepField().focus()
    typeCep('01310100')
    await revealed()
    expect(document.activeElement).toBe(field('Número'))
  })

  test('estava no CEP, endereço à mão (sem local): vai à Rua', async () => {
    route.mockResolvedValue(ok(NO_PLACE))
    render(shop())
    cepField().focus()
    typeCep('01310100')
    await revealed()
    expect(document.activeElement).toBe(field('Rua / Avenida'))
  })

  test('com "Sem número" marcado: vai à caixa', async () => {
    route.mockResolvedValue(ok(CENTRO_RIO))
    const { rerender } = render(shop(false))
    act(() => checkout.save({ delivery: { ...DELIVERY, number: 'S/N' } }))
    rerender(shop())
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    await settle()
    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    await revealed()
    expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: 'Sem número' }))
  })

  test('estava em outro campo: o foco fica nele (WCAG 3.2.2)', async () => {
    route.mockResolvedValue(ok(PAULISTA))
    render(shop())
    typeCep('01310100')
    const name = field('Nome completo')
    name.focus()
    await revealed()
    expect(document.activeElement).toBe(name)
  })
})

describe('DeliveryForm: envio e resumo com o endereço escondido (13C2)', () => {
  test('o resumo não tem link para campo escondido: só Identificação e CEP', async () => {
    render(shop())
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    expect(summaryTexts()).toEqual([
      'Digite seu e-mail.',
      'Digite seu nome e sobrenome.',
      'Informe o celular.',
      'Informe o CPF.',
      'Informe o CEP.',
    ])
    expectAddressHidden()
    expect(router.push).not.toHaveBeenCalled()
  })

  test('consulta em andamento e nenhum erro à vista: os campos aparecem e os erros deles vão ao resumo', async () => {
    route.mockReturnValue(new Promise<Reply>(() => {}))
    render(shop())
    fillIdentification()
    typeCep('01310100')
    await waitFor(() => expect(skeleton()).not.toBeNull())
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    expectAddressVisible()
    expect(skeleton()).toBeNull()
    expect(summaryTexts()).toEqual([
      'Digite a rua.',
      'Digite o número ou marque "Sem número".',
      'Digite o bairro.',
      'Digite a cidade.',
      'Selecione a UF.',
    ])
    expect(router.push).not.toHaveBeenCalled()
  })

  test('CEP recusado pela rota: o envio não passa e o erro volta no campo e no resumo', async () => {
    route.mockResolvedValue({ status: 404, body: { erro: 'naoEncontrado' } })
    render(shop())
    fillIdentification()
    typeCep('01310100')
    await screen.findByText('CEP não encontrado. Confira os números.')
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual(['CEP não encontrado. Confira os números.']))
    expect(cepField().getAttribute('aria-invalid')).toBe('true')
    expect(screen.getAllByText('CEP não encontrado. Confira os números.')).toHaveLength(2)
    expect(router.push).not.toHaveBeenCalled()
  })

  test('CEP novo sem resposta: o endereço do CEP anterior sai na hora e nunca é gravado com o CEP novo', async () => {
    route.mockResolvedValueOnce(ok(PAULISTA)).mockReturnValue(new Promise<Reply>(() => {}))
    render(shop())
    fillIdentification()
    typeCep('01310100')
    await revealed()
    // o bairro e o número são do cliente
    change('Bairro', 'Jardins')
    change('Número', '1000')
    fireEvent.click(changeCepButton())
    // CEP incompleto: nada sai
    typeCep('2004000')
    expectAddress('Avenida Paulista', 'Jardins', 'São Paulo', 'SP')
    // CEP novo (a consulta dele não volta): rua, bairro, cidade e UF eram do anterior e saem
    typeCep('20040002')
    expectAddress('', '', '', '')
    expect(field('Número').value).toBe('1000')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    // o 1º envio mostra os campos, com os erros dos que ficaram vazios
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    expectAddressVisible()
    expect(summaryTexts()).toEqual([
      'Digite a rua.',
      'Digite o bairro.',
      'Digite a cidade.',
      'Selecione a UF.',
    ])
    // o 2º envio não grava a Paulista com o CEP do Rio
    await submit()
    await settle()
    expect(router.push).not.toHaveBeenCalled()
    expect(checkout.delivery).toBeNull()
  })

  test('"Trocar CEP" sem CEP novo e enviar: os campos voltam e nada é enviado', async () => {
    route.mockResolvedValue(ok(PAULISTA))
    render(shop())
    fillIdentification()
    typeCep('01310100')
    await revealed()
    change('Número', '1000')
    fireEvent.click(changeCepButton())
    expectAddressHidden()
    // o foco sai do CEP antes do envio: só o pedido de foco do envio o leva ao endereço
    submitButton().focus()
    await submit()
    await waitFor(() => expectAddressVisible())
    expect(router.push).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(field('Número'))
    // o botão não fica preso em "Enviando…"
    expect(submitButton().getAttribute('aria-disabled')).toBeNull()
    // agora com o endereço à vista, o envio passa
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/pagamento'))
  })
})

describe('DeliveryForm: CEP recusado com o endereço à vista (13C2)', () => {
  const NOT_FOUND: Reply = { status: 404, body: { erro: 'naoEncontrado' } }
  const NOT_FOUND_TEXT = 'CEP não encontrado. Confira os números.'

  /** "Alterar": tudo salvo (o CPF em memória) e o formulário aberto. */
  function openSaved(delivery: CheckoutDelivery = DELIVERY) {
    const { rerender } = render(shop(false))
    act(() => checkout.save({ email: EMAIL, contact: CONTACT, cpf: CPF, delivery }))
    rerender(shop())
  }
  /** O cliente vai ao CEP recusado e apaga 1 número: o CEP segue à vista, com o foco. */
  function eraseOneDigit() {
    cepField().focus()
    typeCep('0131010')
    expectVisible(cepField())
    expect(document.activeElement).toBe(cepField())
    // a linha do lugar não aparece no lugar dele (seria "CEP " vazio)
    expectHidden(placeLine())
  }

  test('endereço salvo: apagar 1 número não esconde o CEP, e o envio responde no resumo', async () => {
    route.mockResolvedValue(NOT_FOUND)
    openSaved()
    await screen.findByText(NOT_FOUND_TEXT)
    expectVisible(cepField())
    expectAddressVisible()
    eraseOneDigit()
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    expect(summaryTexts()).toEqual(['Informe um CEP válido (8 números).'])
    expect(router.push).not.toHaveBeenCalled()
  })

  test('envio durante a consulta e depois a recusa: apagar 1 número não esconde o CEP, e o envio responde no resumo', async () => {
    const reply = pending()
    route.mockReturnValue(reply.promise)
    render(shop())
    fillIdentification()
    typeCep('01310100')
    await waitFor(() => expect(skeleton()).not.toBeNull())
    // o envio revela o endereço (vazio) antes de a consulta voltar
    await submit()
    await waitFor(() => expectAddressVisible())
    await reply.resolve(NOT_FOUND)
    // a recusa traz o CEP de volta, com o erro (no campo e, já tendo havido envio, no resumo)
    await waitFor(() => expect(summaryTexts()).toContain(NOT_FOUND_TEXT))
    expectVisible(cepField())
    eraseOneDigit()
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    expect(summaryTexts()).toEqual([
      'Informe um CEP válido (8 números).',
      'Digite a rua.',
      'Digite o número ou marque "Sem número".',
      'Digite o bairro.',
      'Digite a cidade.',
      'Selecione a UF.',
    ])
    expect(router.push).not.toHaveBeenCalled()
  })

  test('o CEP corrigido: à vista durante a nova consulta; a resposta com endereço o troca pela linha do lugar', async () => {
    const reply = pending()
    route.mockResolvedValueOnce(NOT_FOUND).mockReturnValueOnce(reply.promise)
    openSaved()
    await screen.findByText(NOT_FOUND_TEXT)
    cepField().focus()
    typeCep('20010000')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    expectVisible(cepField())
    expect(document.activeElement).toBe(cepField())
    await reply.resolve(ok(CENTRO_RIO))
    await waitFor(() => expectHidden(cepField()))
    expect(placeLine()!.textContent).toBe('Centro, Rio de Janeiro — RJ · CEP 20010-000')
    expectVisible(placeLine())
    // o CEP saiu da tela com o foco nele: vai ao endereço (o número, do estado, fica)
    expect(document.activeElement).toBe(field('Número'))
    expect(field('Número').value).toBe('1000')
    // rua, bairro, cidade e UF eram do CEP recusado: agora são os do CEP corrigido
    expectAddress('Rua Primeiro de Março', 'Centro', 'Rio de Janeiro', 'RJ')
  })

  test('rede de segurança: erro do CEP com o CEP escondido (estado com CEP incompleto) → o envio o mostra e o erro entra no resumo', async () => {
    openSaved({ ...DELIVERY, postalCode: '0131010' })
    expectAddressVisible()
    expectHidden(cepField())
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    expectVisible(cepField())
    expect(summaryTexts()).toEqual(['Informe um CEP válido (8 números).'])
    expect(router.push).not.toHaveBeenCalled()
  })
})
