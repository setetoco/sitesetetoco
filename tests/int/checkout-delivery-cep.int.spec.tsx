import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'

import { type CheckoutDelivery } from '@/lib/checkout/contract'
import type { CartLineData } from '@/lib/cart/lines'
import type { QuoteBody } from '@/lib/shipping/contract'

import { axeViolations } from '../helpers/axe'
import { quoteOk, type QuoteReply } from '../helpers/fakeQuoteRoute'
import {
  ADDRESS_LABELS,
  CENTRO_RIO,
  cepError,
  cepErrorShown,
  cepField,
  change,
  changeCepButton,
  changeItems,
  checkout,
  CONTACT,
  CPF,
  DELIVERY,
  EMAIL,
  expectAddress,
  expectAddressVisible,
  expectHidden,
  expectVisible,
  field,
  fillIdentification,
  local,
  NO_PLACE,
  NO_WRITES,
  PAC,
  page,
  PAULISTA,
  pending,
  pick,
  placeLine,
  revealed,
  route,
  settle,
  setupDeliveryTests,
  shippingCard,
  shop,
  skeleton,
  submit,
  submitButton,
  summary,
  summaryTexts,
  typeCep,
  liveRegions,
  regionOf,
  saidIn,
  UNAVAILABLE_REPLY,
  VELA,
  watchLocal,
} from '../helpers/checkoutDelivery'

