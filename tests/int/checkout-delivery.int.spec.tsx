import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode, useEffect, useLayoutEffect } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CheckoutStateProvider, useCheckoutState } from '@/components/Checkout/CheckoutState'
import { DeliveryForm } from '@/components/Checkout/DeliveryForm'
import { DeliveryStep } from '@/components/Checkout/DeliveryStep'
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
 * A guarda da tela (só a `DeliveryStep` a usa): pronta, com as linhas do teste; o teste
 * que abre a tela desde o esqueleto começa em `checking`.
 */
const guard = vi.hoisted(() => ({
  status: 'ready' as 'checking' | 'ready',
  lines: [] as CartLineData[],
}))
vi.mock('@/components/Checkout/useCheckoutGuard', () => ({
  useCheckoutGuard: () => ({ status: guard.status, lines: guard.lines }),
}))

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
  const { status, body } = await untilAborted(route(JSON.parse(String(init.body))), init.signal)
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
/** Como o `fetch` de verdade: o `signal` abortado (o tempo limite da cotação) rejeita na hora. */
function untilAborted(reply: Promise<Reply> | Reply, signal?: AbortSignal | null) {
  return new Promise<Reply>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
    Promise.resolve(reply).then(resolve, reject)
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

/**
 * Toda escrita no `localStorage` a partir daqui: gravar, apagar e chave posta direto no
 * objeto. Sem escrita nenhuma, devolve `NO_WRITES` (espiar só o `setItem` deixaria passar o
 * `removeItem` que apaga o CEP do carrinho).
 */
function watchLocal() {
  const setItem = vi.spyOn(local, 'setItem')
  const removeItem = vi.spyOn(local, 'removeItem')
  const own = Object.keys(local)
  return () => ({
    setItem: setItem.mock.calls,
    removeItem: removeItem.mock.calls,
    added: Object.keys(local).filter((key) => !own.includes(key)),
  })
}
const NO_WRITES = { setItem: [], removeItem: [], added: [] }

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
  guard.status = 'ready'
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
        version: 2,
        email: EMAIL,
        contact: CONTACT,
        delivery: DELIVERY,
        shipping: null,
      }),
    )
    const consoleError = vi.spyOn(console, 'error')
    const container = document.createElement('div')
    container.innerHTML = renderToString(page())
    document.body.append(container)
    render(page(), { container, hydrate: true })
    expect(field('Nome completo').value).toBe('Maria Silva')
    expect(field('Comece pelo CEP').value).toBe('01310-100')
    expect(field('CPF').value).toBe('')
    // o HTML do servidor e o 1º desenho do navegador são iguais: o React não avisa diferença
    expect(consoleError).not.toHaveBeenCalled()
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

  test('o que chega ao campo antes dos dados salvos fica: eles só preenchem o campo vazio', () => {
    sessionStorage.setItem(
      'checkout',
      JSON.stringify({
        version: 2,
        email: EMAIL,
        contact: CONTACT,
        delivery: DELIVERY,
        shipping: null,
      }),
    )
    const writes = watchLocal()
    /**
     * Um valor no campo antes de os dados salvos entrarem: num efeito de layout, que roda antes
     * do efeito do formulário que os aplica (no navegador eles entram antes do preenchimento
     * dele; o e2e da Entrega prova esse caminho).
     */
    let emailAtFill: string | null = null
    function FillBeforeStart() {
      useLayoutEffect(() => {
        // os dados salvos ainda não entraram (senão o teste passaria sem a regra)
        emailAtFill = field('E-mail').value
        change('Nome completo', 'Joana Souza')
      }, [])
      return null
    }
    render(
      <CheckoutStateProvider>
        <DeliveryForm lines={[]} />
        <FillBeforeStart />
      </CheckoutStateProvider>,
    )
    expect(emailAtFill).toBe('')
    expect(field('Nome completo').value).toBe('Joana Souza')
    expect(field('E-mail').value).toBe(EMAIL)
    expect(field('Celular / WhatsApp').value).toBe('(11) 98765-4321')
    expect(field('Rua / Avenida').value).toBe('Avenida Paulista')
    // nada pessoal é gravado no `localStorage`, nem o nome novo no estado do checkout (só no
    // rascunho da Entrega, da aba: auditoria 2.8)
    expect(writes()).toEqual(NO_WRITES)
    expect(sessionStorage.getItem('checkout')).not.toContain('Joana')
  })

  test('CEP do carrinho (localStorage["frete"]); o do estado vence; nada é gravado lá', () => {
    const frete = JSON.stringify({ cep: '09010000', servico: 'pac' })
    local.setItem('frete', frete)
    const writes = watchLocal()
    const first = render(page())
    expect(field('Comece pelo CEP').value).toBe('09010-000')
    first.unmount()
    // O estado nasce do envio da Entrega, que regrava o rascunho com os mesmos valores; aqui ele
    // é gravado direto, e o rascunho da 1ª visita (com o CEP do carrinho) sai antes.
    sessionStorage.removeItem('checkout_entrega')

    const { rerender } = render(page(false))
    act(() => checkout.save({ delivery: DELIVERY }))
    rerender(page())
    expect(field('Comece pelo CEP').value).toBe('01310-100')
    expect(writes()).toEqual(NO_WRITES)
    expect(local.getItem('frete')).toBe(frete)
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

  test('número longo demais: o resumo mostra o erro do limite com o nome do campo, não o texto do campo vazio', async () => {
    render(shop())
    await chooseShipping()
    fillValid()
    change('Número', '12345678901')
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual(['Número: use no máximo 10 caracteres.']))
    // ao lado do campo, o rótulo já diz qual é: o texto do contrato fica
    expect(document.getElementById(`${field('Número').id}-error`)?.textContent).toBe(
      'Use no máximo 10 caracteres.',
    )
  })

  test('limite de caracteres no resumo: cada erro diz o campo, pelo rótulo da tela sem o "(opcional)"', async () => {
    render(shop())
    await chooseShipping()
    fillValid()
    const long = 'a'.repeat(81)
    change('Nome completo', `Maria ${long}`)
    change('Rua / Avenida', long)
    change('Complemento (opcional)', long)
    change('Quem vai receber (opcional)', long)
    change('Ponto de referência (opcional)', long)
    await submit()
    await waitFor(() =>
      expect(summaryTexts()).toEqual([
        'Nome completo: use no máximo 80 caracteres.',
        'Rua / Avenida: use no máximo 80 caracteres.',
        'Complemento: use no máximo 80 caracteres.',
        'Quem vai receber: use no máximo 80 caracteres.',
        'Ponto de referência: use no máximo 80 caracteres.',
      ]),
    )
  })

  test('UF: a opção vazia fica vazia na tela e tem nome para o leitor de tela ("Selecione")', () => {
    render(page())
    const empty = field('UF').querySelector('option')!
    expect([empty.value, empty.textContent, empty.getAttribute('aria-label')]).toEqual([
      '',
      '',
      'Selecione',
    ])
  })

  test('o resumo segue a ordem dos campos na tela, não a ordem em que os erros surgiram', async () => {
    render(shop())
    await chooseShipping()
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
    render(shop())
    await chooseShipping()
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
    render(shop())
    await chooseShipping()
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

  test('apertar o "Continuar" com o ponteiro não tira o foco do campo (o erro do blur moveria o botão antes de soltar)', () => {
    render(page())
    // O apertar cancelado não troca o dono do foco; o `fireEvent` devolve `false` nesse caso.
    // O clique de verdade, com a tela se movendo, é provado no e2e da Entrega.
    expect(fireEvent.mouseDown(submitButton())).toBe(false)
  })

  // G10c: a regra é do formulário inteiro (medido no Chrome: o clique também se perdia em
  // "Trocar CEP" e em "Voltar ao carrinho"). Campo de texto fica de fora: nele o apertar põe o cursor.
  test('apertar um link ou um rótulo do formulário com o ponteiro também não tira o foco; apertar um campo de texto, sim', () => {
    render(page())
    expect(fireEvent.mouseDown(screen.getByRole('link', { name: 'Voltar ao carrinho' }))).toBe(
      false,
    )
    expect(fireEvent.mouseDown(field('E-mail').labels![0])).toBe(false)
    expect(fireEvent.mouseDown(field('E-mail'))).toBe(true)
  })

  test('com o endereço à vista: a caixa "Sem número" e o rádio do envio não tiram o foco; a lista da UF abre como sempre', async () => {
    render(shop())
    await chooseShipping()
    expect(fireEvent.mouseDown(screen.getByRole('checkbox', { name: 'Sem número' }))).toBe(false)
    expect(fireEvent.mouseDown(screen.getAllByRole('radio')[0])).toBe(false)
    expect(fireEvent.mouseDown(screen.getByRole('combobox', { name: 'UF' }))).toBe(true)
  })
})

describe('DeliveryForm: "Sem número"', () => {
  test('marcar grava S/N e desliga o campo; desmarcar limpa e religa; o foco fica na caixa', async () => {
    render(shop())
    await chooseShipping()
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

    // Com o ponteiro, o apertar não leva o foco à caixa (`keepFocusOnPress`): se ele estava
    // no Número, que a caixa desliga, vai à caixa em vez de cair no `body`.
    field('Número').focus()
    fireEvent.click(box)
    expect(field('Número').disabled).toBe(true)
    expect(document.activeElement).toBe(box)
    fireEvent.click(box)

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
    render(shop())
    await chooseShipping()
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
    // o topo do estado: só os 5 dados do checkout e a marca do total (nenhum campo do
    // formulário solto nele); a Entrega não marca o total
    const data = Object.entries(checkout).filter(
      ([key, value]) => typeof value !== 'function' && key !== 'hydrated',
    )
    expect(data.map(([key]) => key).sort()).toEqual([
      'contact',
      'cpf',
      'delivery',
      'email',
      'productsConfirm',
      'shipping',
    ])
    expect(checkout.productsConfirm).toBeNull()
    expect(sessionStorage.getItem('checkout')).not.toContain(CPF)
    // 13C3B: o frete escolhido e o valor que o cliente viu
    expect(checkout.shipping).toEqual({
      service: 'pac',
      seenCents: 1890,
      // o prazo da opção marcada, só para o resumo da Entrega no Pagamento
      minDays: 6,
      maxDays: 9,
      chegaAte: '2026-11-26',
    })
    // durante o envio (e até a troca de tela) o botão fica bloqueado, sem perder o foco
    expect(button.getAttribute('aria-disabled')).toBe('true')
  })

  test('o CPF não é gravado em nenhum armazenamento, nem em dígitos nem com máscara', async () => {
    const sessionSetItem = vi.spyOn(sessionStorage, 'setItem')
    const localSetItem = vi.spyOn(local, 'setItem')
    render(shop())
    await chooseShipping()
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

  test('nada pessoal vai ao localStorage: digitando, saindo de cada campo e enviando', async () => {
    const writes = watchLocal()
    render(shop())
    await chooseShipping()
    fillValid()
    for (const control of [...screen.getAllByRole('textbox'), screen.getByRole('combobox')]) {
      fireEvent.blur(control)
    }
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalled())
    expect(writes()).toEqual(NO_WRITES)
  })

  test('o e-mail vai sem os espaços das pontas (o do estado; o campo `email` já os tira do que se digita)', async () => {
    const { rerender } = render(shop(false))
    act(() => checkout.save({ email: `  ${EMAIL}  ` }))
    rerender(shop())
    await chooseShipping()
    fillValid({ email: false })
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/pagamento'))
    expect(checkout.email).toBe(EMAIL)
  })
})

describe('DeliveryForm: cliente logado', () => {
  test('e-mail da conta, só leitura e dito na ajuda (vence o do estado)', async () => {
    auth.user = { email: ACCOUNT_EMAIL }
    const { rerender } = render(shop(false))
    act(() => checkout.save({ email: EMAIL }))
    rerender(shop())
    const email = field('E-mail')
    expect(email.value).toBe(ACCOUNT_EMAIL)
    expect(email.readOnly).toBe(true)
    expect(email.disabled).toBe(false)
    const help = (email.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
    expect(help).toContain('É o e-mail da sua conta e não muda aqui.')

    // campo só leitura: o cliente não digita nele
    await chooseShipping()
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

  test('o login chega depois, com outro e-mail já no estado: o da conta troca o do estado e vai no envio', async () => {
    auth.user = undefined
    const { rerender } = render(shop(false))
    act(() => checkout.save({ email: EMAIL }))
    rerender(shop())
    expect(field('E-mail').value).toBe(EMAIL)
    expect(field('E-mail').readOnly).toBe(false)
    auth.user = { email: ACCOUNT_EMAIL }
    rerender(shop())
    expect(field('E-mail').value).toBe(ACCOUNT_EMAIL)
    expect(field('E-mail').readOnly).toBe(true)

    await chooseShipping()
    fillValid({ email: false })
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalled())
    expect(checkout.email).toBe(ACCOUNT_EMAIL)
  })
})

// Decisão do dono (07/12/2026): logada = e-mail da conta, sempre (é o que o servidor usa no
// pedido, `checkout-account-email.int`); a troca do e-mail digitado não é defeito.
describe('DeliveryForm: convidada que digita o e-mail e faz login', () => {
  test('o campo passa a mostrar o e-mail da conta, travado, e é ele que vai no envio', async () => {
    auth.user = undefined
    const { rerender } = render(shop())
    change('E-mail', 'digitado@exemplo.com.br')
    expect(field('E-mail').value).toBe('digitado@exemplo.com.br')

    auth.user = { email: ACCOUNT_EMAIL }
    rerender(shop())
    expect(field('E-mail').value).toBe(ACCOUNT_EMAIL)
    expect(field('E-mail').readOnly).toBe(true)

    await chooseShipping()
    fillValid({ email: false })
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalled())
    expect(checkout.email).toBe(ACCOUNT_EMAIL)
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

  test('CEP recusado no Pagamento: o CEP grande com a mensagem do servidor, em foco, uma vez', async () => {
    const message = 'A cidade e o estado não batem com o CEP. Confira.'
    route.mockResolvedValue(ok(PAULISTA))
    const { rerender } = render(shop(false))
    act(() => {
      checkout.save({ email: EMAIL, contact: CONTACT, cpf: CPF, delivery: DELIVERY })
      checkout.requestFocus({ field: 'postalCode', message })
    })
    rerender(shop())
    await waitFor(() => expect(document.activeElement).toBe(cepField()))
    expect(cepError()?.textContent).toBe(message)
    // a cotação do mesmo CEP responde: o CEP e a mensagem seguem à vista
    await settle()
    expectVisible(cepField(), 'CEP')
    expect(cepError()?.textContent).toBe(message)
    expectVisible(field('Rua / Avenida'), 'Rua')
    expect(checkout.takeFocusRequest()).toBeNull()
  })

  test('CEP recusado no Pagamento, sob StrictMode: o foco vai ao CEP uma vez; o estado mudando e outro desenho não o trazem de volta', async () => {
    const message = 'A cidade e o estado não batem com o CEP. Confira.'
    route.mockResolvedValue(ok(PAULISTA))
    const tree = (form: boolean) => <StrictMode>{shop(form)}</StrictMode>
    const { rerender } = render(tree(false))
    act(() => {
      checkout.save({ email: EMAIL, contact: CONTACT, cpf: CPF, delivery: DELIVERY })
      checkout.requestFocus({ field: 'postalCode', message })
    })
    rerender(tree(true))
    await waitFor(() => expect(document.activeElement).toBe(cepField()))
    // a cotação do CEP respondeu (o endereço à vista): o cliente vai ao nome
    await revealed()
    const name = field('Nome completo')
    name.focus()
    act(() => checkout.save({ email: 'outro@exemplo.com.br' }))
    rerender(tree(true))
    expect(document.activeElement).toBe(name)
    expect(cepError()?.textContent).toBe(message)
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

/**
 * 13C3B: sem frete escolhido o envio não passa. Os testes que enviam escolhem o PAC antes
 * (com a linha vendável, `shop()`); a resposta sem endereço não mexe no que eles digitam.
 */
async function chooseShipping() {
  route.mockResolvedValue(ok(NO_PLACE))
  change('Comece pelo CEP', DELIVERY.postalCode)
  fireEvent.click(await screen.findByRole('radio', { name: /^Correios PAC,/ }))
}
const radio = (name: 'PAC' | 'SEDEX') =>
  screen.getByRole('radio', { name: new RegExp(`^Correios ${name},`) }) as HTMLInputElement
/** Escolhe a opção (o rádio) já na tela. */
const pick = (name: 'PAC' | 'SEDEX') => fireEvent.click(radio(name))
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
/** Na página e escondido: `null` (o elemento nem existe) não passa; aí o teste diz `toBeNull()`. */
const expectHidden = (element: Element | null, name = '') =>
  expect([name, element?.isConnected ?? false, isVisible(element)]).toEqual([name, true, false])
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
/**
 * O erro ao lado do campo do CEP (o `-error` do `FieldShell`, ligado pelo `aria-describedby`).
 * Pelo campo, não pelo texto na tela inteira: a região viva das opções diz o mesmo texto.
 */
const cepError = () => document.getElementById(`${cepField().id}-error`)
const cepErrorShown = (message: string) =>
  waitFor(() => expect(cepError()?.textContent).toBe(message))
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
/**
 * Os itens mudam (`rerender` com outras linhas): o mesmo CEP é cotado de novo 400 ms depois
 * (`REQUOTE_DELAY_MS` do hook). O relógio simulado pula essa espera, sem 400 ms de verdade; o
 * `shouldAdvanceTime` deixa o `waitFor` andar.
 */
async function changeItems(rerender: () => void) {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    rerender()
    await act(async () => void (await vi.advanceTimersByTimeAsync(400)))
  } finally {
    vi.useRealTimers()
  }
}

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
    const hint = screen.getByText('Digite o CEP e buscamos o endereço.')
    expectVisible(hint)
    expect((cepField().getAttribute('aria-describedby') ?? '').split(' ')).toContain(hint.id)
    expectVisible(screen.getByRole('link', { name: 'Não sei meu CEP (abre em nova aba)' }))
    expectAddressHidden()
    expectHidden(placeLine())
    // CEP incompleto ou inválido também não cota
    typeCep('0131010')
    expect(skeleton()).toBeNull()
    await settle()
    // o 1º (e único) pedido é o do CEP inteiro: o incompleto nunca foi à rota
    route.mockResolvedValue(ok(PAULISTA))
    typeCep('01310100')
    await revealed()
    expect(route).toHaveBeenCalledExactlyOnceWith({
      cep: '01310100',
      itens: [{ produto: 7, variacao: 21, quantidade: 2 }],
    })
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
    // 13C3B: o único "Carregando…" é o da Forma de envio
    expect(screen.getAllByRole('status').map((status) => shippingCard().contains(status))).toEqual([
      true,
    ])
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
    expect(screen.queryByText('Digite o CEP e buscamos o endereço.')).toBeNull()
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
    // rua, bairro e cidade do CEP novo (nada do anterior); a UF fora das 27 fica vazia
    expectAddress('Rua A', 'Bairro B', 'Cidade Nova', '')
    expect(field('Número').value).toBe('1000')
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
      await cepErrorShown(message)
      expectVisible(cepField())
      expect(cepField().getAttribute('aria-invalid')).toBe('true')
      expect(document.activeElement).toBe(name)
      expectAddressHidden()
      expect(skeleton()).toBeNull()
      // o blur não apaga o erro da rota (o CEP tem 8 números válidos)
      fireEvent.blur(cepField())
      await settle()
      expect(cepError()?.textContent).toBe(message)
      expectVisible(cepError())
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
    pick('PAC')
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
        version: 2,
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

  test('"Trocar CEP" e o mesmo CEP colado por cima (o valor não muda): o endereço volta, com o foco nele', async () => {
    route.mockResolvedValue(ok(PAULISTA))
    render(shop())
    typeCep('01310100')
    await revealed()
    change('Número', '1000')
    fireEvent.click(changeCepButton())
    expectAddressHidden()
    // Colar o mesmo CEP (ou o preenchimento do navegador) não muda o valor: só o `input` chega.
    fireEvent.input(cepField(), { target: { value: '01310-100' } })
    await waitFor(() => expectAddressVisible())
    expectHidden(cepField())
    expectVisible(placeLine())
    // o foco sai do CEP, que saiu da tela, para o endereço (nunca o `body`)
    expect(document.activeElement).toBe(field('Número'))
    expect(field('Número').value).toBe('1000')
    expect(field('Rua / Avenida').value).toBe('Avenida Paulista')
  })

  test.each([
    ['uma letra', '01310-100a'],
    ['um hífen', '01310-100-'],
    ['um espaço no meio', '01310 -100'],
  ])(
    '"Trocar CEP" e %s a mais no CEP (a máscara recusa a tecla): o endereço não volta',
    async (_name, typed) => {
      route.mockResolvedValue(ok(PAULISTA))
      render(shop())
      typeCep('01310100')
      await revealed()
      fireEvent.click(changeCepButton())
      // A tecla recusada também dispara o `input`, com os mesmos 8 números no texto.
      fireEvent.input(cepField(), { target: { value: typed } })
      await settle()
      expectAddressHidden()
      expectVisible(cepField())
    },
  )

  test.each([
    ['só com os números', '01310100'],
    ['com o ponto e o hífen (o formato antigo dos Correios)', '01.310-100'],
    ['com espaço em volta', ' 01310-100 '],
  ])('"Trocar CEP" e o mesmo CEP colado %s: o endereço volta', async (_name, pasted) => {
    route.mockResolvedValue(ok(PAULISTA))
    render(shop())
    typeCep('01310100')
    await revealed()
    fireEvent.click(changeCepButton())
    fireEvent.input(cepField(), { target: { value: pasted } })
    await waitFor(() => expectAddressVisible())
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
    await changeItems(() => rerender(page(true, [{ ...VELA, quantity: 3 }])))
    // a nova resposta chegou à tela (a linha do lugar é dela)
    await waitFor(() =>
      expect(placeLine()!.textContent).toBe('Cerqueira César, São Paulo — SP · CEP 01310-100'),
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

  test('respostas fora de ordem: a do CEP anterior chega depois e não muda a tela do CEP novo', async () => {
    const paulista = pending()
    const rio = pending()
    route.mockReturnValueOnce(paulista.promise).mockReturnValueOnce(rio.promise)
    render(shop())
    typeCep('01310100')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    // o cliente corrige o CEP antes da resposta
    typeCep('20010000')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    await rio.resolve(ok(CENTRO_RIO))
    await revealed()
    await paulista.resolve(ok(PAULISTA))
    expect(placeLine()!.textContent).toBe('Centro, Rio de Janeiro — RJ · CEP 20010-000')
    expectAddress('Rua Primeiro de Março', 'Centro', 'Rio de Janeiro', 'RJ')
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
    expect(screen.queryByText('Digite o CEP e buscamos o endereço.')).toBeNull()
    expect(route).not.toHaveBeenCalled()
  })

  test('CEP do carrinho (localStorage["frete"]): cota ao abrir e mostra o endereço, sem mover o foco', async () => {
    local.setItem('frete', JSON.stringify({ cep: '01310100' }))
    route.mockResolvedValue(ok(PAULISTA))
    render(shop())
    await revealed()
    expect(route).toHaveBeenCalledExactlyOnceWith({
      cep: '01310100',
      itens: [{ produto: 7, variacao: 21, quantidade: 2 }],
    })
    expectAddressVisible()
    expectAddress('Avenida Paulista', 'Bela Vista', 'São Paulo', 'SP')
    expect(placeLine()!.textContent).toBe('Bela Vista, São Paulo — SP · CEP 01310-100')
    // o cliente não estava no CEP: a resposta não leva o foco a lugar nenhum
    expect(document.activeElement).toBe(document.body)
  })

  test('com a cotação do frete, nada é gravado no localStorage: da resposta ao envio (o "frete" é só leitura)', async () => {
    const writes = watchLocal()
    route.mockResolvedValue(ok(PAULISTA))
    render(shop())
    fillIdentification()
    typeCep('01310100')
    // a resposta da cotação chegou: o endereço veio dela
    await revealed()
    expectAddress('Avenida Paulista', 'Bela Vista', 'São Paulo', 'SP')
    change('Número', '1000')
    pick('PAC')
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/pagamento'))
    expect(writes()).toEqual(NO_WRITES)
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
      // 13C3B: consultando, ainda sem frete escolhido
      'Escolha uma forma de envio.',
    ])
    expect(router.push).not.toHaveBeenCalled()
  })

  test('CEP recusado pela rota: o envio não passa e o erro volta no campo e no resumo', async () => {
    route.mockResolvedValue({ status: 404, body: { erro: 'naoEncontrado' } })
    render(shop())
    fillIdentification()
    typeCep('01310100')
    await cepErrorShown('CEP não encontrado. Confira os números.')
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual(['CEP não encontrado. Confira os números.']))
    expect(cepField().getAttribute('aria-invalid')).toBe('true')
    // no campo e no resumo (a linha acima)
    expect(cepError()?.textContent).toBe('CEP não encontrado. Confira os números.')
    expect(router.push).not.toHaveBeenCalled()
  })

  test('CEP novo sem resposta: o endereço do CEP anterior sai na hora e nunca é gravado com o CEP novo', async () => {
    const rio = pending()
    route.mockResolvedValueOnce(ok(PAULISTA)).mockReturnValue(rio.promise)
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
      // 13C3B: consultando, ainda sem frete escolhido
      'Escolha uma forma de envio.',
    ])
    // o 2º envio não grava a Paulista com o CEP do Rio: o envio terminou (o resumo recebe o
    // foco de novo) sem gravar nem navegar
    field('Número').focus()
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    expect(router.push).not.toHaveBeenCalled()
    // o estado começou vazio: só um envio que passasse o encheria (o controle abaixo prova)
    expect(checkout.delivery).toBeNull()

    // a resposta do CEP novo chega sem endereço, com frete: o cliente escolhe, e o envio
    // ainda não passa com o endereço vazio
    await rio.resolve(ok(NO_PLACE))
    pick('PAC')
    field('Número').focus()
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    expect(router.push).not.toHaveBeenCalled()
    expect(checkout.delivery).toBeNull()
    // controle: com o endereço do CEP novo digitado, o mesmo envio grava, com ele
    change('Rua / Avenida', 'Rua do Ouvidor')
    change('Bairro', 'Centro')
    change('Cidade', 'Rio de Janeiro')
    change('UF', 'RJ')
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/pagamento'))
    expect(checkout.delivery).toMatchObject({
      postalCode: '20040002',
      street: 'Rua do Ouvidor',
      number: '1000',
      district: 'Centro',
      city: 'Rio de Janeiro',
      state: 'RJ',
    })
  })

  test('"Trocar CEP" sem CEP novo e enviar: os campos voltam e nada é enviado', async () => {
    route.mockResolvedValue(ok(PAULISTA))
    render(shop())
    fillIdentification()
    typeCep('01310100')
    await revealed()
    change('Número', '1000')
    pick('PAC')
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

  test('envio válido com o endereço escondido: os campos voltam com "Confira o endereço antes de continuar.", na tela e dito ao leitor; outro "Trocar CEP" o tira', async () => {
    route.mockResolvedValue(ok(PAULISTA))
    render(shop())
    fillIdentification()
    typeCep('01310100')
    await revealed()
    change('Número', '1000')
    pick('PAC')
    const notice = 'Confira o endereço antes de continuar.'
    // antes do envio, com o endereço à vista: nada
    expect(screen.queryByText(notice)).toBeNull()
    fireEvent.click(changeCepButton())
    submitButton().focus()
    await submit()
    await waitFor(() => expectAddressVisible())
    // o aviso no cartão do endereço (à vista) e o mesmo texto na região viva
    const shown = () => screen.queryAllByText(notice)
    await waitFor(() => expect(shown()).toHaveLength(2))
    expectVisible(shown().find((element) => !element.closest('[role="status"]'))!)
    expect(shown().filter((element) => element.closest('[role="status"]'))).toHaveLength(1)
    expect(router.push).not.toHaveBeenCalled()
    // o cliente esconde o endereço de novo: o aviso sai (o próximo envio o traz outra vez)
    fireEvent.click(changeCepButton())
    expect(shown()).toEqual([])
  })

  test('envio com erro e o endereço escondido: quem fala é o resumo de erros, sem o aviso de conferir', async () => {
    route.mockResolvedValue(ok(PAULISTA))
    render(shop())
    typeCep('01310100')
    await revealed()
    pick('PAC')
    fireEvent.click(changeCepButton())
    await submit()
    await waitFor(() => expect(summary()).not.toBeNull())
    expect(screen.queryByText('Confira o endereço antes de continuar.')).toBeNull()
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
    await cepErrorShown(NOT_FOUND_TEXT)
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
    await cepErrorShown(NOT_FOUND_TEXT)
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

/* --- 13C3B: a Forma de envio (cartão "Forma de envio" de checkout-entrega.html) --- */

const SEDEX = {
  servico: 'sedex',
  transportadora: 'Correios',
  nome: 'SEDEX',
  precoCentavos: 3450,
  prazoMin: 2,
  prazoMax: 3,
  chegaAte: '2026-11-20',
} as const
/** PAC e SEDEX, sem endereço (não mexe no que o teste digita). */
const BOTH: QuoteBody = { local: null, diasPostagem: 1, opcoes: [PAC, SEDEX] }
const NONE: QuoteBody = { local: null, diasPostagem: 1, opcoes: [] }
const WAIT_TEXT = 'Preencha o CEP acima para ver as opções e os prazos.'
const UNAVAILABLE_TEXT = 'Não foi possível calcular o frete agora. Tente de novo em instantes.'
const NO_DELIVERY_TEXT = 'Não entregamos neste CEP pelos Correios.'
const CHOOSE_TEXT = 'Escolha uma forma de envio.'

const shippingCard = () => screen.getByRole('region', { name: 'Forma de envio' })
const checkedRadios = () =>
  within(shippingCard())
    .queryAllByRole('radio')
    .filter((input) => (input as HTMLInputElement).checked)
const optionsSkeleton = () =>
  shippingCard().querySelector<HTMLElement>('[data-slot="shipping-skeleton"]')
/** O que a região viva das opções diz (só o leitor de tela a ouve). */
const announcement = () =>
  shippingCard().querySelector('[data-slot="shipping-announcer"]')!.textContent
/** O texto à vista no cartão: tudo menos o que é só do leitor de tela (`sr-only`). */
const visibleText = (card: HTMLElement) => {
  const copy = card.cloneNode(true) as HTMLElement
  for (const hidden of copy.querySelectorAll('.sr-only')) hidden.remove()
  return copy.textContent
}
/** O texto ligado ao "Continuar" pelo `aria-describedby` (o motivo da trava). */
const submitReason = () => {
  const ids = submitButton().getAttribute('aria-describedby')
  return ids ? ids.split(' ').map((id) => document.getElementById(id)?.textContent) : []
}

describe('DeliveryForm: forma de envio (13C3B)', () => {
  test('o cartão: título, número e a linha do protótipo; sem CEP, o texto de espera', () => {
    render(shop())
    const card = shippingCard()
    within(card).getByText('Todas as opções incluem código de rastreio.')
    expectVisible(within(card).getByText(WAIT_TEXT))
    expect(within(card).queryAllByRole('radio')).toEqual([])
    expect(card.querySelector('[aria-hidden]')?.textContent).toBe('03')
  })

  test('consultando: o esqueleto das opções no lugar do texto de espera; a resposta traz os rádios', async () => {
    const reply = pending()
    route.mockReturnValue(reply.promise)
    render(shop())
    typeCep('01310100')
    await waitFor(() => expect(route).toHaveBeenCalled())
    expect(within(shippingCard()).queryByText(WAIT_TEXT)).toBeNull()
    expectVisible(optionsSkeleton())
    await reply.resolve(ok(BOTH))
    await waitFor(() => expect(optionsSkeleton()).toBeNull())
    expect(within(shippingCard()).getAllByRole('radio')).toHaveLength(2)
    // nenhum serviço do estado nem do carrinho: nenhum marcado
    expect(checkedRadios()).toEqual([])
  })

  test('sem linha vendável (por defesa): o texto de espera, também com o CEP válido', async () => {
    render(page())
    typeCep('01310100')
    await settle()
    expectVisible(within(shippingCard()).getByText(WAIT_TEXT))
  })

  test('serviço do estado marcado ao abrir (vence o do carrinho)', async () => {
    local.setItem('frete', JSON.stringify({ cep: DELIVERY.postalCode, servico: 'pac' }))
    route.mockResolvedValue(ok(BOTH))
    const { rerender } = render(shop(false))
    act(() =>
      checkout.save({
        delivery: DELIVERY,
        shipping: {
          service: 'sedex',
          seenCents: 3450,
          minDays: 2,
          maxDays: 3,
          chegaAte: '2026-11-20',
        },
      }),
    )
    rerender(shop())
    await waitFor(() => expect(radio('SEDEX').checked).toBe(true))
    expect(radio('PAC').checked).toBe(false)
  })

  test('o serviço do estado marca uma vez só: o estado mudando depois não desfaz a escolha do cliente', async () => {
    route.mockResolvedValue(ok(BOTH))
    const shipping = {
      service: 'sedex',
      seenCents: 3450,
      minDays: 2,
      maxDays: 3,
      chegaAte: '2026-11-20',
    } as const
    const { rerender } = render(shop(false))
    act(() => checkout.save({ delivery: DELIVERY, shipping }))
    rerender(shop())
    await waitFor(() => expect(radio('SEDEX').checked).toBe(true))
    pick('PAC')
    expect(radio('PAC').checked).toBe(true)
    act(() => checkout.save({ shipping: { ...shipping } }))
    rerender(shop())
    expect(radio('PAC').checked).toBe(true)
    expect(radio('SEDEX').checked).toBe(false)
  })

  test('F5: o serviço guardado no sessionStorage só chega depois de hidratar, e é o marcado (vence o do carrinho)', async () => {
    local.setItem('frete', JSON.stringify({ cep: DELIVERY.postalCode, servico: 'pac' }))
    sessionStorage.setItem(
      'checkout',
      JSON.stringify({
        version: 2,
        email: EMAIL,
        contact: CONTACT,
        delivery: DELIVERY,
        shipping: {
          service: 'sedex',
          seenCents: 3450,
          minDays: 2,
          maxDays: 3,
          chegaAte: '2026-11-20',
        },
      }),
    )
    route.mockResolvedValue(ok(BOTH))
    // como no navegador: o HTML do servidor (sem o estado) e a hidratação por cima dele
    const container = document.createElement('div')
    container.innerHTML = renderToString(shop())
    document.body.append(container)
    render(shop(), { container, hydrate: true })
    await waitFor(() => expect(radio('SEDEX').checked).toBe(true))
    expect(radio('PAC').checked).toBe(false)
  })

  test('sem estado: o serviço do carrinho (localStorage["frete"]) marcado ao abrir', async () => {
    local.setItem('frete', JSON.stringify({ cep: DELIVERY.postalCode, servico: 'sedex' }))
    route.mockResolvedValue(ok(BOTH))
    render(shop())
    await waitFor(() => expect(radio('SEDEX').checked).toBe(true))
    expect(radio('PAC').checked).toBe(false)
  })

  test('serviço guardado fora da cotação: nenhum marcado', async () => {
    local.setItem('frete', JSON.stringify({ cep: DELIVERY.postalCode, servico: 'sedex' }))
    route.mockResolvedValue(ok(NO_PLACE))
    render(shop())
    await waitFor(() => expect(within(shippingCard()).getAllByRole('radio')).toHaveLength(1))
    expect(checkedRadios()).toEqual([])
  })

  test('troca de CEP: a escolha que continua na cotação fica, a que some cai', async () => {
    route
      .mockResolvedValueOnce(ok(BOTH))
      .mockResolvedValueOnce(ok(BOTH))
      .mockResolvedValueOnce(ok(NO_PLACE))
      .mockResolvedValueOnce(ok(BOTH))
    render(shop())
    typeCep('01310100')
    await waitFor(() => radio('SEDEX'))
    pick('SEDEX')
    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(radio('SEDEX').checked).toBe(true))
    fireEvent.click(changeCepButton())
    typeCep('09010000')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(3))
    await waitFor(() => radio('PAC'))
    expect(checkedRadios()).toEqual([])
    // a escolha caiu de vez: o SEDEX de volta numa cotação seguinte não volta marcado
    fireEvent.click(changeCepButton())
    typeCep('20040002')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(4))
    await waitFor(() => radio('SEDEX'))
    expect(checkedRadios()).toEqual([])
  })

  test('Melhor Envio fora: o aviso e "Tentar de novo"; o "Continuar" travado com o motivo', async () => {
    route.mockResolvedValue(UNAVAILABLE_REPLY)
    render(shop())
    fillIdentification()
    typeCep('01310100')
    const retry = await within(shippingCard()).findByRole('button', { name: 'Tentar de novo' })
    expect(submitButton().getAttribute('aria-disabled')).toBe('true')
    expect((submitButton() as HTMLButtonElement).disabled).toBe(false)
    expect(submitReason()).toEqual([UNAVAILABLE_TEXT])
    const reason = document.getElementById(submitButton().getAttribute('aria-describedby')!)
    expectVisible(reason)
    expect(shippingCard().contains(reason)).toBe(true)
    expect(retry.closest('[role="alert"]')).toBeNull()
    // travado: o envio não acontece; ele só leva o foco ao aviso
    field('Nome completo').focus()
    await submit()
    expect(document.activeElement).toBe(notice(UNAVAILABLE_TEXT))
    expect(summary()).toBeNull()
    expect(router.push).not.toHaveBeenCalled()
    // só "Tentar de novo" cota de novo: a 2ª cotação é a dele, e o envio não pôs outra na fila
    route.mockResolvedValue(ok(BOTH))
    fireEvent.click(retry)
    await waitFor(() => radio('PAC'))
    expect(route).toHaveBeenCalledTimes(2)
    expect(router.push).not.toHaveBeenCalled()
  })

  test('"Tentar de novo" cota de novo sem esconder o endereço, e destrava o "Continuar"', async () => {
    const again = pending()
    route.mockResolvedValueOnce(UNAVAILABLE_REPLY).mockReturnValueOnce(again.promise)
    render(shop())
    typeCep('01310100')
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    expect(route.mock.calls[1]![0].cep).toBe('01310100')
    expectAddressVisible()
    expect(skeleton()).toBeNull()
    expectVisible(optionsSkeleton())
    expect(submitButton().getAttribute('aria-disabled')).toBeNull()
    // o botão fica até a resposta (o foco está nele); com as opções, sai
    expectVisible(screen.getByRole('button', { name: 'Tentar de novo' }))
    await again.resolve(ok(BOTH))
    await waitFor(() => radio('PAC'))
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
    expectAddressVisible()
    expect(submitButton().getAttribute('aria-disabled')).toBeNull()
  })

  /** A rota fora, o foco no "Tentar de novo" e o clique: a nova consulta responde quando o teste mandar. */
  async function retryWithFocus() {
    const again = pending()
    route.mockResolvedValueOnce(UNAVAILABLE_REPLY).mockReturnValueOnce(again.promise)
    render(shop())
    typeCep('01310100')
    const button = await within(shippingCard()).findByRole('button', { name: 'Tentar de novo' })
    button.focus()
    fireEvent.click(button)
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    return { again, button }
  }
  /** O aviso à vista no cartão (a região viva, só do leitor de tela, pode dizer o mesmo texto). */
  const notice = (text: string) =>
    within(shippingCard()).getByText(text, { ignore: '.sr-only' }).closest<HTMLElement>('[id]')

  test('"Tentar de novo" pelo teclado: durante a consulta o aviso e o botão ficam, com o foco no botão; quem diz a espera é só o esqueleto', async () => {
    const { button } = await retryWithFocus()
    expect(document.activeElement).toBe(button)
    // o mesmo botão, com o nome dele e sem indicador próprio (nunca dois no mesmo bloco)
    expect(within(shippingCard()).getByRole('button', { name: 'Tentar de novo' })).toBe(button)
    expect(button.getAttribute('aria-busy')).toBeNull()
    expectVisible(optionsSkeleton())
    expectVisible(notice(UNAVAILABLE_TEXT))
    // enquanto consulta, outro Enter não cota de novo
    fireEvent.click(button)
    await settle()
    expect(route).toHaveBeenCalledTimes(2)
  })

  test.each([
    ['com opções: o 1º rádio', ok(BOTH), () => radio('PAC')],
    [
      'a rota fora de novo: o botão',
      UNAVAILABLE_REPLY,
      () => within(shippingCard()).getByRole('button', { name: 'Tentar de novo' }),
    ],
    ['não entregamos (o botão sai): o aviso', ok(NONE), () => notice(NO_DELIVERY_TEXT)],
    [
      'CEP recusado (o aviso sai): o campo do CEP',
      { status: 404, body: { erro: 'naoEncontrado' } },
      () => cepField(),
    ],
  ])('a resposta do "Tentar de novo" nunca deixa o foco no body: %s', async (_, reply, target) => {
    const { again } = await retryWithFocus()
    await again.resolve(reply)
    await waitFor(() => expect(optionsSkeleton()).toBeNull())
    expect(document.activeElement).toBe(target())
    expectVisible(document.activeElement)
  })

  test('a resposta do "Tentar de novo" com um serviço já marcado: o foco vai ao rádio marcado', async () => {
    local.setItem('frete', JSON.stringify({ cep: DELIVERY.postalCode, servico: 'sedex' }))
    const again = pending()
    route.mockResolvedValueOnce(UNAVAILABLE_REPLY).mockReturnValueOnce(again.promise)
    render(shop())
    const button = await within(shippingCard()).findByRole('button', { name: 'Tentar de novo' })
    button.focus()
    fireEvent.click(button)
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    await again.resolve(ok(BOTH))
    await waitFor(() => expect(radio('SEDEX').checked).toBe(true))
    expect(document.activeElement).toBe(radio('SEDEX'))
  })

  test('a resposta do "Tentar de novo" com o cliente já em outro campo: o foco fica nele (WCAG 3.2.2)', async () => {
    const { again } = await retryWithFocus()
    const name = field('Nome completo')
    name.focus()
    await again.resolve(ok(BOTH))
    await waitFor(() => radio('PAC'))
    expect(document.activeElement).toBe(name)
  })

  test.each([
    ['a rota fora', UNAVAILABLE_REPLY, UNAVAILABLE_TEXT],
    ['não entregamos', ok(NONE), NO_DELIVERY_TEXT],
  ])(
    'envio sem cotação (%s): o foco vai ao aviso do cartão; nada é gravado nem navega',
    async (_, reply, text) => {
      route.mockResolvedValue(reply)
      const { container } = render(shop())
      fillValid()
      await waitFor(() => expect(submitButton().getAttribute('aria-disabled')).toBe('true'))
      const name = field('Nome completo')
      // o envio do formulário (o que o teste alcança do Enter num campo)
      name.focus()
      await act(async () => void fireEvent.submit(container.querySelector('form')!))
      expect(document.activeElement).toBe(notice(text))
      // no navegador, o Enter num campo é um clique no "Continuar", que travado cancela o
      // envio (o `submit` nem dispara; o jsdom não faz esse caminho): o clique responde igual
      name.focus()
      await submit()
      expect(document.activeElement).toBe(notice(text))
      expect(summary()).toBeNull()
      expect(router.push).not.toHaveBeenCalled()
      expect([checkout.email, checkout.contact, checkout.delivery, checkout.shipping]).toEqual([
        null,
        null,
        null,
        null,
      ])
      // controle: com cotação e escolha, o mesmo formulário envia, uma vez só (os envios
      // travados não deixaram nada na fila)
      route.mockResolvedValue(ok(BOTH))
      typeCep('20010000')
      fillValid()
      await waitFor(() => radio('PAC'))
      pick('PAC')
      await submit()
      await waitFor(() =>
        expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/pagamento'),
      )
      expect(checkout.shipping?.service).toBe('pac')
    },
  )

  test('não entregamos no CEP: o aviso e o "Continuar" travado com ele, sem "Tentar de novo"', async () => {
    route.mockResolvedValue(ok(NONE))
    render(shop())
    typeCep('01310100')
    await waitFor(() => expect(submitButton().getAttribute('aria-disabled')).toBe('true'))
    expect(submitReason()).toEqual([NO_DELIVERY_TEXT])
    expectVisible(document.getElementById(submitButton().getAttribute('aria-describedby')!))
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
    expect(within(shippingCard()).queryAllByRole('radio')).toEqual([])
  })

  test.each([
    ['cep', 400, 'Informe um CEP válido (8 números).'],
    ['naoEncontrado', 404, 'CEP não encontrado. Confira os números.'],
  ])(
    'CEP recusado (%s): nada à vista no cartão (o erro está no CEP), a região viva das opções anuncia a recusa e o "Continuar" fica livre',
    async (erro, status, message) => {
      const reply = pending()
      route.mockReturnValue(reply.promise)
      render(shop())
      typeCep('01310100')
      await waitFor(() =>
        expect(within(shippingCard()).getByRole('status').textContent).toBe('Carregando…'),
      )
      await reply.resolve({ status, body: { erro } })
      await cepErrorShown(message)
      // quem só ouve a tela ouviu "Carregando…": a recusa também é dita (WCAG 4.1.3)
      expect(announcement()).toBe(message)
      // à vista, só o título e a linha do cartão: nem o erro, nem o texto de espera, nem aviso
      expect(visibleText(shippingCard())).toBe(
        '03Forma de envioTodas as opções incluem código de rastreio.',
      )
      expect(submitButton().getAttribute('aria-disabled')).toBeNull()
    },
  )

  test('tempo esgotado (15 s, a rota nunca responde): o aviso, "Tentar de novo" e o endereço à vista', async () => {
    route.mockReturnValue(new Promise<Reply>(() => {}))
    vi.useFakeTimers()
    try {
      render(shop())
      typeCep('01310100')
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(route).toHaveBeenCalledOnce()
      await act(() => vi.advanceTimersByTimeAsync(14_999))
      expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
      await act(() => vi.advanceTimersByTimeAsync(1))
      await act(async () => {})
      within(shippingCard()).getByRole('button', { name: 'Tentar de novo' })
      expect(submitReason()).toEqual([UNAVAILABLE_TEXT])
      expectAddressVisible()
    } finally {
      vi.useRealTimers()
    }
  })

  test('envio sem escolha: o erro no cartão (ligado ao grupo) e no resumo; o link foca o 1º rádio', async () => {
    route.mockResolvedValue(ok(BOTH))
    render(shop())
    fillValid()
    await waitFor(() => radio('PAC'))
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual([CHOOSE_TEXT]))
    expect(router.push).not.toHaveBeenCalled()
    const card = shippingCard()
    const error = within(card).getByText(CHOOSE_TEXT).closest('[id]')!
    expectVisible(error)
    const group = within(card).getByRole('radiogroup')
    expect((group.getAttribute('aria-describedby') ?? '').split(' ')).toContain(error.id)
    // quem anuncia é o resumo (com o foco)
    expect(card.querySelector('[role="alert"]')).toBeNull()
    fireEvent.click(within(summary()!).getByRole('link', { name: CHOOSE_TEXT }))
    expect(document.activeElement).toBe(radio('PAC'))
  })

  test('escolher uma opção tira o erro do cartão e do resumo', async () => {
    route.mockResolvedValue(ok(BOTH))
    render(shop())
    fillValid()
    await waitFor(() => radio('PAC'))
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual([CHOOSE_TEXT]))
    pick('SEDEX')
    expect(within(shippingCard()).queryByText(CHOOSE_TEXT)).toBeNull()
    expect(summary()).toBeNull()
    expect(
      within(shippingCard()).getByRole('radiogroup').getAttribute('aria-describedby'),
    ).toBeNull()
  })

  test('envio sem escolha e com outros erros: o erro da escolha vem depois dos campos do endereço', async () => {
    route.mockResolvedValue(ok(BOTH))
    render(shop())
    fillValid({ state: false })
    await waitFor(() => radio('PAC'))
    change('Nome completo', '')
    await submit()
    await waitFor(() =>
      expect(summaryTexts()).toEqual([
        'Digite seu nome e sobrenome.',
        'Selecione a UF.',
        CHOOSE_TEXT,
      ]),
    )
  })

  test('envio com a consulta em andamento: o mesmo erro; a cotação chega com o serviço marcado e ele some', async () => {
    const reply = pending()
    route.mockReturnValue(reply.promise)
    const { rerender } = render(shop(false))
    act(() =>
      checkout.save({
        email: EMAIL,
        contact: CONTACT,
        cpf: CPF,
        delivery: DELIVERY,
        shipping: {
          service: 'pac',
          seenCents: 1890,
          minDays: 6,
          maxDays: 9,
          chegaAte: '2026-11-26',
        },
      }),
    )
    rerender(shop())
    await waitFor(() => expect(route).toHaveBeenCalled())
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual([CHOOSE_TEXT]))
    expectVisible(within(shippingCard()).getByText(CHOOSE_TEXT))
    expect(router.push).not.toHaveBeenCalled()
    await reply.resolve(ok(BOTH))
    await waitFor(() => expect(radio('PAC').checked).toBe(true))
    expect(summary()).toBeNull()
    expect(within(shippingCard()).queryByText(CHOOSE_TEXT)).toBeNull()
    expect(router.push).not.toHaveBeenCalled()
  })

  test('envio válido: grava o serviço e o preço da opção marcada na tela (o da recotação) e vai ao Pagamento', async () => {
    const pricier: QuoteBody = { ...BOTH, opcoes: [PAC, { ...SEDEX, precoCentavos: 3990 }] }
    route.mockResolvedValueOnce(ok(BOTH)).mockResolvedValueOnce(ok(pricier))
    const { rerender } = render(shop())
    fillValid()
    await waitFor(() => radio('SEDEX'))
    pick('SEDEX')
    // os itens mudam: a recotação traz outro preço para o SEDEX, que continua marcado
    await changeItems(() => rerender(page(true, [{ ...VELA, quantity: 3 }])))
    await waitFor(() => expect(radio('SEDEX').getAttribute('aria-label')).toContain('39,90'))
    expect(radio('SEDEX').checked).toBe(true)
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/pagamento'))
    expect(checkout.shipping).toEqual({
      service: 'sedex',
      seenCents: 3990,
      minDays: 2,
      maxDays: 3,
      chegaAte: '2026-11-20',
    })
  })

  test('onShippingChange: nome e valor ao escolher e na recotação com outro preço; null quando a escolha cai', async () => {
    const onShippingChange = vi.fn()
    const tree = (lines: CartLineData[]) => (
      <CheckoutStateProvider>
        <Probe />
        <DeliveryForm lines={lines} onShippingChange={onShippingChange} />
      </CheckoutStateProvider>
    )
    const pricier: QuoteBody = { ...BOTH, opcoes: [PAC, { ...SEDEX, precoCentavos: 3990 }] }
    route
      .mockResolvedValueOnce(ok(BOTH))
      .mockResolvedValueOnce(ok(pricier))
      .mockResolvedValueOnce(ok(NO_PLACE))
    const { rerender } = render(tree(LINES))
    typeCep('01310100')
    await waitFor(() => radio('SEDEX'))
    // as opções chegam sem escolha: nada muda
    expect(onShippingChange).not.toHaveBeenCalled()
    pick('SEDEX')
    await waitFor(() =>
      expect(onShippingChange).toHaveBeenLastCalledWith({ name: 'Correios SEDEX', cents: 3450 }),
    )
    await changeItems(() => rerender(tree([{ ...VELA, quantity: 3 }])))
    await waitFor(() =>
      expect(onShippingChange).toHaveBeenLastCalledWith({ name: 'Correios SEDEX', cents: 3990 }),
    )
    fireEvent.click(changeCepButton())
    typeCep('09010000')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(3))
    await waitFor(() => radio('PAC'))
    expect(onShippingChange).toHaveBeenLastCalledWith(null)
    expect(onShippingChange).toHaveBeenCalledTimes(3)
  })

  // P-1118: o frete que recusa os itens (400 `itens`) pede a releitura do carrinho a quem monta o
  // formulário (a guarda), e não mostra "Tentar de novo" com os mesmos itens enquanto relê.
  test('onStaleItems: a cotação recusada pelos itens pede a releitura do carrinho', async () => {
    const onStaleItems = vi.fn(async () => undefined)
    route.mockResolvedValue({ status: 400, body: { erro: 'itens' } })
    render(
      <CheckoutStateProvider>
        <DeliveryForm lines={LINES} onStaleItems={onStaleItems} />
      </CheckoutStateProvider>,
    )
    typeCep('01310100')
    await waitFor(() => expect(onStaleItems).toHaveBeenCalledOnce())
    expect(route).toHaveBeenCalledOnce()
  })

  // Rodada 11B: o resumo não anuncia o Total enquanto a cotação de um CEP novo roda.
  test('onQuotingChange: true enquanto a cotação de um CEP novo (ou o "Tentar de novo") roda, false com a resposta', async () => {
    const onQuotingChange = vi.fn()
    const first = pending()
    const again = pending()
    route.mockReturnValueOnce(first.promise).mockReturnValueOnce(again.promise)
    render(
      <CheckoutStateProvider>
        <DeliveryForm lines={LINES} onQuotingChange={onQuotingChange} />
      </CheckoutStateProvider>,
    )
    const calls = () => onQuotingChange.mock.calls.map(([quoting]) => quoting)
    // sem CEP: nada roda
    expect(calls()).toEqual([false])

    typeCep('01310100')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    expect(calls()).toEqual([false, true])
    await first.resolve(UNAVAILABLE_REPLY)
    await waitFor(() => expect(calls()).toEqual([false, true, false]))

    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    expect(calls()).toEqual([false, true, false, true])
    await again.resolve(ok(BOTH))
    await waitFor(() => expect(calls()).toEqual([false, true, false, true, false]))
  })

  test('axe sem violações: opções com o erro da escolha e sem cotação', async () => {
    route.mockResolvedValueOnce(ok(BOTH)).mockResolvedValueOnce(UNAVAILABLE_REPLY)
    const { container } = render(shop())
    fillValid()
    await waitFor(() => radio('PAC'))
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual([CHOOSE_TEXT]))
    expect(await axeViolations(container)).toEqual([])
    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await screen.findByRole('button', { name: 'Tentar de novo' })
    expect(await axeViolations(container)).toEqual([])
  })
})

/**
 * Lote da etapa 11, grupo G8a: o resumo de erros e o foco. O foco nunca cai no `body`, o
 * link do resumo sempre tem aonde ir e o erro da escolha do frete só fala do envio que o
 * cliente fez.
 */
describe('DeliveryForm: resumo de erros e foco (G8a)', () => {
  const NOT_FOUND: Reply = { status: 404, body: { erro: 'naoEncontrado' } }
  const NAME_TEXT = 'Digite seu nome e sobrenome.'
  const chooseError = () => within(shippingCard()).queryByText(CHOOSE_TEXT)

  /** "Alterar": tudo salvo (com o PAC, ou sem frete) e o formulário aberto com a cotação ainda em curso. */
  async function openSavedWhileQuoting({ service = true } = {}) {
    const reply = pending()
    route.mockReturnValue(reply.promise)
    const { rerender } = render(shop(false))
    act(() =>
      checkout.save({
        email: EMAIL,
        contact: CONTACT,
        cpf: CPF,
        delivery: DELIVERY,
        ...(service
          ? {
              shipping: {
                service: 'pac',
                seenCents: 1890,
                minDays: 6,
                maxDays: 9,
                chegaAte: '2026-11-26',
              },
            }
          : {}),
      }),
    )
    rerender(shop())
    await waitFor(() => expect(route).toHaveBeenCalled())
    return reply
  }
  /** Envia durante a consulta e segue o link do resumo: o foco fica no erro da escolha, no cartão. */
  async function focusChooseError() {
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual([CHOOSE_TEXT]))
    fireEvent.click(within(summary()!).getByRole('link', { name: CHOOSE_TEXT }))
    const error = chooseError()!.closest<HTMLElement>('[id]')!
    expect(document.activeElement).toBe(error)
    return error
  }

  test('o endereço à vista sem linha vendável fica à vista quando a cotação passa a ser possível: o foco não sai do campo', () => {
    const { rerender } = render(page(true, []))
    const street = field('Rua / Avenida')
    street.focus()
    change('Rua / Avenida', 'Rua das Flores')
    rerender(page(true, LINES))
    expectAddressVisible()
    expectVisible(cepField())
    expect(document.activeElement).toBe(street)
    expect(street.value).toBe('Rua das Flores')
  })

  test('sem linha vendável e depois com: a resposta do CEP troca o CEP grande pela linha do lugar, como sempre', async () => {
    route.mockResolvedValue(ok(NO_PLACE))
    const { rerender } = render(page(true, []))
    typeCep(DELIVERY.postalCode)
    rerender(page(true, LINES))
    await waitFor(() => radio('PAC'))
    expectHidden(cepField())
    expectVisible(placeLine())
    expectAddressVisible()
  })

  test('a recotação do mesmo CEP é recusada com o foco em "Trocar CEP": o foco vai ao CEP, que volta com o erro', async () => {
    route.mockResolvedValueOnce(ok(PAULISTA)).mockResolvedValue(NOT_FOUND)
    const { rerender } = render(shop())
    typeCep(DELIVERY.postalCode)
    await revealed()
    changeCepButton().focus()
    expect(document.activeElement).toBe(changeCepButton())
    // os itens mudam: o mesmo CEP é cotado de novo (400 ms depois)
    await changeItems(() => rerender(page(true, [{ ...VELA, quantity: 3 }])))
    await waitFor(() => expectVisible(cepField()))
    expectHidden(changeCepButton())
    expect(document.activeElement).toBe(cepField())
  })

  test('envio durante a consulta: o link do resumo leva ao erro da escolha no cartão (ainda não há opções)', async () => {
    await openSavedWhileQuoting()
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual([CHOOSE_TEXT]))
    const link = within(summary()!).getByRole('link', { name: CHOOSE_TEXT })
    // cancelado: o foco foi movido pela loja
    expect(fireEvent.click(link)).toBe(false)
    const error = chooseError()!.closest('[id]')
    expect(document.activeElement).toBe(error)
    expect(link.getAttribute('href')).toBe(`#${error!.id}`)
  })

  test('envio durante a consulta: quando a cotação chega com o serviço marcado, o foco sai do resumo que some e vai ao rádio marcado', async () => {
    const reply = await openSavedWhileQuoting()
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    await reply.resolve(ok(BOTH))
    await waitFor(() => expect(radio('PAC').checked).toBe(true))
    expect(summary()).toBeNull()
    expect(document.activeElement).toBe(radio('PAC'))
  })

  test('o resumo some com o foco em outro lugar: o foco fica onde está (WCAG 3.2.2)', async () => {
    const reply = await openSavedWhileQuoting()
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    const name = field('Nome completo')
    name.focus()
    await reply.resolve(ok(BOTH))
    await waitFor(() => expect(radio('PAC').checked).toBe(true))
    expect(summary()).toBeNull()
    expect(document.activeElement).toBe(name)
  })

  test('o erro da escolha some com o foco nele (a cotação chega com o serviço marcado): o foco vai ao rádio marcado', async () => {
    const reply = await openSavedWhileQuoting()
    await focusChooseError()
    await reply.resolve(ok(BOTH))
    await waitFor(() => expect(radio('PAC').checked).toBe(true))
    expect(chooseError()).toBeNull()
    expect(document.activeElement).toBe(radio('PAC'))
  })

  test('o erro da escolha fica (a cotação chega sem serviço marcado) com o foco nele: segue focável', async () => {
    const reply = await openSavedWhileQuoting({ service: false })
    const error = await focusChooseError()
    await reply.resolve(ok(BOTH))
    await waitFor(() => radio('PAC'))
    expect(chooseError()!.closest('[id]')).toBe(error)
    expect(error.getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(error)
    // com rádios na tela, o link do resumo volta a levar ao 1º
    fireEvent.click(within(summary()!).getByRole('link', { name: CHOOSE_TEXT }))
    expect(document.activeElement).toBe(radio('PAC'))
  })

  test('envio durante a consulta e a rota recusa o CEP: o foco sai do resumo que some e vai ao CEP, que volta com o erro', async () => {
    const reply = await openSavedWhileQuoting()
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    await reply.resolve(NOT_FOUND)
    await cepErrorShown('CEP não encontrado. Confira os números.')
    expectVisible(cepField())
    expect(document.activeElement).toBe(cepField())
  })

  test('envio com o CEP recusado pela rota e depois o CEP certo: o erro da escolha espera o próximo envio', async () => {
    route.mockResolvedValueOnce(NOT_FOUND)
    render(shop())
    fillIdentification()
    typeCep('01310100')
    await cepErrorShown('CEP não encontrado. Confira os números.')
    await submit()
    await waitFor(() => expect(summaryTexts()).toContain('CEP não encontrado. Confira os números.'))
    const reply = pending()
    route.mockReturnValue(reply.promise)
    typeCep('20010000')
    await waitFor(() => expect(optionsSkeleton()).not.toBeNull())
    expect(chooseError()).toBeNull()
    expect(summaryTexts()).not.toContain(CHOOSE_TEXT)
  })

  test('um link do resumo some com o foco nele e o resumo fica: o foco vai ao resumo, e depois não é puxado de outro campo', async () => {
    const reply = await openSavedWhileQuoting()
    change('Nome completo', '')
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual([NAME_TEXT, CHOOSE_TEXT]))
    within(summary()!).getByRole('link', { name: CHOOSE_TEXT }).focus()
    await reply.resolve(ok(BOTH))
    await waitFor(() => expect(summaryTexts()).toEqual([NAME_TEXT]))
    expect(document.activeElement).toBe(summary())
    // o cliente corrige o nome e segue para o celular: o resumo some, o foco é dele
    const name = field('Nome completo')
    name.focus()
    change('Nome completo', CONTACT.name)
    const phone = field('Celular / WhatsApp')
    // o foco que sai do nome confere o campo (o blur)
    phone.focus()
    await waitFor(() => expect(summary()).toBeNull())
    expect(document.activeElement).toBe(phone)
  })

  test('as opções chegam com o foco no link do erro da escolha: o link é o mesmo (só o destino muda) e o foco fica nele', async () => {
    const reply = await openSavedWhileQuoting({ service: false })
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual([CHOOSE_TEXT]))
    const link = within(summary()!).getByRole('link', { name: CHOOSE_TEXT })
    link.focus()
    await reply.resolve(ok(BOTH))
    await waitFor(() => radio('PAC'))
    expect(link.isConnected).toBe(true)
    expect(document.activeElement).toBe(link)
    expect(link.getAttribute('href')).toBe(`#${radio('PAC').id}`)
  })

  test('trocar o CEP depois de um envio com outro erro: o erro da escolha não aparece durante a consulta (havia escolha no envio)', async () => {
    route.mockResolvedValueOnce(ok(BOTH))
    render(shop())
    fillValid()
    await waitFor(() => radio('PAC'))
    pick('PAC')
    change('Nome completo', '')
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual([NAME_TEXT]))
    const reply = pending()
    route.mockReturnValue(reply.promise)
    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await waitFor(() => expect(optionsSkeleton()).not.toBeNull())
    expect(chooseError()).toBeNull()
    expect(summaryTexts()).toEqual([NAME_TEXT])
    await reply.resolve(ok(BOTH))
    await waitFor(() => expect(radio('PAC').checked).toBe(true))
    expect(chooseError()).toBeNull()
  })

  test('envio sem CEP e depois o CEP: "Informe o CEP." sai do campo e do resumo, e o erro da escolha espera o próximo envio', async () => {
    const reply = pending()
    route.mockReturnValue(reply.promise)
    render(shop())
    fillIdentification()
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual(['Informe o CEP.']))
    typeCep(DELIVERY.postalCode)
    await waitFor(() => expect(optionsSkeleton()).not.toBeNull())
    expect(chooseError()).toBeNull()
    expect(summary()).toBeNull()
    expect(cepError()).toBeNull()
    await reply.resolve(ok(BOTH))
    await waitFor(() => radio('PAC'))
    expect(chooseError()).toBeNull()
    // o endereço apareceu: os erros dele, do envio anterior, entram; o do CEP e o da escolha, não
    expect(summaryTexts()).not.toContain('Informe o CEP.')
    expect(summaryTexts()).not.toContain(CHOOSE_TEXT)
    // o próximo envio, sem escolha, diz
    change('Rua / Avenida', DELIVERY.street)
    change('Número', DELIVERY.number)
    change('Bairro', DELIVERY.district)
    change('Cidade', DELIVERY.city)
    change('UF', DELIVERY.state)
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual([CHOOSE_TEXT]))
  })
})

