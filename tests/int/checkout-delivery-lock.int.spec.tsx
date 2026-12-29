import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StrictMode, type ReactNode } from 'react'
import { describe, expect, test, vi } from 'vitest'

import type { CartLineData } from '@/lib/cart/lines'
import type { QuoteBody } from '@/lib/shipping/contract'
import { UNAVAILABLE } from '@/lib/shipping/messages'

import { axeViolations } from '../helpers/axe'
import { quoteOk, type QuoteReply } from '../helpers/fakeQuoteRoute'
import {
  BOTH,
  cepError,
  cepField,
  change,
  changeCepButton,
  changeItems,
  checkout,
  CONTACT,
  CPF,
  DELIVERY,
  EMAIL,
  field,
  fillIdentification,
  fillValid,
  local,
  NO_PLACE,
  page,
  PAULISTA,
  pending,
  pick,
  radio,
  revealed,
  route,
  settle,
  setupDeliveryTests,
  shippingCard,
  shop,
  submit,
  summary,
  summaryTexts,
  liveRegions,
  regionOf,
  typeCep,
  UNAVAILABLE_REPLY,
  VELA,
} from '../helpers/checkoutDelivery'

const auth = vi.hoisted(() => ({
  user: { id: 9 } as { id: number; email?: string } | undefined,
}))
vi.mock('@/providers/Auth', () => ({ useAuth: () => auth }))

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))

const guard = vi.hoisted(() => ({
  status: 'ready' as 'checking' | 'ready',
  lines: [] as CartLineData[],
}))
vi.mock('@/components/Checkout/useCheckoutGuard', () => ({
  useCheckoutGuard: () => ({ status: guard.status, lines: guard.lines }),
}))

setupDeliveryTests({ auth, router, guard })

/**
 * A Entrega com a Cidade e a UF travadas pelo CEP (decisão do dono, 29/12/2026): o CEP que o
 * ViaCEP conhece as preenche e trava; sem a cidade dele, as duas ficam abertas, e a UF é
 * conferida pela faixa do CEP. E a volta do Pagamento, com cada recusa no seu lugar: a
 * cidade ou a UF no campo, a forma de envio no cartão dela.
 */
const CONFIRM = 'Confira o endereço antes de continuar.'
const NOT_FOUND: QuoteReply = { status: 404, body: { erro: 'naoEncontrado' } }
const city = () => field('Cidade')
const uf = () => field('UF') as HTMLInputElement | HTMLSelectElement
const isLocked = (control: HTMLElement) =>
  control.tagName === 'INPUT' && (control as HTMLInputElement).readOnly
