import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode, useLayoutEffect } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'

import { CheckoutStateProvider } from '@/components/Checkout/CheckoutState'
import { DeliveryForm } from '@/components/Checkout/DeliveryForm'
import { deliverySchema } from '@/lib/checkout/contract'
import type { CartLineData } from '@/lib/cart/lines'

import { axeViolations } from '../helpers/axe'
import { quoteOk } from '../helpers/fakeQuoteRoute'
import {
  ACCOUNT_EMAIL,
  cepField,
  change,
  checkout,
  CONTACT,
  CPF,
  DELIVERY,
  EMAIL,
  expectHidden,
  field,
  fillValid,
  local,
  NO_PLACE,
  NO_WRITES,
  page,
  PAULISTA,
  revealed,
  route,
  settle,
  setupDeliveryTests,
  shop,
  submit,
  submitButton,
  summary,
  summaryTexts,
  typeCep,
  watchLocal,
} from '../helpers/checkoutDelivery'

/** O cliente da conta: `undefined` enquanto carrega, `null` sem login. */
// O formulário só monta com login (D-0036): o e-mail é o da conta e não se digita (a conta
// padrão dos testes é a de `EMAIL`).
const auth = vi.hoisted(() => ({
  user: { id: 9 } as { id: number; email?: string; name?: string | null } | undefined,
}))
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