/**
 * 13D1: `onRestored` diz à tela que os dados salvos já voltaram (o CEP e o
 * serviço do estado ou do carrinho). Até lá o Total muda sem ação do cliente, e
 * o resumo fica calado (WCAG 4.1.3).
 */
describe('DeliveryForm: onRestored (13D1)', () => {
  const onShippingChange = vi.fn()
  const onRestored = vi.fn()
  const tree = (lines: CartLineData[] = LINES) => (
    <CheckoutStateProvider>
      <Probe />
      <DeliveryForm lines={lines} onShippingChange={onShippingChange} onRestored={onRestored} />
    </CheckoutStateProvider>
  )
  /** Abre a tela como no navegador: o HTML do servidor e a hidratação por cima dele. */
  const open = (lines?: CartLineData[]) => {
    const container = document.createElement('div')
    container.innerHTML = renderToString(tree(lines))
    document.body.append(container)
    expect(onRestored).not.toHaveBeenCalled()
    return render(tree(lines), { container, hydrate: true })
  }
  /** O CEP e o serviço do carrinho, salvos no aparelho. */
  const saveCartShipping = () =>
    local.setItem('frete', JSON.stringify({ cep: DELIVERY.postalCode, servico: 'sedex' }))

  // No começo de cada teste, com a tela do anterior já fechada (`cleanup`): zerado no
  // `afterEach`, um aviso atrasado dela caía entre o zerar e o fechar e contava aqui (P-2033).
  beforeEach(() => {
    onShippingChange.mockReset()
    onRestored.mockReset()
  })

  test('com CEP salvo: uma vez, com a 1ª resposta e depois do frete restaurado; a recotação não chama de novo', async () => {
    const first = pending()
    const pricier: QuoteBody = { ...BOTH, opcoes: [PAC, { ...SEDEX, precoCentavos: 3990 }] }
    route.mockReturnValueOnce(first.promise).mockResolvedValueOnce(ok(pricier))
    saveCartShipping()
    const { rerender } = open()
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    await settle()
    // consultando o CEP salvo: o frete guardado ainda vai chegar
    expect(onRestored).not.toHaveBeenCalled()

    await first.resolve(ok(BOTH))
    await waitFor(() => expect(onRestored).toHaveBeenCalledTimes(1))
    // o frete restaurado chega ao resumo antes do aviso (nunca depois: seria anunciado)
    expect(onShippingChange).toHaveBeenCalledExactlyOnceWith({
      name: 'Correios SEDEX',
      cents: 3450,
    })
    expect(onShippingChange.mock.invocationCallOrder[0]).toBeLessThan(
      onRestored.mock.invocationCallOrder[0],
    )

    await changeItems(() => rerender(tree([{ ...VELA, quantity: 3 }])))
    await waitFor(() =>
      expect(onShippingChange).toHaveBeenLastCalledWith({ name: 'Correios SEDEX', cents: 3990 }),
    )
    expect(onRestored).toHaveBeenCalledTimes(1)
  })

  test.each([
    ['o frete fora do ar', UNAVAILABLE_REPLY],
    ['o CEP recusado', { status: 404, body: { erro: 'naoEncontrado' } }],
  ])('com CEP salvo e %s: a 1ª resposta também conta, uma vez', async (_name, reply) => {
    const first = pending()
    route.mockReturnValue(first.promise)
    saveCartShipping()
    open()
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    // consultando: nada antes da resposta, também numa tarefa depois do pedido (o marcador
    // fica entre a espera e a resposta)
    await settle()
    expect(onRestored).not.toHaveBeenCalled()
    const answering = vi.fn()
    answering()
    await first.resolve(reply)
    await waitFor(() => expect(onRestored).toHaveBeenCalledTimes(1))
    expect(onRestored.mock.invocationCallOrder[0]).toBeGreaterThan(
      answering.mock.invocationCallOrder[0]!,
    )
    expect(onShippingChange).not.toHaveBeenCalled()
    // a resposta de outro CEP (depois desta, na mesma fila) não chama de novo
    route.mockResolvedValue(ok(BOTH))
    typeCep('20010000')
    await waitFor(() => radio('SEDEX'))
    expect(route).toHaveBeenCalledTimes(2)
    expect(onRestored).toHaveBeenCalledTimes(1)
  })

  test('sem CEP salvo: logo depois de hidratar; o CEP que o cliente digita não chama de novo', async () => {
    route.mockResolvedValue(ok(BOTH))
    open()
    expect(onRestored).toHaveBeenCalledTimes(1)

    typeCep('01310100')
    await waitFor(() => radio('SEDEX'))
    pick('SEDEX')
    await waitFor(() => expect(onShippingChange).toHaveBeenCalledTimes(1))
    expect(onRestored).toHaveBeenCalledTimes(1)
  })

  // A tela de verdade (a `DeliveryStep` com este formulário e o resumo): só a guarda é falsa.
  test('na tela: o frete salvo volta ao resumo sem anúncio do Total; a troca do cliente é anunciada', async () => {
    // A tela só mostra o formulário com a conta (D-0036).
    auth.user = { email: ACCOUNT_EMAIL }
    guard.lines = LINES
    local.setItem('frete', JSON.stringify({ cep: DELIVERY.postalCode, servico: 'sedex' }))
    route.mockResolvedValue(ok(BOTH))
    render(
      <CheckoutStateProvider>
        <DeliveryStep />
      </CheckoutStateProvider>,
    )
    const orderSummary = screen.getByRole('complementary', { name: 'Resumo do pedido' })
    const announcer = document.querySelector('[data-slot="checkout-total-announcer"]')!
    await waitFor(() => expect(radio('SEDEX').checked).toBe(true))
    await waitFor(() => within(orderSummary).getByText(/Correios SEDEX/))
    await settle()
    expect(announcer.textContent).toBe('')

    // 6000 + 1890
    pick('PAC')
    await waitFor(() => expect(announcer.textContent).toMatch(/^Total: R\$\s78,90$/))
  })

  test('CEP salvo sem linha vendável (nada a cotar): logo ao abrir', async () => {
    route.mockResolvedValue(ok(BOTH))
    saveCartShipping()
    const { rerender } = open([])
    expect(onRestored).toHaveBeenCalledTimes(1)
    // a linha vendável chega: o 1º pedido à rota é este (sem linha, nada foi cotado), e a
    // resposta dele não chama de novo
    rerender(tree(LINES))
    await waitFor(() => radio('SEDEX'))
    expect(route).toHaveBeenCalledExactlyOnceWith({
      cep: DELIVERY.postalCode,
      itens: [{ produto: 7, variacao: 21, quantidade: 2 }],
    })
    expect(onRestored).toHaveBeenCalledTimes(1)
  })
})