/** O texto que o leitor de tela lê junto do campo (`aria-describedby`). */
const described = (control: HTMLElement) =>
  (control.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim()
/**
 * Sai do campo e espera o que a validação dele põe na tela: ela roda fora do passo do blur
 * (o `resolver` é assíncrono).
 */
const leave = async (control: HTMLElement, shown: () => void) => {
  fireEvent.blur(control)
  await waitFor(shown)
}

const moreItems = (rerender: (ui: ReactNode) => void) =>
  changeItems(() => rerender(page(true, [{ ...VELA, quantity: 3 }])))
const saved = (delivery = DELIVERY) =>
  act(() => checkout.save({ email: EMAIL, contact: CONTACT, cpf: CPF, delivery }))

describe('DeliveryForm: Cidade e UF travadas pelo CEP', () => {
  test('o CEP que traz a cidade: Cidade e UF só de leitura, com os valores dele; Rua e Bairro abertos', async () => {
    route.mockResolvedValue(quoteOk(PAULISTA))
    render(shop())
    typeCep('01310100')
    await revealed()
    expect(isLocked(city())).toBe(true)
    expect(isLocked(uf())).toBe(true)
    expect([city().value, uf().value]).toEqual(['São Paulo', 'SP'])
    // seguem no Tab (só leitura não é desligado)
    expect([city().disabled, uf().disabled]).toEqual([false, false])
    expect([field('Rua / Avenida').readOnly, field('Bairro').readOnly]).toEqual([false, false])
  })

  test('travadas, o envio grava a cidade e a UF do CEP', async () => {
    route.mockResolvedValue(quoteOk(PAULISTA))
    render(shop())
    fillIdentification()
    typeCep('01310100')
    await revealed()
    change('Número', '1000')
    pick('PAC')
    await submit()
    expect(checkout.delivery).toMatchObject({ city: 'São Paulo', state: 'SP' })
    expect(router.push).toHaveBeenCalledWith('/checkout/pagamento')
  })

  test('o CEP sem a cidade (ViaCEP fora ou CEP novo): Cidade aberta e UF de escolher', async () => {
    route.mockResolvedValue(quoteOk(NO_PLACE))
    render(shop())
    typeCep('01310100')
    await revealed()
    expect(city().readOnly).toBe(false)
    expect(uf().tagName).toBe('SELECT')
  })

  test('UF do ViaCEP fora das 27: a UF fica aberta (travada, ninguém a corrigiria)', async () => {
    const odd: QuoteBody = { ...PAULISTA, local: { cidade: 'São Paulo', uf: 'XX' } }
    route.mockResolvedValue(quoteOk(odd))
    render(shop())
    typeCep('01310100')
    await revealed()
    expect(isLocked(city())).toBe(true)
    expect(uf().tagName).toBe('SELECT')
  })

  test('a trava é do CEP: a recotação que falha não a abre; outro CEP sem a cidade abre os dois, vazios', async () => {
    route.mockResolvedValueOnce(quoteOk(PAULISTA)).mockResolvedValueOnce(UNAVAILABLE_REPLY)
    const { rerender } = render(shop())
    typeCep('01310100')
    await revealed()
    await moreItems(rerender)
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    await settle()
    expect([isLocked(city()), isLocked(uf())]).toEqual([true, true])
    expect([city().value, uf().value]).toEqual(['São Paulo', 'SP'])

    route.mockResolvedValueOnce(quoteOk(NO_PLACE))
    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(3))
    await settle()
    expect(city().readOnly).toBe(false)
    expect(uf().tagName).toBe('SELECT')
    expect([city().value, uf().value]).toEqual(['', ''])
  })

  test('a trava chega com o foco na UF: o foco vai ao campo novo, nunca ao body', async () => {
    route.mockResolvedValueOnce(quoteOk(NO_PLACE)).mockResolvedValueOnce(quoteOk(PAULISTA))
    const { rerender } = render(shop())
    typeCep('01310100')
    await revealed()
    uf().focus()
    expect(document.activeElement?.tagName).toBe('SELECT')
    await moreItems(rerender)
    await waitFor(() => expect(isLocked(uf())).toBe(true))
    expect(document.activeElement).toBe(uf())
  })

  test('a trava chega com o foco em outro campo: não se move', async () => {
    route.mockResolvedValueOnce(quoteOk(NO_PLACE)).mockResolvedValue(quoteOk(PAULISTA))
    const { rerender } = render(shop())
    typeCep('01310100')
    await revealed()
    const number = field('Número')
    number.focus()
    await moreItems(rerender)
    await waitFor(() => expect(isLocked(uf())).toBe(true))
    expect(document.activeElement).toBe(number)
  })

  test('cidade do ViaCEP longa demais para o contrato: a Cidade fica aberta (travada, ninguém a corrigiria)', async () => {
    const cidade = 'A'.repeat(81)
    route.mockResolvedValue(quoteOk({ ...PAULISTA, local: { ...PAULISTA.local!, cidade } }))
    render(shop())
    typeCep('01310100')
    await revealed()
    expect(isLocked(city())).toBe(false)
    expect(isLocked(uf())).toBe(true)
  })

  test('a trava chega com o foco na Cidade: fica nela', async () => {
    route.mockResolvedValueOnce(quoteOk(NO_PLACE)).mockResolvedValue(quoteOk(PAULISTA))
    const { rerender } = render(shop())
    typeCep('01310100')
    await revealed()
    const cityNode = city()
    cityNode.focus()
    await moreItems(rerender)
    await waitFor(() => expect(isLocked(city())).toBe(true))
    expect(city()).toBe(cityNode)
    expect(document.activeElement).toBe(cityNode)
  })

  test('cidade guardada só com outra grafia: o CEP a troca em silêncio', async () => {
    route.mockResolvedValue(quoteOk(PAULISTA))
    const { rerender } = render(shop(false))
    saved({ ...DELIVERY, city: 'sao paulo' })
    rerender(shop())
    await waitFor(() => expect(city().value).toBe('São Paulo'))
    expect(screen.queryByText(CONFIRM)).toBeNull()
  })

  test('cidade guardada que não é a do CEP: o CEP a troca, e a tela e o leitor de tela avisam uma vez', async () => {
    route.mockResolvedValue(quoteOk(PAULISTA))
    const { rerender } = render(shop(false))
    saved({ ...DELIVERY, city: 'Campinas' })
    rerender(shop())
    const born = liveRegions()
    expect(screen.queryByText(CONFIRM)).toBeNull()
    await waitFor(() => expect(city().value).toBe('São Paulo'))
    expect(isLocked(city())).toBe(true)
    // a região viva recebe a frase um instante depois de nascer vazia
    const spoken = () =>
      screen.getAllByText(CONFIRM).filter((node) => node.closest('[role="status"]'))
    await waitFor(() => expect(spoken()).toHaveLength(1))
    expect(screen.getAllByText(CONFIRM)).toHaveLength(2)
    // a região já existia vazia desde que o formulário abriu
    expect(born.has(regionOf(CONFIRM)!)).toBe(true)
  })
})