setupDeliveryTests({ auth, router, guard })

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
    // "não cobramos agora" é dito uma vez só, perto do botão
    screen.getByText('Informe onde o pedido deve chegar.')
    expect(screen.getAllByText(/cobrad[oa] nesta etapa/)).toHaveLength(1)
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
        version: 3,
        account: 9,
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
        version: 3,
        account: 9,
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

  // D-0114: longe do campo, a frase do emoji diz de qual nome é.
  test('emoji no nome e em "Quem vai receber": nada vai adiante, e o resumo diz o campo do destinatário', async () => {
    render(shop())
    await chooseShipping()
    fillValid()
    change('Nome completo', 'Ana Silva🌿')
    change('Quem vai receber (opcional)', 'João🌿 Souza')
    await submit()
    await waitFor(() =>
      expect(summaryTexts()).toEqual([
        'Digite o nome sem emoji.',
        'Quem vai receber: digite o nome sem emoji.',
      ]),
    )
    for (const label of ['Nome completo', 'Quem vai receber (opcional)']) {
      expect(document.getElementById(`${field(label).id}-error`)?.textContent).toBe(
        'Digite o nome sem emoji.',
      )
    }
    expect(router.push).not.toHaveBeenCalled()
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

describe('DeliveryForm: o que é obrigatório é dito ao leitor de tela', () => {
  const required = (element: Element) => element.getAttribute('aria-required')

  test('os campos obrigatórios e o grupo do envio levam `aria-required`; os opcionais, não', async () => {
    render(shop())
    await chooseShipping()
    for (const label of [
      'Nome completo',
      'Celular / WhatsApp',
      'CPF',
      'Comece pelo CEP',
      'Rua / Avenida',
      'Número',
      'Bairro',
      'Cidade',
      'UF',
    ]) {
      expect([label, required(field(label))]).toEqual([label, 'true'])
    }
    for (const label of [/^Complemento/, /^Quem vai receber/, /^Ponto de referência/]) {
      expect([label, required(screen.getByLabelText(label))]).toEqual([label, null])
    }
    expect(required(screen.getByRole('radiogroup', { name: 'Opções de entrega' }))).toBe('true')
    // "Sem número" desliga o campo: ele deixa de pedir
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sem número' }))
    expect(required(field('Número'))).toBeNull()
  })

  test('Cidade e UF travadas pelo CEP também se dizem obrigatórias', async () => {
    route.mockResolvedValue(quoteOk(PAULISTA))
    render(shop())
    typeCep('01310100')
    await revealed()
    expect(field('UF').tagName).toBe('INPUT')
    expect(required(field('UF'))).toBe('true')
    expect(required(field('Cidade'))).toBe('true')
  })
})

describe('DeliveryForm: "Sem número"', () => {
  test('marcar grava S/N e desliga o campo; desmarcar devolve o número digitado e religa; o foco fica na caixa', async () => {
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
    // um toque errado na caixa não obriga a digitar o número de novo
    expect(field('Número').value).toBe('12')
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
    fillValid()
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/pagamento'))
    expect(checkout.email).toBe(EMAIL)
  })
})

describe('DeliveryForm: cliente logado', () => {
  test('e-mail da conta, só leitura e dito na ajuda (vence o do estado)', async () => {
    auth.user = { id: 9, email: ACCOUNT_EMAIL }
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
    fillValid()
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalled())
    expect(checkout.email).toBe(ACCOUNT_EMAIL)
  })

  // O nome que ela já deu no cadastro não é pedido de novo; o campo segue aberto.
  test('o nome da conta preenche o campo, aberto para ela trocar, e o que ela deixar vai à compra', async () => {
    auth.user = { id: 9, email: ACCOUNT_EMAIL, name: '  Ana Souza ' }
    render(shop())
    const name = field('Nome completo')
    expect(name.value).toBe('Ana Souza')
    expect(name.readOnly).toBe(false)
    await chooseShipping()
    fillValid()
    change('Nome completo', 'Ana Souza Lima')
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalled())
    expect(checkout.contact?.name).toBe('Ana Souza Lima')
  })

  test('o nome já dado nesta compra vence o da conta', () => {
    auth.user = { id: 9, email: ACCOUNT_EMAIL, name: 'Ana Souza' }
    const { rerender } = render(shop(false))
    act(() => checkout.save({ contact: CONTACT }))
    rerender(shop())
    expect(field('Nome completo').value).toBe(CONTACT.name)
  })

  test.each([null, undefined, '   '])('a conta sem nome (%s): o campo abre vazio', (name) => {
    auth.user = { id: 9, email: ACCOUNT_EMAIL, name }
    render(shop())
    expect(field('Nome completo').value).toBe('')
  })

  test('o login chega depois da 1ª renderização: o e-mail, já só de leitura, ganha o da conta', () => {
    auth.user = undefined
    const { rerender } = render(page())
    expect(field('E-mail').value).toBe('')
    expect(field('E-mail').readOnly).toBe(true)
    auth.user = { id: 9, email: ACCOUNT_EMAIL }
    rerender(page())
    expect(field('E-mail').value).toBe(ACCOUNT_EMAIL)
    expect(field('E-mail').readOnly).toBe(true)
  })

  test('o login chega depois, com outro e-mail já no estado: o da conta troca o do estado e vai no envio', async () => {
    const { rerender } = render(shop(false))
    act(() => checkout.save({ email: EMAIL }))
    auth.user = undefined
    rerender(shop())
    // Até se saber a conta, o e-mail do estado (que é de uma conta) não aparece.
    expect(field('E-mail').value).toBe('')
    expect(field('E-mail').readOnly).toBe(true)
    auth.user = { id: 9, email: ACCOUNT_EMAIL }
    rerender(shop())
    expect(field('E-mail').value).toBe(ACCOUNT_EMAIL)
    expect(field('E-mail').readOnly).toBe(true)

    await chooseShipping()
    fillValid()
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

  // A Cidade, a UF e a forma de envio que o Pagamento recusou: `checkout-delivery-lock`.
  test('Cidade recusada no Pagamento, sob StrictMode: o foco vai a ela uma vez; o estado mudando e outro desenho não o trazem de volta', async () => {
    const message = 'Este CEP é de São Paulo — SP. Corrija a cidade e o estado, ou troque o CEP.'
    route.mockResolvedValue(quoteOk(NO_PLACE))
    const tree = (form: boolean) => <StrictMode>{shop(form)}</StrictMode>
    const { rerender } = render(tree(false))
    act(() => {
      checkout.save({ email: EMAIL, contact: CONTACT, cpf: CPF, delivery: DELIVERY })
      checkout.requestFocus({ field: 'city', message })
    })
    rerender(tree(true))
    await waitFor(() => expect(document.activeElement).toBe(field('Cidade')))
    await settle()
    const name = field('Nome completo')
    name.focus()
    act(() => checkout.save({ email: 'outro@exemplo.com.br' }))
    rerender(tree(true))
    expect(document.activeElement).toBe(name)
    expect(document.getElementById(`${field('Cidade').id}-error`)?.textContent).toBe(message)
    // o CEP grande não abre por causa da cidade: o CEP está certo
    expectHidden(cepField())
  })

  test('sem pedido, o foco não é movido', async () => {
    render(page())
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
    expect(document.activeElement).toBe(document.body)
  })
})

/**
 * 13C3B: sem frete escolhido o envio não passa. Os testes que enviam escolhem o PAC antes
 * (com a linha vendável, `shop()`); a resposta sem endereço não mexe no que eles digitam.
 */
async function chooseShipping() {
  route.mockResolvedValue(quoteOk(NO_PLACE))
  change('Comece pelo CEP', DELIVERY.postalCode)
  fireEvent.click(await screen.findByRole('radio', { name: /^Correios PAC,/ }))
}