/**
 * Rodada 11B: o que o leitor de tela ouve na tela de verdade (a `DeliveryStep` com o
 * formulário e o resumo; só a guarda é falsa). Um anúncio certo em cada momento.
 */
describe('Entrega: anúncios ao leitor de tela (rodada 11B)', () => {
  // A tela só mostra o formulário com a conta (D-0036).
  beforeEach(() => {
    auth.user = { email: ACCOUNT_EMAIL }
  })
  const screenTree = () => (
    <CheckoutStateProvider>
      <DeliveryStep />
    </CheckoutStateProvider>
  )
  const totalAnnouncer = () =>
    document.querySelector<HTMLElement>('[data-slot="checkout-total-announcer"]')!
  /**
   * O que entra na região viva do Total desde aqui, na ordem: é a mudança no DOM que faz
   * o leitor de tela falar.
   */
  const hearTotal = () => {
    const heard: string[] = []
    const region = totalAnnouncer()
    const observer = new MutationObserver(() => {
      heard.push(region.textContent ?? '')
    })
    observer.observe(region, { childList: true, characterData: true, subtree: true })
    return heard
  }
  /**
   * O que entra nas regiões `status` da página desde aqui, na ordem (o "Carregando…" de
   * cada esqueleto): a região que nasce vazia e ganha o texto é a que o leitor fala.
   */
  const hearStatus = () => {
    const heard: string[] = []
    const observer = new MutationObserver((records) => {
      for (const { target } of records) {
        const element = target instanceof Element ? target : target.parentElement
        const region = element?.closest('[role="status"]')
        if (region?.textContent) heard.push(region.textContent)
      }
    })
    observer.observe(document.body, { childList: true, characterData: true, subtree: true })
    return heard
  }
  const saveCartCep = () =>
    local.setItem('frete', JSON.stringify({ cep: DELIVERY.postalCode, servico: 'sedex' }))

  test('trocar o CEP com o SEDEX marcado: o Total sem frete do meio da cotação não é anunciado; só o final, uma vez', async () => {
    guard.lines = LINES
    const saoPaulo = pending()
    const pricier: QuoteBody = { ...BOTH, opcoes: [PAC, { ...SEDEX, precoCentavos: 3990 }] }
    route.mockResolvedValueOnce(ok(BOTH)).mockReturnValueOnce(saoPaulo.promise)
    render(screenTree())
    const orderSummary = screen.getByRole('complementary', { name: 'Resumo do pedido' })
    typeCep('20040020')
    await waitFor(() => radio('SEDEX'))
    // 6000 + 3450
    pick('SEDEX')
    await waitFor(() => expect(totalAnnouncer().textContent).toMatch(/^Total: R\$\s94,50$/))
    const heard = hearTotal()

    fireEvent.click(changeCepButton())
    typeCep('01310100')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    await settle()
    // consultando: o frete sai do resumo, e o Total sem ele (60,00) não é dito
    within(orderSummary).getByText('A escolher')
    expect(heard).toEqual([])

    // o SEDEX segue marcado no CEP novo, mais caro: 6000 + 3990
    await saoPaulo.resolve(ok(pricier))
    await waitFor(() => within(orderSummary).getByText(/Correios SEDEX/))
    await settle()
    expect(heard).toHaveLength(1)
    expect(heard[0]).toMatch(/^Total: R\$\s99,90$/)
  })

  test('trocar o CEP com o SEDEX marcado e o mesmo preço no CEP novo: nada é anunciado', async () => {
    guard.lines = LINES
    route.mockResolvedValue(ok(BOTH))
    render(screenTree())
    const orderSummary = screen.getByRole('complementary', { name: 'Resumo do pedido' })
    typeCep('20040020')
    await waitFor(() => radio('SEDEX'))
    pick('SEDEX')
    await waitFor(() => expect(totalAnnouncer().textContent).toMatch(/^Total: R\$\s94,50$/))
    const heard = hearTotal()

    fireEvent.click(changeCepButton())
    typeCep('01310100')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    await waitFor(() => within(orderSummary).getByText(/Correios SEDEX/))
    await settle()
    expect(heard).toEqual([])
  })

  test('abrir com o CEP do carrinho: "Carregando…" uma vez (o esqueleto da página), não de novo na 1ª cotação; trocar o CEP depois anuncia', async () => {
    guard.lines = LINES
    guard.status = 'checking'
    saveCartCep()
    const first = pending()
    const second = pending()
    route.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const heard = hearStatus()
    const { rerender } = render(screenTree())
    // a guarda confere o carrinho: o esqueleto da página fala
    await waitFor(() => expect(heard).toEqual(['Carregando…']))

    guard.status = 'ready'
    rerender(screenTree())
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    // a 1ª cotação do CEP salvo roda com o esqueleto das opções à vista, sem outro anúncio
    expectVisible(optionsSkeleton())
    await settle()
    expect(heard).toEqual(['Carregando…'])
    expect(within(shippingCard()).queryByRole('status')).toBeNull()

    await first.resolve(ok(BOTH))
    await waitFor(() => expect(radio('SEDEX').checked).toBe(true))
    await settle()
    expect(heard).toEqual(['Carregando…'])

    // o cliente troca o CEP: a espera é dele, e é dita
    fireEvent.click(changeCepButton())
    typeCep('20040020')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    expectVisible(optionsSkeleton())
    await waitFor(() => expect(heard).toEqual(['Carregando…', 'Carregando…']))
    expect(within(shippingCard()).getByRole('status').textContent).toBe('Carregando…')
  })

  test('o cliente troca o CEP antes da 1ª resposta do CEP do carrinho: a espera do CEP novo é dele, e é dita', async () => {
    guard.lines = LINES
    guard.status = 'checking'
    saveCartCep()
    // nenhuma cotação responde: a do CEP salvo fica para trás, a do CEP novo roda
    route.mockReturnValue(pending().promise)
    const heard = hearStatus()
    const { rerender } = render(screenTree())
    await waitFor(() => expect(heard).toEqual(['Carregando…']))

    guard.status = 'ready'
    rerender(screenTree())
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    await settle()
    // a espera do CEP salvo é a da abertura: já foi dita
    expect(heard).toEqual(['Carregando…'])

    typeCep('20040020')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    expectVisible(optionsSkeleton())
    await waitFor(() => expect(heard).toEqual(['Carregando…', 'Carregando…']))
    expect(within(shippingCard()).getByRole('status').textContent).toBe('Carregando…')
  })

  test('abrir sem CEP salvo: o CEP que o cliente digita anuncia "Carregando…" (depois do da página)', async () => {
    guard.lines = LINES
    guard.status = 'checking'
    route.mockReturnValue(pending().promise)
    const heard = hearStatus()
    const { rerender } = render(screenTree())
    await waitFor(() => expect(heard).toEqual(['Carregando…']))

    guard.status = 'ready'
    rerender(screenTree())
    typeCep('01310100')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(heard).toEqual(['Carregando…', 'Carregando…']))
  })

  test('a 1ª cotação do CEP do carrinho com o frete fora: "Tentar de novo" anuncia "Carregando…"', async () => {
    guard.lines = LINES
    saveCartCep()
    const first = pending()
    const again = pending()
    route.mockReturnValueOnce(first.promise).mockReturnValueOnce(again.promise)
    const heard = hearStatus()
    render(screenTree())
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    await settle()
    expect(heard).toEqual([])

    await first.resolve(UNAVAILABLE_REPLY)
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(heard).toEqual(['Carregando…']))
  })
})