describe('DeliveryForm: o estado pela faixa do CEP, sem a cidade do ViaCEP', () => {
  const STATE = 'Este CEP é do estado de São Paulo (SP). Corrija o estado ou troque o CEP.'
  const stateError = () => document.getElementById(`${uf().id}-error`)

  const open = async () => {
    route.mockResolvedValue(quoteOk(NO_PLACE))
    const view = render(shop())
    fillIdentification()
    typeCep('01310100')
    await revealed()
    change('Rua / Avenida', DELIVERY.street)
    change('Número', DELIVERY.number)
    change('Bairro', DELIVERY.district)
    change('Cidade', 'Manaus')
    return view
  }

  test('UF de outro estado: ao sair do campo, a frase com o estado do CEP, ligada à UF e sem resumo', async () => {
    await open()
    change('UF', 'AM')
    await leave(uf(), () => expect(stateError()?.textContent).toBe(STATE))
    expect(uf().getAttribute('aria-invalid')).toBe('true')
    expect(described(uf())).toContain(STATE)
    expect(summary()).toBeNull()
  })

  test('UF de outro estado: o "Continuar" não passa, e o resumo traz a frase inteira, sem prefixo', async () => {
    await open()
    change('UF', 'AM')
    pick('PAC')
    await submit()
    expect(router.push).not.toHaveBeenCalled()
    expect(checkout.delivery).toBeNull()
    expect(summaryTexts()).toEqual([STATE])
  })

  test('a UF do CEP: passa, com qualquer cidade', async () => {
    await open()
    change('UF', 'SP')
    pick('PAC')
    await submit()
    expect(router.push).toHaveBeenCalledWith('/checkout/pagamento')
    expect(checkout.delivery).toMatchObject({ city: 'Manaus', state: 'SP' })
  })

  test('a frase não cabe na coluna da UF: fica fora do bloco do campo, na largura dos dois', async () => {
    await open()
    change('UF', 'AM')
    await leave(uf(), () => expect(stateError()).not.toBeNull())
    const block = uf().closest('[data-slot="state-field"]')
    expect(block).not.toBeNull()
    expect(block!.contains(stateError())).toBe(false)
  })

  // A frase mora fora do bloco da UF (não cabe nos 90 px): o anúncio do blur tem de sair mesmo assim.
  test('o erro da faixa que entra ao sair da UF é dito ao leitor de tela, uma vez, com o rótulo', async () => {
    await open()
    change('UF', 'AM')
    uf().focus()
    field('Cidade').focus()
    await waitFor(() => expect(stateError()?.textContent).toBe(STATE))
    const said = () =>
      [...document.querySelectorAll('[data-slot="field-error-announcer"]')]
        .map((region) => region.textContent)
        .filter(Boolean)
    await waitFor(() => expect(said()).toEqual([`UF: ${STATE}`]))
  })

  test('consultando outro CEP, a faixa ainda não acusa; respondido sem a cidade, acusa pelo CEP novo', async () => {
    const reply = pending()
    route.mockReturnValueOnce(quoteOk(NO_PLACE)).mockReturnValue(reply.promise)
    render(shop())
    typeCep('01310100')
    await revealed()
    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    change('UF', 'AM')
    fireEvent.blur(uf())
    // o sinal de que a validação rodou: o envio, pedido depois, já pôs o resumo na tela
    await submit()
    await waitFor(() => expect(summary()).not.toBeNull())
    expect(stateError()).toBeNull()
    expect(summaryTexts().filter((text) => text.startsWith('Este CEP'))).toEqual([])
    await reply.resolve(quoteOk(NO_PLACE))
    await settle()
    await leave(uf(), () =>
      expect(stateError()?.textContent).toBe(
        'Este CEP é do estado do Rio de Janeiro (RJ). Corrija o estado ou troque o CEP.',
      ),
    )
  })

  test('o erro da faixa é do CEP: outro CEP o tira, sem virar erro de campo vazio', async () => {
    await open()
    change('UF', 'AM')
    await leave(uf(), () => expect(stateError()).not.toBeNull())
    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    await revealed()
    await settle()
    expect(uf().value).toBe('')
    expect(uf().getAttribute('aria-invalid')).toBeNull()
    expect(described(uf())).toBe('')
  })

  test('sem violações de acessibilidade com o erro da faixa na tela', async () => {
    const { container } = await open()
    change('UF', 'AM')
    await leave(uf(), () => expect(stateError()).not.toBeNull())
    expect(await axeViolations(container)).toEqual([])
  })
})

