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

/** A tela da Entrega: o estado do checkout (do layout) e o formulário. */
const page = (form = true) => (
  <CheckoutStateProvider>
    <Probe />
    {form ? <DeliveryForm /> : null}
  </CheckoutStateProvider>
)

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
  auth.user = null
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  router.push.mockReset()
  router.replace.mockReset()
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