/**
 * Auditoria do checkout, item 2.8: o rascunho da Entrega. O que a cliente digitou e ainda não
 * enviou fica na aba (`sessionStorage['checkout_entrega']`) e volta quando ela sai para o
 * carrinho e volta, ou dá F5. Nunca o CPF. Sai com o estado do checkout (a compra paga, a saída
 * da conta). O frete marcado continua vindo de onde vinha (o estado, senão o carrinho).
 */
describe('DeliveryForm: rascunho da Entrega (auditoria 2.8)', () => {
  const DRAFT_KEY = 'checkout_entrega'
  /** Tudo o que foi gravado no `sessionStorage` (chave e valor), desde agora. */
  const watchSession = () => {
    const setItem = vi.spyOn(sessionStorage, 'setItem')
    return () => setItem.mock.calls.map(([key, value]) => `${key}=${value}`)
  }
  /** Sai da tela (o carrinho fora do layout do checkout: o estado em memória some) e volta. */
  const leaveAndReturn = (tree = page()) => {
    cleanup()
    render(tree)
  }

  test('volta do carrinho sem ter enviado: o que ela digitou volta, menos o CPF', () => {
    const writes = watchSession()
    render(page())
    fillValid({ email: false })
    change('Complemento (opcional)', 'Apto 12')
    change('Quem vai receber (opcional)', 'Joana Souza')
    leaveAndReturn()
    expect(field('Nome completo').value).toBe('Maria Silva')
    expect(field('Celular / WhatsApp').value).toBe('(11) 98765-4321')
    expect(field('Comece pelo CEP').value).toBe('01310-100')
    expect(field('Rua / Avenida').value).toBe('Avenida Paulista')
    expect(field('Número').value).toBe('1000')
    expect(field('Complemento (opcional)').value).toBe('Apto 12')
    expect(field('Bairro').value).toBe('Bela Vista')
    expect(field('Cidade').value).toBe('São Paulo')
    expect(field('UF').value).toBe('SP')
    expect(field('Quem vai receber (opcional)').value).toBe('Joana Souza')
    expect(field('CPF').value).toBe('')
    // o CPF nunca foi gravado, em nenhuma chave (nem com a máscara)
    const written = writes()
    expect(written.some((entry) => entry.startsWith(`${DRAFT_KEY}=`))).toBe(true)
    for (const entry of written) {
      expect(entry).not.toContain(CPF)
      expect(entry).not.toContain('529.982.247-25')
    }
  })

  test('"Sem número" volta marcado', () => {
    render(page())
    change('Nome completo', CONTACT.name)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sem número' }))
    leaveAndReturn()
    expect(field('Número').value).toBe('S/N')
    expect(field('Número').disabled).toBe(true)
  })

  test('F5 (hidratação): o rascunho entra depois de hidratar, sem diferença do HTML do servidor', () => {
    render(page())
    change('Nome completo', 'Joana Souza')
    change('Comece pelo CEP', '20010000')
    change('Rua / Avenida', 'Rua Primeiro de Março')
    cleanup()
    const consoleError = vi.spyOn(console, 'error')
    const container = document.createElement('div')
    container.innerHTML = renderToString(page())
    document.body.append(container)
    render(page(), { container, hydrate: true })
    expect(field('Nome completo').value).toBe('Joana Souza')
    expect(field('Comece pelo CEP').value).toBe('20010-000')
    expect(field('Rua / Avenida').value).toBe('Rua Primeiro de Março')
    expect(consoleError).not.toHaveBeenCalled()
  })

  test('F5 com login: o e-mail da conta, que chega antes de o rascunho ser lido, não o apaga', () => {
    auth.user = { email: ACCOUNT_EMAIL }
    render(page())
    change('Nome completo', 'Joana Souza')
    cleanup()
    const container = document.createElement('div')
    container.innerHTML = renderToString(page())
    document.body.append(container)
    render(page(), { container, hydrate: true })
    expect(field('E-mail').value).toBe(ACCOUNT_EMAIL)
    expect(field('Nome completo').value).toBe('Joana Souza')
    // o e-mail é o da conta: fica fora do rascunho
    expect(sessionStorage.getItem(DRAFT_KEY)).not.toContain(ACCOUNT_EMAIL)
  })

  test('o rascunho vence o estado enviado antes: o campo mudado e o apagado ficam como ela deixou', () => {
    const { rerender } = render(page(false))
    act(() =>
      checkout.save({
        email: EMAIL,
        contact: CONTACT,
        delivery: { ...DELIVERY, complement: 'Apto 12' },
      }),
    )
    rerender(page())
    change('Nome completo', 'Joana Souza')
    change('Complemento (opcional)', '')
    leaveAndReturn()
    expect(field('Nome completo').value).toBe('Joana Souza')
    expect(field('Complemento (opcional)').value).toBe('')
    expect(field('Rua / Avenida').value).toBe('Avenida Paulista')
  })

  test('F5 com o rascunho: o frete salvo segue marcado (o defeito antigo da recarga não volta)', async () => {
    local.setItem('frete', JSON.stringify({ cep: DELIVERY.postalCode, servico: 'pac' }))
    sessionStorage.setItem(
      'checkout',
      JSON.stringify({
        version: 2,
        email: EMAIL,
        contact: CONTACT,
        delivery: DELIVERY,
        shipping: {
          service: 'sedex',
          seenCents: 3450,
          minDays: 2,
          maxDays: 3,
          chegaAte: '2026-11-20',
        },
      }),
    )
    route.mockResolvedValue(ok(BOTH))
    render(shop())
    await waitFor(() => expect(radio('SEDEX').checked).toBe(true))
    change('Número', '2000')
    cleanup()
    const container = document.createElement('div')
    container.innerHTML = renderToString(shop())
    document.body.append(container)
    render(shop(), { container, hydrate: true })
    await waitFor(() => expect(radio('SEDEX').checked).toBe(true))
    expect(radio('PAC').checked).toBe(false)
    expect(field('Número').value).toBe('2000')
  })

  test('rascunho com outro CEP: a resposta dele não apaga nem troca o endereço que ela digitou', async () => {
    const { rerender } = render(page(false))
    act(() => checkout.save({ email: EMAIL, contact: CONTACT, delivery: DELIVERY }))
    route.mockResolvedValue(ok(CENTRO_RIO))
    rerender(shop())
    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await revealed()
    change('Rua / Avenida', 'Rua da Quitanda')
    change('Número', '50')
    cleanup()
    render(shop())
    await revealed()
    await settle()
    expect(field('Comece pelo CEP').value).toBe('20010-000')
    expectAddress('Rua da Quitanda', 'Centro', 'Rio de Janeiro', 'RJ')
    expect(field('Número').value).toBe('50')
  })

  test('sai com o estado do checkout: a compra paga (clear) e a saída da conta', async () => {
    const { forgetStoredCheckout } = await import('@/components/Checkout/CheckoutState')
    render(page())
    change('Nome completo', 'Joana Souza')
    expect(sessionStorage.getItem(DRAFT_KEY)).toContain('Joana')
    act(() => checkout.clear())
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()

    change('Nome completo', 'Ana Lima')
    expect(sessionStorage.getItem(DRAFT_KEY)).toContain('Ana')
    forgetStoredCheckout()
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  // O CEP do carrinho mudou depois do rascunho (ela voltou ao carrinho e cotou outro CEP): vale o
  // CEP novo, como o frete escolhido lá; o endereço do CEP antigo sai, o resto do rascunho fica.
  test('o carrinho cotou outro CEP depois do rascunho: vale o CEP novo do carrinho, sem o endereço do antigo', () => {
    local.setItem('frete', JSON.stringify({ cep: '01310100' }))
    render(page())
    expect(field('Comece pelo CEP').value).toBe('01310-100')
    change('Nome completo', 'Joana Souza')
    change('Rua / Avenida', 'Avenida Paulista')
    change('Número', '1000')
    cleanup()
    local.setItem('frete', JSON.stringify({ cep: '09010000' }))
    render(page())
    expect(field('Comece pelo CEP').value).toBe('09010-000')
    expect(field('Rua / Avenida').value).toBe('')
    expect(field('Nome completo').value).toBe('Joana Souza')
    expect(field('Número').value).toBe('1000')
  })

  // O carrinho sem CEP; ela digita na Entrega um CEP geral de cidade e a rua à mão, volta ao
  // carrinho e cota esse mesmo CEP: nada mudou para ela, a rua fica.
  test('o carrinho cotou depois o mesmo CEP que ela digitou na Entrega: o endereço fica', () => {
    render(page())
    change('Comece pelo CEP', '13560-970')
    change('Rua / Avenida', 'Rua Episcopal')
    change('Bairro', 'Centro')
    change('Número', '20')
    cleanup()
    local.setItem('frete', JSON.stringify({ cep: '13560970' }))
    render(page())
    expect(field('Comece pelo CEP').value).toBe('13560-970')
    expect(field('Rua / Avenida').value).toBe('Rua Episcopal')
    expect(field('Bairro').value).toBe('Centro')
    expect(field('Número').value).toBe('20')
  })

  test('o carrinho com o mesmo CEP: o CEP que ela digitou no rascunho vence', () => {
    local.setItem('frete', JSON.stringify({ cep: '01310100' }))
    render(page())
    change('Comece pelo CEP', '20010-000')
    cleanup()
    render(page())
    expect(field('Comece pelo CEP').value).toBe('20010-000')
  })

  test('rascunho torto (outro formato, JSON quebrado): descartado, a tela abre vazia', () => {
    for (const raw of ['{', JSON.stringify({ version: 99, values: { name: 'X' } })]) {
      sessionStorage.setItem(DRAFT_KEY, raw)
      render(page())
      expect(field('Nome completo').value).toBe('')
      expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()
      cleanup()
    }
  })
})