/** O cliente da conta: `undefined` enquanto carrega, `null` sem login. */
// O formulário só monta com login (D-0036). Sem o e-mail da conta, o campo dele se testa à mão.
const auth = vi.hoisted(() => ({
  user: { id: 9 } as { id: number; email?: string } | undefined,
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

/** CEP geral da cidade: o ViaCEP não traz rua nem bairro. */
const SANTO_ANDRE: QuoteBody = {
  local: { cidade: 'Santo André', uf: 'SP' },
  diasPostagem: 1,
  opcoes: [PAC],
}

const expectAddressHidden = () => {
  for (const label of ADDRESS_LABELS) expectHidden(field(label), label)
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
    route.mockResolvedValue(quoteOk(PAULISTA))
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
    expect(saidIn()).toEqual(['Carregando…'])
    expect(saidIn(shippingCard())).toEqual(['Carregando…'])
    expectAddressHidden()
    await reply.resolve(quoteOk(PAULISTA))
    await revealed()
    expect(skeleton()).toBeNull()
  })

  test('resposta com local: preenche rua, bairro, cidade e UF; campos e a linha com "Trocar CEP" à vista', async () => {
    route.mockResolvedValue(quoteOk(PAULISTA))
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
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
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
    route.mockResolvedValueOnce(quoteOk(PAULISTA)).mockResolvedValueOnce(quoteOk(elsewhere))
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
    ['sem local (ViaCEP fora ou CEP sem cadastro)', quoteOk(NO_PLACE)],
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

  const NO_ADDRESS =
    'Não conseguimos buscar o endereço deste CEP. Confira os números e preencha os campos abaixo.'
  const noAddress = () => screen.queryAllByText(NO_ADDRESS)

  test.each([
    ['sem local (ViaCEP fora ou CEP sem cadastro)', quoteOk(NO_PLACE)],
    ['Melhor Envio fora (indisponivel)', UNAVAILABLE_REPLY],
  ])(
    '%s: o aviso de preencher à mão, na tela e dito ao leitor; fica enquanto ela preenche e sai com o CEP que traz o endereço',
    async (_, reply) => {
      route.mockResolvedValueOnce(reply).mockResolvedValue(quoteOk(CENTRO_RIO))
      render(shop())
      const born = liveRegions()
      typeCep('01310100')
      await revealed()
      await waitFor(() => expect(noAddress()).toHaveLength(2))
      // a região já existia vazia: o leitor anuncia mudança, não o que nasce junto
      expect(born.has(regionOf(NO_ADDRESS)!)).toBe(true)
      expectVisible(noAddress().find((element) => !element.closest('[role="status"]'))!)
      expect(noAddress().filter((element) => element.closest('[role="status"]'))).toHaveLength(1)
      for (const [label, value] of [
        ['Rua / Avenida', 'Avenida Paulista'],
        ['Bairro', 'Bela Vista'],
        ['Cidade', 'São Paulo'],
        ['UF', 'SP'],
      ] as const) {
        change(label, value)
      }
      expect(noAddress()).toHaveLength(2)
      fireEvent.click(changeCepButton())
      typeCep('20010000')
      await waitFor(() => expect(field('Rua / Avenida').value).toBe('Rua Primeiro de Março'))
      expect(noAddress()).toEqual([])
    },
  )

  test('o endereço salvo, e a resposta do CEP dele vem sem endereço: nenhum aviso (os campos já estão preenchidos)', async () => {
    route.mockResolvedValue(quoteOk(NO_PLACE))
    const { rerender } = render(shop(false))
    act(() => checkout.save({ email: EMAIL, contact: CONTACT, cpf: CPF, delivery: DELIVERY }))
    rerender(shop())
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    await settle()
    expect(field('Rua / Avenida').value).toBe('Avenida Paulista')
    expect(noAddress()).toEqual([])
  })

  test('CEP que traz o endereço: nenhum aviso', async () => {
    route.mockResolvedValue(quoteOk(PAULISTA))
    render(shop())
    typeCep('01310100')
    await revealed()
    await settle()
    expect(noAddress()).toEqual([])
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

  // A cidade e a UF guardadas que não são as do CEP: `checkout-delivery-lock`.
  test('endereço salvo ("Alterar"): campos à vista ao abrir, e a consulta não pisa na rua e no bairro que vieram do estado', async () => {
    route.mockResolvedValue(quoteOk(PAULISTA))
    const { rerender } = render(shop(false))
    act(() =>
      checkout.save({
        email: EMAIL,
        contact: CONTACT,
        delivery: { ...DELIVERY, street: 'Alameda Santos', district: 'Jardim Paulista' },
      }),
    )
    rerender(shop())
    expectAddressVisible()
    expectHidden(cepField())
    await waitFor(() => expect(route).toHaveBeenCalled())
    await settle()
    expectAddress('Alameda Santos', 'Jardim Paulista', 'São Paulo', 'SP')
    expectAddressVisible()
  })

  test('endereço salvo ("Alterar") e outro CEP: rua, bairro, cidade e UF passam a ser os do CEP novo; número e complemento ficam', async () => {
    route.mockResolvedValueOnce(quoteOk(PAULISTA)).mockResolvedValueOnce(quoteOk(CENTRO_RIO))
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
    route.mockResolvedValue(quoteOk(PAULISTA))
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
    const container = document.createElement('div')
    container.innerHTML = renderToString(shop())
    document.body.append(container)
    render(shop(), { container, hydrate: true })
    expectAddressVisible()
    expect(field('Rua / Avenida').value).toBe('Avenida Paulista')
    await settle()
  })

  test('"Trocar CEP": o CEP volta com foco e texto selecionado; os campos somem guardando o que foi digitado', async () => {
    route.mockResolvedValue(quoteOk(PAULISTA))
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
    route.mockResolvedValue(quoteOk(PAULISTA))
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
      route.mockResolvedValue(quoteOk(PAULISTA))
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
    route.mockResolvedValue(quoteOk(PAULISTA))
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
      route.mockResolvedValueOnce(quoteOk(PAULISTA)).mockResolvedValueOnce(quoteOk(reply))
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
    route.mockResolvedValueOnce(quoteOk(PAULISTA)).mockResolvedValueOnce(quoteOk(NO_PLACE))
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
    route.mockResolvedValueOnce(quoteOk(PAULISTA)).mockResolvedValueOnce(quoteOk(again))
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
    route.mockResolvedValueOnce(quoteOk(PAULISTA)).mockReturnValueOnce(reply.promise)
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
    await reply.resolve(quoteOk(CENTRO_RIO))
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
    await rio.resolve(quoteOk(CENTRO_RIO))
    await revealed()
    await paulista.resolve(quoteOk(PAULISTA))
    expect(placeLine()!.textContent).toBe('Centro, Rio de Janeiro — RJ · CEP 20010-000')
    expectAddress('Rua Primeiro de Março', 'Centro', 'Rio de Janeiro', 'RJ')
  })

  test('o mesmo CEP digitado de novo revela os campos sem esperar outra resposta', async () => {
    route
      .mockResolvedValueOnce(quoteOk(PAULISTA))
      .mockReturnValue(new Promise<QuoteReply>(() => {}))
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
    route
      .mockResolvedValueOnce(quoteOk(PAULISTA))
      .mockReturnValue(new Promise<QuoteReply>(() => {}))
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
    route.mockResolvedValue(quoteOk(PAULISTA))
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
    route.mockResolvedValue(quoteOk(PAULISTA))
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
    await reply.resolve(quoteOk(PAULISTA))
    await revealed()
    expect(await axeViolations(container)).toEqual([])
  })
})

describe('DeliveryForm: foco quando o CEP sai da tela (13C2)', () => {
  test('estava no CEP: depois da consulta, vai ao Número', async () => {
    route.mockResolvedValue(quoteOk(PAULISTA))
    render(shop())
    cepField().focus()
    typeCep('01310100')
    await revealed()
    expect(document.activeElement).toBe(field('Número'))
  })

  test('estava no CEP, endereço à mão (sem local): vai à Rua', async () => {
    route.mockResolvedValue(quoteOk(NO_PLACE))
    render(shop())
    cepField().focus()
    typeCep('01310100')
    await revealed()
    expect(document.activeElement).toBe(field('Rua / Avenida'))
  })

  test('com "Sem número" marcado: vai à caixa', async () => {
    route.mockResolvedValue(quoteOk(CENTRO_RIO))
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
    route.mockResolvedValue(quoteOk(PAULISTA))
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
      'Digite seu nome e sobrenome.',
      'Informe o celular.',
      'Informe o CPF.',
      'Informe o CEP.',
    ])
    expectAddressHidden()
    expect(router.push).not.toHaveBeenCalled()
  })

  test('consulta em andamento e nenhum erro à vista: os campos aparecem e os erros deles vão ao resumo', async () => {
    route.mockReturnValue(new Promise<QuoteReply>(() => {}))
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
      // consultando, a escolha do frete não é acusada: ela ainda não pôde escolher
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
    route.mockResolvedValueOnce(quoteOk(PAULISTA)).mockReturnValue(rio.promise)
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
      // consultando, a escolha do frete não é acusada: ela ainda não pôde escolher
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
    await rio.resolve(quoteOk(NO_PLACE))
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
    route.mockResolvedValue(quoteOk(PAULISTA))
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
    route.mockResolvedValue(quoteOk(PAULISTA))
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
    route.mockResolvedValue(quoteOk(PAULISTA))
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
  const NOT_FOUND: QuoteReply = { status: 404, body: { erro: 'naoEncontrado' } }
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
    await reply.resolve(quoteOk(CENTRO_RIO))
    await waitFor(() => expectHidden(cepField()))
    expect(placeLine()!.textContent).toBe('Centro, Rio de Janeiro — RJ · CEP 20010-000')
    expectVisible(placeLine())
    // o CEP saiu da tela com o foco nele: vai ao endereço (o número, do estado, fica)
    expect(document.activeElement).toBe(field('Número'))
    expect(field('Número').value).toBe('1000')
    // rua, bairro, cidade e UF eram do CEP recusado: agora são os do CEP corrigido
    expectAddress('Rua Primeiro de Março', 'Centro', 'Rio de Janeiro', 'RJ')
  })

  test('estado com o CEP incompleto: o campo do CEP à vista ao abrir, e o envio põe o erro dele no resumo', async () => {
    openSaved({ ...DELIVERY, postalCode: '0131010' })
    expectVisible(cepField())
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    expectVisible(cepField())
    expect(summaryTexts()).toEqual(['Informe um CEP válido (8 números).'])
    expect(router.push).not.toHaveBeenCalled()
  })
})