describe('DeliveryForm: a volta do Pagamento, cada recusa no seu lugar', () => {
  const PLACE = 'Este CEP é de São Paulo — SP. Corrija a cidade e o estado, ou troque o CEP.'
  const STATE = 'Este CEP é do estado de São Paulo (SP). Corrija o estado ou troque o CEP.'
  const GONE = 'Esta forma de envio não está mais disponível para o seu CEP. Escolha outra.'
  const strict = (form: boolean) => <StrictMode>{shop(form)}</StrictMode>

  test('cidade recusada: o foco e a frase no campo Cidade, sem o CEP grande e sem alerta em dobro', async () => {
    const reply = pending()
    route.mockReturnValue(reply.promise)
    const { rerender } = render(strict(false))
    saved({ ...DELIVERY, city: 'Osasco' })
    act(() => checkout.requestFocus({ field: 'city', message: PLACE }))
    rerender(strict(true))
    await waitFor(() => expect(document.activeElement).toBe(city()))
    expect(described(city())).toBe(PLACE)
    expect(city().getAttribute('aria-invalid')).toBe('true')
    expect(cepError()).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(checkout.takeFocusRequest()).toBeNull()

    // sair do campo sem corrigir: a frase fica. O sinal de que a validação rodou: o envio,
    // pedido depois, já pôs o resumo na tela, com ela.
    fireEvent.blur(city())
    await submit()
    await waitFor(() => expect(summaryTexts()).toContain(PLACE))
    expect(described(city())).toBe(PLACE)
    // corrigir e sair: a frase sai
    change('Cidade', 'São Paulo')
    await leave(city(), () => expect(described(city())).toBe(''))
    await reply.resolve(quoteOk(NO_PLACE))
  })

  test('cidade recusada e a resposta do CEP traz a cidade: corrige, trava, tira o erro e avisa, sem mover o foco', async () => {
    const reply = pending()
    route.mockReturnValue(reply.promise)
    const { rerender, container } = render(shop(false))
    saved({ ...DELIVERY, city: 'Osasco' })
    act(() => checkout.requestFocus({ field: 'city', message: PLACE }))
    rerender(shop())
    await waitFor(() => expect(document.activeElement).toBe(city()))
    const focused = document.activeElement
    await reply.resolve(quoteOk(PAULISTA))
    await waitFor(() => expect(isLocked(city())).toBe(true))
    expect(city().value).toBe('São Paulo')
    expect(city().getAttribute('aria-invalid')).toBeNull()
    expect(described(city())).toBe('')
    expect(screen.getAllByText(CONFIRM).length).toBeGreaterThan(0)
    expect(document.activeElement).toBe(focused)
    expect(await axeViolations(container)).toEqual([])
    // o envio não traz o erro de volta
    pick('PAC')
    await submit()
    expect(router.push).toHaveBeenCalledWith('/checkout/pagamento')
  })

  test('UF recusada (sem a cidade do ViaCEP): o foco e a frase na UF; outro CEP tira a recusa sem virar "campo vazio"', async () => {
    route.mockResolvedValue(quoteOk(NO_PLACE))
    const { rerender } = render(shop(false))
    saved({ ...DELIVERY, city: 'Manaus', state: 'AM' })
    act(() => checkout.requestFocus({ field: 'state', message: STATE }))
    rerender(shop())
    await waitFor(() => expect(document.activeElement).toBe(uf()))
    expect(described(uf())).toContain(STATE)
    await settle()
    expect(described(uf())).toContain(STATE)

    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await settle()
    expect(described(uf())).toBe('')
    expect(described(city())).toBe('')
  })

  test('forma de envio recusada: a frase no cartão "Forma de envio", em foco desde antes da cotação', async () => {
    const reply = pending()
    route.mockReturnValue(reply.promise)
    local.setItem('frete', JSON.stringify({ cep: DELIVERY.postalCode, servico: 'pac' }))
    const { rerender, container } = render(strict(false))
    saved()
    act(() => checkout.requestFocus({ field: 'shipping', message: GONE }))
    rerender(strict(true))
    await waitFor(() => expect(document.activeElement?.textContent).toBe(GONE))
    const notice = document.activeElement as HTMLElement
    expect(shippingCard().contains(notice)).toBe(true)
    expect(cepError()).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()

    // a cotação responde com o serviço guardado: nada marcado sozinho, a frase e o foco ficam
    await reply.resolve(quoteOk(BOTH))
    await waitFor(() => expect(radio('PAC')).toBeTruthy())
    expect([radio('PAC').checked, radio('SEDEX').checked]).toEqual([false, false])
    expect(document.activeElement).toBe(notice)
    expect(notice.isConnected).toBe(true)
    expect(await axeViolations(container)).toEqual([])

    // ela escolhe: a frase sai, e o foco que estava nela vai ao rádio marcado
    pick('SEDEX')
    await waitFor(() => expect(screen.queryByText(GONE)).toBeNull())
    expect(document.activeElement).toBe(radio('SEDEX'))
  })

  test('forma de envio recusada e o CEP que ninguém acha: a frase sai e o foco vai ao CEP, com o erro dele', async () => {
    const reply = pending()
    route.mockReturnValue(reply.promise)
    const { rerender } = render(shop(false))
    saved()
    act(() => checkout.requestFocus({ field: 'shipping', message: GONE }))
    rerender(shop())
    await waitFor(() => expect(document.activeElement?.textContent).toBe(GONE))
    await reply.resolve(NOT_FOUND)
    await waitFor(() => expect(document.activeElement).toBe(cepField()))
    expect(screen.queryByText(GONE)).toBeNull()
    expect(cepError()?.textContent).toBe('CEP não encontrado. Confira os números.')
  })

  test('forma de envio recusada e a cotação fora do ar: o aviso do cartão toma o lugar, com o foco que estava na frase', async () => {
    const reply = pending()
    route.mockReturnValue(reply.promise)
    const { rerender } = render(shop(false))
    saved()
    act(() => checkout.requestFocus({ field: 'shipping', message: GONE }))
    rerender(shop())
    await waitFor(() => expect(document.activeElement?.textContent).toBe(GONE))
    await reply.resolve(UNAVAILABLE_REPLY)
    await waitFor(() => expect(screen.queryByText(GONE)).toBeNull())
    expect(shippingCard().contains(document.activeElement)).toBe(true)
    expect(document.activeElement?.textContent).toBe(UNAVAILABLE)
  })

  test('forma de envio recusada e outro CEP: a frase sai já na consulta dele', async () => {
    const reply = pending()
    route.mockResolvedValueOnce(quoteOk(BOTH)).mockReturnValue(reply.promise)
    const { rerender } = render(shop(false))
    saved()
    act(() => checkout.requestFocus({ field: 'shipping', message: GONE }))
    rerender(shop())
    await waitFor(() => expect(radio('PAC')).toBeTruthy())
    expect(screen.getByText(GONE)).toBeTruthy()
    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    expect(screen.queryByText(GONE)).toBeNull()
    await reply.resolve(quoteOk(BOTH))
  })

  // "Alterar", outro CEP sem enviar, "voltar" do navegador e pagar: o servidor recusa o que ela
  // enviou, e a Entrega abre com isso (a frase fala desse endereço), não com o rascunho.
  const draftOtherCep = async (rerender: (ui: ReactNode) => void) => {
    rerender(shop())
    await revealed()
    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    await settle()
    change('Cidade', 'Rio de Janeiro')
    rerender(shop(false))
  }

  test('cidade recusada com um rascunho mais novo, não enviado: a Entrega abre o endereço recusado, com a frase', async () => {
    route.mockResolvedValue(quoteOk(NO_PLACE))
    const { rerender } = render(shop(false))
    saved({ ...DELIVERY, city: 'Osasco' })
    await draftOtherCep(rerender)
    act(() => checkout.requestFocus({ field: 'city', message: PLACE }))
    rerender(shop())
    await waitFor(() => expect(document.activeElement).toBe(city()))
    expect(cepField().value).toBe('01310-100')
    expect(city().value).toBe('Osasco')
    expect(described(city())).toBe(PLACE)
  })

  test('forma de envio recusada com um rascunho mais novo, não enviado: a frase fica, com o foco (nunca no body)', async () => {
    route.mockResolvedValue(quoteOk(BOTH))
    const { rerender } = render(shop(false))
    saved()
    await draftOtherCep(rerender)
    act(() => checkout.requestFocus({ field: 'shipping', message: GONE }))
    rerender(shop())
    await waitFor(() => expect(route).toHaveBeenCalledTimes(3))
    await settle()
    expect(cepField().value).toBe('01310-100')
    expect(document.activeElement?.textContent).toBe(GONE)
  })

  test('o envio válido descarta o pedido de foco que chegou com a Entrega já aberta', async () => {
    route.mockResolvedValue(quoteOk(BOTH))
    render(shop())
    fillValid()
    await waitFor(() => expect(radio('PAC')).toBeTruthy())
    pick('PAC')
    act(() => checkout.requestFocus({ field: 'shipping', message: GONE }))
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/checkout/pagamento'))
    expect(checkout.peekFocusRequest()).toBeNull()
  })

  test('forma de envio recusada e o envio sem escolha: "Escolha uma forma de envio." toma o lugar', async () => {
    route.mockResolvedValue(quoteOk(BOTH))
    const { rerender } = render(shop(false))
    saved()
    act(() => checkout.requestFocus({ field: 'shipping', message: GONE }))
    rerender(shop())
    await waitFor(() => expect(radio('PAC')).toBeTruthy())
    await submit()
    expect(screen.queryByText(GONE)).toBeNull()
    expect(summaryTexts()).toEqual(['Escolha uma forma de envio.'])
  })
})
