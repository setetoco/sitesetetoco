import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { CheckoutStateProvider } from '@/components/Checkout/CheckoutState'
import { DeliveryForm } from '@/components/Checkout/DeliveryForm'
import { DeliveryStep } from '@/components/Checkout/DeliveryStep'
import type { CartLineData } from '@/lib/cart/lines'
import type { QuoteBody } from '@/lib/shipping/contract'

import { quoteOk } from '../helpers/fakeQuoteRoute'
import {
  ACCOUNT_EMAIL,
  BOTH,
  CENTRO_RIO,
  change,
  changeCepButton,
  changeItems,
  checkout,
  CONTACT,
  CPF,
  DELIVERY,
  EMAIL,
  expectAddress,
  expectVisible,
  field,
  fillValid,
  LINES,
  local,
  PAC,
  page,
  PAULISTA,
  pending,
  pick,
  Probe,
  radio,
  revealed,
  route,
  SEDEX,
  settle,
  setupDeliveryTests,
  shop,
  typeCep,
  UNAVAILABLE_REPLY,
  VELA,
} from '../helpers/checkoutDelivery'

/** O cliente da conta: `undefined` enquanto carrega, `null` sem login. */
// O formulário só monta com login (D-0036). Sem o e-mail da conta, o campo dele se testa à mão.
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
    route.mockReturnValueOnce(first.promise).mockResolvedValueOnce(quoteOk(pricier))
    saveCartShipping()
    const { rerender } = open()
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    await settle()
    // consultando o CEP salvo: o frete guardado ainda vai chegar
    expect(onRestored).not.toHaveBeenCalled()

    await first.resolve(quoteOk(BOTH))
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
    route.mockResolvedValue(quoteOk(BOTH))
    typeCep('20010000')
    await waitFor(() => radio('SEDEX'))
    expect(route).toHaveBeenCalledTimes(2)
    expect(onRestored).toHaveBeenCalledTimes(1)
  })

  test('sem CEP salvo: logo depois de hidratar; o CEP que o cliente digita não chama de novo', async () => {
    route.mockResolvedValue(quoteOk(BOTH))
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
    auth.user = { id: 9, email: ACCOUNT_EMAIL }
    guard.lines = LINES
    local.setItem('frete', JSON.stringify({ cep: DELIVERY.postalCode, servico: 'sedex' }))
    route.mockResolvedValue(quoteOk(BOTH))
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
    route.mockResolvedValue(quoteOk(BOTH))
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
    fillValid()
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
    auth.user = { id: 9, email: ACCOUNT_EMAIL }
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

  test('o nome da conta que ela apagou não volta sozinho (o rascunho vence a conta)', () => {
    auth.user = { id: 9, email: ACCOUNT_EMAIL, name: 'Ana Souza' }
    render(page())
    expect(field('Nome completo').value).toBe('Ana Souza')
    change('Nome completo', '')
    leaveAndReturn()
    expect(field('Nome completo').value).toBe('')
  })

  // O nome que a conta pôs no campo não é dela nesta compra: fora do rascunho, a conta segue valendo.
  test.each([
    ['corrigido', 'Ana Souza', 'Ana Souza Lima'],
    ['posto numa conta que não tinha', null, 'Ana Souza'],
  ])(
    'o nome da conta %s em "Minha conta", sem ela mexer no campo da Entrega: a volta traz o da conta',
    (_case, before, after) => {
      auth.user = { id: 9, email: ACCOUNT_EMAIL, name: before }
      render(page())
      change('Celular / WhatsApp', '11987654321')
      expect(sessionStorage.getItem(DRAFT_KEY)).toContain('11987654321')
      if (before) expect(sessionStorage.getItem(DRAFT_KEY)).not.toContain(before)
      auth.user = { id: 9, email: ACCOUNT_EMAIL, name: after }
      leaveAndReturn()
      expect(field('Nome completo').value).toBe(after)
      expect(field('Celular / WhatsApp').value).not.toBe('')
    },
  )

  test('o nome que ela digitou por cima do da conta fica no rascunho e vence a conta na volta', () => {
    auth.user = { id: 9, email: ACCOUNT_EMAIL, name: 'Ana Souza' }
    render(page())
    change('Nome completo', 'Joana Souza')
    auth.user = { id: 9, email: ACCOUNT_EMAIL, name: 'Ana Souza Lima' }
    leaveAndReturn()
    expect(field('Nome completo').value).toBe('Joana Souza')
  })

  // Com a Entrega já enviada com outro nome, o nome de volta ao da conta (ou apagado, na conta
  // sem nome) é o último que ela deixou: fica no rascunho, senão o enviado antes voltaria.
  test.each([
    ['trocado de volta para o da conta', 'Ana Souza', 'Ana Souza'],
    ['apagado, na conta sem nome', null, ''],
  ])(
    'Entrega já enviada com outro nome, e o nome %s: a volta traz o que ela deixou',
    (_case, accountName, left) => {
      auth.user = { id: 9, email: ACCOUNT_EMAIL, name: accountName }
      const { rerender } = render(page(false))
      act(() =>
        checkout.save({
          email: ACCOUNT_EMAIL,
          contact: { ...CONTACT, name: 'Joana Lima' },
          delivery: DELIVERY,
        }),
      )
      rerender(page())
      expect(field('Nome completo').value).toBe('Joana Lima')
      change('Nome completo', left)
      leaveAndReturn()
      expect(field('Nome completo').value).toBe(left)
    },
  )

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
    local.setItem('frete', JSON.stringify({ cep: '20040020', servico: 'pac' }))
    sessionStorage.setItem(
      'checkout',
      JSON.stringify({
        version: 3,
        account: 9,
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
    route.mockResolvedValue(quoteOk(BOTH))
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
    route.mockResolvedValue(quoteOk(CENTRO_RIO))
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
  // P-1324: o rascunho volta sem o CEP (o carrinho cotou outro), e o endereço na tela é o do
  // estado, do CEP do estado: a resposta desse CEP não é "outro CEP".
  test('enviou a Entrega, cotou outro CEP no carrinho e voltou: a rua que ela corrigiu fica', async () => {
    local.setItem('frete', JSON.stringify({ cep: DELIVERY.postalCode }))
    route.mockResolvedValue(quoteOk(PAULISTA))
    const { rerender } = render(shop(false))
    act(() =>
      checkout.save({
        email: EMAIL,
        contact: CONTACT,
        delivery: { ...DELIVERY, street: 'Alameda Santos' },
      }),
    )
    rerender(shop())
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    await settle()
    change('Complemento (opcional)', 'Apto 12')
    cleanup()
    local.setItem('frete', JSON.stringify({ cep: '09010000' }))
    render(shop())
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    await settle()
    expect(field('Comece pelo CEP').value).toBe('01310-100')
    expect(field('Rua / Avenida').value).toBe('Alameda Santos')
    expect(field('Complemento (opcional)').value).toBe('Apto 12')
  })

  test('reabrir com o CEP pela metade no rascunho: o campo do CEP à vista, para terminar de digitar', async () => {
    route.mockResolvedValue(quoteOk(PAULISTA))
    const { rerender } = render(shop(false))
    act(() => checkout.save({ email: EMAIL, contact: CONTACT, delivery: DELIVERY }))
    rerender(shop())
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    await settle()
    fireEvent.click(changeCepButton())
    typeCep('0131')
    cleanup()
    render(shop())
    await settle()
    expect(field('Comece pelo CEP').value.replace(/\D/g, '')).toBe('0131')
    expectVisible(field('Comece pelo CEP'))
    typeCep('01310100')
    // O endereço do rascunho já deixa a rua à vista: a espera é pela resposta do CEP novo.
    await waitFor(() => expect(field('Rua / Avenida').value).toBe('Avenida Paulista'))
  })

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

  test('rascunho de outra versão, inteiro e certo no resto: descartado só pela versão', () => {
    render(page())
    change('Nome completo', 'Maria Silva')
    const raw = sessionStorage.getItem(DRAFT_KEY)!
    cleanup()
    // o rascunho que a própria tela gravou volta (a prova de que ele está inteiro)…
    render(page())
    expect(field('Nome completo').value).toBe('Maria Silva')
    cleanup()
    // …e o mesmo, só com a versão trocada, não
    const { version, ...rest } = JSON.parse(raw) as { version: number }
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...rest, version: version + 1 }))
    render(page())
    expect(field('Nome completo').value).toBe('')
  })

  test('rascunho torto (outro formato, JSON quebrado): descartado, a tela abre vazia', () => {
    for (const raw of ['{', JSON.stringify({ version: 99, values: { name: 'X' } })]) {
      sessionStorage.setItem(DRAFT_KEY, raw)
      render(page())
      expect(field('Nome completo').value).toBe('')
      // o torto saiu; o que há agora é o rascunho novo, que a tela grava ao abrir, sem nada dele
      expect(sessionStorage.getItem(DRAFT_KEY)).not.toBe(raw)
      expect(sessionStorage.getItem(DRAFT_KEY) ?? '').not.toContain('"X"')
      cleanup()
    }
  })
})
