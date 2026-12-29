import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { CheckoutStateProvider } from '@/components/Checkout/CheckoutState'
import { DeliveryForm } from '@/components/Checkout/DeliveryForm'
import { DeliveryStep } from '@/components/Checkout/DeliveryStep'
import type { CartLineData } from '@/lib/cart/lines'
import type { QuoteBody } from '@/lib/shipping/contract'

import { axeViolations } from '../helpers/axe'
import { quoteOk, type QuoteReply } from '../helpers/fakeQuoteRoute'
import {
  ACCOUNT_EMAIL,
  BOTH,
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
  expectAddressVisible,
  expectHidden,
  expectVisible,
  field,
  fillIdentification,
  fillValid,
  LINES,
  local,
  NO_PLACE,
  PAC,
  page,
  PAULISTA,
  pending,
  pick,
  placeLine,
  Probe,
  radio,
  revealed,
  route,
  SEDEX,
  settle,
  setupDeliveryTests,
  shippingCard,
  shop,
  skeleton,
  submit,
  submitButton,
  summary,
  summaryTexts,
  liveRegions,
  regionOf,
  saidIn,
  typeCep,
  UNAVAILABLE_REPLY,
  VELA,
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

const NONE: QuoteBody = { local: null, diasPostagem: 1, opcoes: [] }

const WAIT_TEXT = 'Preencha o CEP acima para ver as opções e os prazos.'

const UNAVAILABLE_TEXT = 'Não foi possível calcular o frete agora. Tente de novo em instantes.'

const NO_DELIVERY_TEXT = 'Não entregamos neste CEP pelos Correios.'
const TOO_MANY_TEXT = 'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.'

const CHOOSE_TEXT = 'Escolha uma forma de envio.'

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
  /** O aviso à vista no cartão (a região viva, só do leitor de tela, pode dizer o mesmo texto). */
  const notice = (text: string) =>
    within(shippingCard()).getByText(text, { ignore: '.sr-only' }).closest<HTMLElement>('[id]')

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
    await reply.resolve(quoteOk(BOTH))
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

  // Com o mesmo CEP, vale a última escolha (decisão do dono, 29/12/2026): o envio da Entrega
  // grava a dele no aparelho, então a do carrinho só difere quando é mais nova.
  test('o mesmo CEP no carrinho e no estado: o serviço que o carrinho guardou vence o do estado', async () => {
    local.setItem('frete', JSON.stringify({ cep: DELIVERY.postalCode, servico: 'pac' }))
    route.mockResolvedValue(quoteOk(BOTH))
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
    await waitFor(() => expect(radio('PAC').checked).toBe(true))
    expect(radio('SEDEX').checked).toBe(false)
  })

  test('o carrinho cotou outro CEP: o serviço do estado segue marcado', async () => {
    local.setItem('frete', JSON.stringify({ cep: '20040020', servico: 'pac' }))
    route.mockResolvedValue(quoteOk(BOTH))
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

  test.each([
    ['o mesmo CEP no carrinho: a escolha passa a ser a do aparelho', DELIVERY.postalCode, 'sedex'],
    ['outro CEP no carrinho: o que ele guardou fica', '20040020', 'pac'],
  ])('envio válido com %s', async (_, cartCep, kept) => {
    local.setItem('frete', JSON.stringify({ cep: cartCep, servico: 'pac', account: 9 }))
    route.mockResolvedValue(quoteOk(BOTH))
    render(shop())
    fillValid()
    await waitFor(() => radio('SEDEX'))
    pick('SEDEX')
    await submit()
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/checkout/pagamento'))
    expect(JSON.parse(local.getItem('frete')!)).toEqual({
      cep: cartCep,
      servico: kept,
      account: 9,
    })
  })

  test('o serviço do estado marca uma vez só: o estado mudando depois não desfaz a escolha do cliente', async () => {
    route.mockResolvedValue(quoteOk(BOTH))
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

  test('F5: o serviço guardado no sessionStorage só chega depois de hidratar, e é o marcado (o carrinho cotou outro CEP)', async () => {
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
    route.mockResolvedValue(quoteOk(BOTH))
    render(shop())
    await waitFor(() => expect(radio('SEDEX').checked).toBe(true))
    expect(radio('PAC').checked).toBe(false)
  })

  test('serviço guardado fora da cotação: nenhum marcado', async () => {
    local.setItem('frete', JSON.stringify({ cep: DELIVERY.postalCode, servico: 'sedex' }))
    route.mockResolvedValue(quoteOk(NO_PLACE))
    render(shop())
    await waitFor(() => expect(within(shippingCard()).getAllByRole('radio')).toHaveLength(1))
    expect(checkedRadios()).toEqual([])
  })

  test('troca de CEP: a escolha que continua na cotação fica, a que some cai', async () => {
    route
      .mockResolvedValueOnce(quoteOk(BOTH))
      .mockResolvedValueOnce(quoteOk(BOTH))
      .mockResolvedValueOnce(quoteOk(NO_PLACE))
      .mockResolvedValueOnce(quoteOk(BOTH))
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

  test('o aviso sem cotação some com o foco nele (os itens mudaram e a recotação trouxe opções): o foco vai ao "Continuar", nunca ao body', async () => {
    route.mockResolvedValueOnce(UNAVAILABLE_REPLY).mockResolvedValueOnce(quoteOk(BOTH))
    const { rerender } = render(shop())
    fillIdentification()
    typeCep('01310100')
    await within(shippingCard()).findByRole('button', { name: 'Tentar de novo' })
    await submit()
    expect(document.activeElement).toBe(notice(UNAVAILABLE_TEXT))
    await changeItems(() => rerender(page(true, [{ ...VELA, quantity: 3 }])))
    await waitFor(() => radio('PAC'))
    expect(document.activeElement).toBe(submitButton())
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
    route.mockResolvedValue(quoteOk(BOTH))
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
    await again.resolve(quoteOk(BOTH))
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
    ['com opções: o 1º rádio', quoteOk(BOTH), () => radio('PAC')],
    [
      'a rota fora de novo: o botão',
      UNAVAILABLE_REPLY,
      () => within(shippingCard()).getByRole('button', { name: 'Tentar de novo' }),
    ],
    [
      'não entregamos: o botão, que fica',
      quoteOk(NONE),
      () => within(shippingCard()).getByRole('button', { name: 'Tentar de novo' }),
    ],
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
    await again.resolve(quoteOk(BOTH))
    await waitFor(() => expect(radio('SEDEX').checked).toBe(true))
    expect(document.activeElement).toBe(radio('SEDEX'))
  })

  test('a resposta do "Tentar de novo" com o cliente já em outro campo: o foco fica nele (WCAG 3.2.2)', async () => {
    const { again } = await retryWithFocus()
    const name = field('Nome completo')
    name.focus()
    await again.resolve(quoteOk(BOTH))
    await waitFor(() => radio('PAC'))
    expect(document.activeElement).toBe(name)
  })

  test.each([
    ['a rota fora', UNAVAILABLE_REPLY, UNAVAILABLE_TEXT],
    ['não entregamos', quoteOk(NONE), NO_DELIVERY_TEXT],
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
      route.mockResolvedValue(quoteOk(BOTH))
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

  // O Melhor Envio às vezes recusa os serviços por alguns minutos: a tela não sabe se é o CEP.
  test('não entregamos no CEP: o aviso, o "Continuar" travado com ele e "Tentar de novo", que cota de novo', async () => {
    const again = pending()
    route.mockResolvedValueOnce(quoteOk(NONE)).mockReturnValueOnce(again.promise)
    render(shop())
    typeCep('01310100')
    await waitFor(() => expect(submitButton().getAttribute('aria-disabled')).toBe('true'))
    expect(submitReason()).toEqual([NO_DELIVERY_TEXT])
    expectVisible(document.getElementById(submitButton().getAttribute('aria-describedby')!))
    expect(within(shippingCard()).queryAllByRole('radio')).toEqual([])
    const button = within(shippingCard()).getByRole('button', { name: 'Tentar de novo' })
    button.focus()
    fireEvent.click(button)
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    // durante a consulta, a frase que estava na tela e o botão ficam, com o foco
    expect(notice(NO_DELIVERY_TEXT)).not.toBeNull()
    expect(document.activeElement).toBe(button)
    await again.resolve(quoteOk(BOTH))
    await waitFor(() => expect(document.activeElement).toBe(radio('PAC')))
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
  })

  // P-2055: a mesma frase na tela e no leitor de tela (a regra é a do carrinho, `unavailableOf`).
  test('muitas cotações seguidas (429): a frase do limite no cartão, no motivo do "Continuar" e no leitor de tela', async () => {
    const again = pending()
    route
      .mockResolvedValueOnce({ status: 429, body: { erro: 'limite' } })
      .mockReturnValueOnce(again.promise)
    render(shop())
    typeCep('01310100')
    await waitFor(() => expect(submitButton().getAttribute('aria-disabled')).toBe('true'))
    expect(submitReason()).toEqual([TOO_MANY_TEXT])
    expect(announcement()).toBe(TOO_MANY_TEXT)
    expect(within(shippingCard()).queryByText(UNAVAILABLE_TEXT)).toBeNull()
    // tentando de novo, a frase que estava na tela fica até a resposta
    fireEvent.click(within(shippingCard()).getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    expect(notice(TOO_MANY_TEXT)).not.toBeNull()
    await again.resolve(quoteOk(BOTH))
    await waitFor(() => radio('PAC'))
  })

  // A aba aberta durante uma atualização da loja pode receber um formato que não conhece.
  test('resposta 200 com opção que a tela não conhece: ela sai e a válida fica; nenhuma válida, "agora não" com "Tentar de novo"', async () => {
    const [pac] = NO_PLACE.opcoes
    route
      .mockResolvedValueOnce(
        quoteOk({ ...NO_PLACE, opcoes: [{ ...pac!, servico: 'jadlog' as 'pac' }, pac!] }),
      )
      .mockResolvedValueOnce({ status: 200, body: { local: null, diasPostagem: 1, opcoes: [{}] } })
    render(shop())
    typeCep('01310100')
    await waitFor(() => radio('PAC'))
    expect(within(shippingCard()).getAllByRole('radio')).toHaveLength(1)
    fireEvent.click(changeCepButton())
    typeCep('20010000')
    await within(shippingCard()).findByRole('button', { name: 'Tentar de novo' })
    expect(submitReason()).toEqual([UNAVAILABLE_TEXT])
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
      await waitFor(() => expect(saidIn(shippingCard())).toEqual(['Carregando…']))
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
    route.mockReturnValue(new Promise<QuoteReply>(() => {}))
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
    route.mockResolvedValue(quoteOk(BOTH))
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
    expect(group.getAttribute('aria-invalid')).toBe('true')
    // quem anuncia é o resumo (com o foco)
    expect(card.querySelector('[role="alert"]')).toBeNull()
    fireEvent.click(within(summary()!).getByRole('link', { name: CHOOSE_TEXT }))
    expect(document.activeElement).toBe(radio('PAC'))
  })

  test('escolher uma opção tira o erro do cartão e do resumo', async () => {
    route.mockResolvedValue(quoteOk(BOTH))
    render(shop())
    fillValid()
    await waitFor(() => radio('PAC'))
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual([CHOOSE_TEXT]))
    pick('SEDEX')
    expect(within(shippingCard()).queryByText(CHOOSE_TEXT)).toBeNull()
    expect(summary()).toBeNull()
    const group = within(shippingCard()).getByRole('radiogroup')
    expect(group.getAttribute('aria-describedby')).toBeNull()
    expect(group.getAttribute('aria-invalid')).toBeNull()
  })

  test('envio sem escolha e com outros erros: o erro da escolha vem depois dos campos do endereço', async () => {
    route.mockResolvedValue(quoteOk(BOTH))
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

  test('envio válido: grava o serviço e o preço da opção marcada na tela (o da recotação) e vai ao Pagamento', async () => {
    const pricier: QuoteBody = { ...BOTH, opcoes: [PAC, { ...SEDEX, precoCentavos: 3990 }] }
    route.mockResolvedValueOnce(quoteOk(BOTH)).mockResolvedValueOnce(quoteOk(pricier))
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
      .mockResolvedValueOnce(quoteOk(BOTH))
      .mockResolvedValueOnce(quoteOk(pricier))
      .mockResolvedValueOnce(quoteOk(NO_PLACE))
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

  describe('a opção marcada some numa recotação do mesmo CEP', () => {
    const CHOOSE_AGAIN = 'Escolha uma opção de entrega.'
    const chooseAgain = () => screen.queryAllByText(CHOOSE_AGAIN)
    const tree = (lines: CartLineData[]) => (
      <CheckoutStateProvider>
        <Probe />
        <DeliveryForm lines={lines} />
      </CheckoutStateProvider>
    )
    /** O SEDEX marcado e, na recotação pelos itens, só o PAC. */
    async function dropSedex() {
      route.mockResolvedValueOnce(quoteOk(BOTH)).mockResolvedValue(quoteOk(NO_PLACE))
      const view = render(tree(LINES))
      typeCep('01310100')
      await waitFor(() => radio('SEDEX'))
      pick('SEDEX')
      expect(chooseAgain()).toEqual([])
      const born = liveRegions()
      // No relógio de verdade (400 ms): o anúncio entra na região viva por um `setTimeout`, que
      // um relógio falso desligado no meio levaria junto.
      view.rerender(tree([{ ...VELA, quantity: 3 }]))
      await waitFor(() => expect(route).toHaveBeenCalledTimes(2), { timeout: 2000 })
      await waitFor(() => expect(screen.queryByRole('radio', { name: /SEDEX/ })).toBeNull())
      return { ...view, born }
    }

    test('o aviso de escolher de novo, no cartão e dito ao leitor; sai quando ela escolhe', async () => {
      const { born } = await dropSedex()
      await waitFor(() => expect(chooseAgain()).toHaveLength(2))
      // a região já existia vazia: o leitor anuncia mudança, não o que nasce junto
      expect(born.has(regionOf(CHOOSE_AGAIN)!)).toBe(true)
      const shown = chooseAgain().find((element) => !element.closest('[role="status"]'))!
      expectVisible(shown)
      expect(shippingCard().contains(shown)).toBe(true)
      expect(chooseAgain().filter((element) => element.closest('[role="status"]'))).toHaveLength(1)
      expect(checkedRadios()).toEqual([])
      pick('PAC')
      expect(chooseAgain()).toEqual([])
    })

    test('o rádio marcado some com o foco nele: o foco vai ao 1º rádio que ficou, nunca ao body', async () => {
      route.mockResolvedValueOnce(quoteOk(BOTH)).mockResolvedValue(quoteOk(NO_PLACE))
      const view = render(tree(LINES))
      typeCep('01310100')
      await waitFor(() => radio('SEDEX'))
      pick('SEDEX')
      radio('SEDEX').focus()
      view.rerender(tree([{ ...VELA, quantity: 3 }]))
      await waitFor(() => expect(screen.queryByRole('radio', { name: /SEDEX/ })).toBeNull(), {
        timeout: 2000,
      })
      expect(document.activeElement).toBe(radio('PAC'))
      expect(radio('PAC').checked).toBe(false)
    })

    test('o envio sem escolha: fica só o erro da escolha, uma mensagem por vez', async () => {
      await dropSedex()
      await waitFor(() => expect(chooseAgain()).toHaveLength(2))
      await submit()
      await waitFor(() => expect(summary()).not.toBeNull())
      expect(chooseAgain()).toEqual([])
      expect(within(shippingCard()).getByText('Escolha uma forma de envio.')).toBeTruthy()
    })

    test('outro CEP em que a opção não existe: sem o aviso (a escolha era do CEP anterior)', async () => {
      route.mockResolvedValueOnce(quoteOk(BOTH)).mockResolvedValue(quoteOk(NO_PLACE))
      render(shop())
      typeCep('01310100')
      await waitFor(() => radio('SEDEX'))
      pick('SEDEX')
      fireEvent.click(changeCepButton())
      typeCep('09010000')
      await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(screen.queryByRole('radio', { name: /SEDEX/ })).toBeNull())
      await settle()
      expect(chooseAgain()).toEqual([])
    })

    test('a opção guardada que não vem na 1ª cotação: sem o aviso (ela não a viu marcada nesta tela)', async () => {
      local.setItem('frete', JSON.stringify({ cep: DELIVERY.postalCode, servico: 'sedex' }))
      route.mockResolvedValue(quoteOk(NO_PLACE))
      render(shop())
      await waitFor(() => radio('PAC'))
      await settle()
      expect(chooseAgain()).toEqual([])
    })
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

  test('onStaleItems sem resposta (a internet travou): em 10 s a tela desiste da releitura e mostra o aviso com "Tentar de novo"', async () => {
    const onStaleItems = vi.fn(() => new Promise<void>(() => {}))
    route.mockResolvedValue({ status: 400, body: { erro: 'itens' } })
    vi.useFakeTimers()
    try {
      render(
        <CheckoutStateProvider>
          <DeliveryForm lines={LINES} onStaleItems={onStaleItems} />
        </CheckoutStateProvider>,
      )
      typeCep('01310100')
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(onStaleItems).toHaveBeenCalledOnce()
      await act(() => vi.advanceTimersByTimeAsync(9_999))
      expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
      await act(() => vi.advanceTimersByTimeAsync(1))
      await act(async () => {})
      within(shippingCard()).getByRole('button', { name: 'Tentar de novo' })
      expect(submitReason()).toEqual([UNAVAILABLE_TEXT])
    } finally {
      vi.useRealTimers()
    }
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
    await again.resolve(quoteOk(BOTH))
    await waitFor(() => expect(calls()).toEqual([false, true, false, true, false]))
  })

  test('axe sem violações: opções com o erro da escolha e sem cotação', async () => {
    route.mockResolvedValueOnce(quoteOk(BOTH)).mockResolvedValueOnce(UNAVAILABLE_REPLY)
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
  const NOT_FOUND: QuoteReply = { status: 404, body: { erro: 'naoEncontrado' } }
  const NAME_TEXT = 'Digite seu nome e sobrenome.'
  const chooseError = () => within(shippingCard()).queryByText(CHOOSE_TEXT)

  /** "Alterar": tudo salvo (com o PAC, ou sem frete) e o formulário aberto com a cotação ainda em curso. */
  async function openSavedWhileQuoting({ service = true, delivery = DELIVERY } = {}) {
    const reply = pending()
    route.mockReturnValue(reply.promise)
    const { rerender } = render(shop(false))
    act(() =>
      checkout.save({
        email: EMAIL,
        contact: CONTACT,
        cpf: CPF,
        delivery,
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
  /** "Alterar" com tudo salvo, menos o frete: as opções na tela, nenhuma marcada. */
  async function openSavedWithOptions() {
    route.mockResolvedValueOnce(quoteOk(BOTH))
    const { rerender } = render(shop(false))
    act(() => checkout.save({ email: EMAIL, contact: CONTACT, cpf: CPF, delivery: DELIVERY }))
    rerender(shop())
    await waitFor(() => radio('PAC'))
  }
  /**
   * O envio acusou a escolha e ela trocou o CEP: a consulta do CEP novo fica em curso, com o
   * erro da escolha ainda à vista e sem opções na tela.
   */
  async function chooseErrorWhileQuoting() {
    await openSavedWithOptions()
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual([CHOOSE_TEXT]))
    const reply = pending()
    route.mockReturnValue(reply.promise)
    fireEvent.click(changeCepButton())
    typeCep('20040002')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    expect(summaryTexts()).toEqual([CHOOSE_TEXT])
    return reply
  }
  /** Segue o link do resumo sem opções na tela: o foco fica no erro da escolha, no cartão. */
  async function focusChooseError() {
    const reply = await chooseErrorWhileQuoting()
    fireEvent.click(within(summary()!).getByRole('link', { name: CHOOSE_TEXT }))
    const error = chooseError()!.closest<HTMLElement>('[id]')!
    expect(document.activeElement).toBe(error)
    return { reply, error }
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
    route.mockResolvedValue(quoteOk(NO_PLACE))
    const { rerender } = render(page(true, []))
    typeCep(DELIVERY.postalCode)
    rerender(page(true, LINES))
    await waitFor(() => radio('PAC'))
    expectHidden(cepField())
    expectVisible(placeLine())
    expectAddressVisible()
  })

  test('a recotação do mesmo CEP é recusada com o foco em "Trocar CEP": o foco vai ao CEP, que volta com o erro', async () => {
    route.mockResolvedValueOnce(quoteOk(PAULISTA)).mockResolvedValue(NOT_FOUND)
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

  describe('"Continuar" com a cotação ainda rodando: o envio espera, sem acusar a escolha', () => {
    // pelo tipo: ocupado, o botão diz "Enviando…" no lugar do nome
    const busy = () => document.querySelector('button[type="submit"]')!.getAttribute('aria-busy')

    test('a cotação chega com o serviço marcado: o envio sai sozinho e vai ao Pagamento', async () => {
      const reply = await openSavedWhileQuoting()
      await submit()
      await settle()
      expect(summary()).toBeNull()
      expect(chooseError()).toBeNull()
      expect(busy()).toBe('true')
      expect(router.push).not.toHaveBeenCalled()
      await reply.resolve(quoteOk(BOTH))
      await waitFor(() =>
        expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/pagamento'),
      )
      expect(checkout.shipping).toMatchObject({ service: 'pac', seenCents: 1890 })
    })

    test('a cotação chega sem serviço marcado: aí o envio acusa a escolha, no resumo, com o foco', async () => {
      const reply = await openSavedWhileQuoting({ service: false })
      await submit()
      await settle()
      expect(summary()).toBeNull()
      expect(busy()).toBe('true')
      await reply.resolve(quoteOk(BOTH))
      await waitFor(() => expect(summaryTexts()).toEqual([CHOOSE_TEXT]))
      expect(document.activeElement).toBe(summary())
      expect(busy()).toBeNull()
      expect(router.push).not.toHaveBeenCalled()
    })

    test('a rota recusa o CEP: o envio responde no resumo, com o erro do CEP', async () => {
      const reply = await openSavedWhileQuoting()
      await submit()
      await settle()
      expect(summary()).toBeNull()
      await reply.resolve(NOT_FOUND)
      await waitFor(() =>
        expect(summaryTexts()).toEqual(['CEP não encontrado. Confira os números.']),
      )
      expect(document.activeElement).toBe(summary())
      expectVisible(cepField())
      expect(router.push).not.toHaveBeenCalled()
    })

    test('a cotação falha: o foco vai ao aviso do cartão, com "Tentar de novo"', async () => {
      const reply = await openSavedWhileQuoting()
      await submit()
      await settle()
      await reply.resolve(UNAVAILABLE_REPLY)
      const notice = await within(shippingCard()).findByText(UNAVAILABLE_TEXT, {
        ignore: '.sr-only',
      })
      await waitFor(() => expect(document.activeElement).toBe(notice.closest('[id]')))
      expect(summary()).toBeNull()
      expect(router.push).not.toHaveBeenCalled()
    })

    test('ela mexe num campo durante a espera: a espera acaba, e a cotação que chega não envia nada', async () => {
      const reply = await openSavedWhileQuoting()
      await submit()
      await settle()
      expect(busy()).toBe('true')
      change('Complemento (opcional)', 'Apto 2')
      await settle()
      expect(busy()).toBeNull()
      await reply.resolve(quoteOk(BOTH))
      await waitFor(() => expect(radio('PAC').checked).toBe(true))
      await settle()
      expect(summary()).toBeNull()
      expect(router.push).not.toHaveBeenCalled()
    })

    test('a espera é dita ao leitor de tela, e a região esvazia quando ela acaba', async () => {
      const reply = await openSavedWhileQuoting({ service: false })
      await submit()
      await settle()
      expect(busy()).toBe('true')
      expect(saidIn()).toContain('Enviando…')
      await reply.resolve(quoteOk(BOTH))
      await waitFor(() => expect(busy()).toBeNull())
      await settle()
      expect(saidIn()).not.toContain('Enviando…')
    })

    // O envio que sai sozinho não é um gesto dela depois do aviso: o aviso fica, e ela confirma.
    test('a cotação troca a cidade que ela tinha: o aviso de conferir o endereço fica, e o envio não sai sozinho', async () => {
      const reply = await openSavedWhileQuoting({ delivery: { ...DELIVERY, city: 'Campinas' } })
      await submit()
      await settle()
      expect(busy()).toBe('true')
      await reply.resolve(quoteOk({ ...BOTH, local: PAULISTA.local }))
      await waitFor(() => expect(busy()).toBeNull())
      await settle()
      expect(saidIn()).toContain('Confira o endereço antes de continuar.')
      expect(router.push).not.toHaveBeenCalled()
      expect(field('Cidade').value).toBe('São Paulo')
      // o envio seguinte é dela: vai ao Pagamento
      await submit()
      await waitFor(() =>
        expect(router.push).toHaveBeenCalledExactlyOnceWith('/checkout/pagamento'),
      )
    })

    test('"Trocar CEP" durante a espera a encerra: a cotação que chega não envia nem traz o endereço de volta', async () => {
      const reply = await openSavedWhileQuoting()
      await submit()
      await settle()
      expect(busy()).toBe('true')
      fireEvent.click(changeCepButton())
      await settle()
      expect(busy()).toBeNull()
      expectVisible(cepField())
      await reply.resolve(quoteOk(BOTH))
      await settle()
      expect(router.push).not.toHaveBeenCalled()
      expectVisible(cepField())
      expect(summary()).toBeNull()
    })

    test('com erro em outro campo: o resumo sai na hora, sem a escolha e sem espera', async () => {
      await openSavedWhileQuoting()
      change('Nome completo', '')
      await submit()
      await waitFor(() => expect(summaryTexts()).toEqual([NAME_TEXT]))
      expect(chooseError()).toBeNull()
      expect(busy()).toBeNull()
    })
  })

  test('o erro da escolha sem opções na tela (ela trocou o CEP depois do envio): o link do resumo leva ao erro no cartão', async () => {
    await chooseErrorWhileQuoting()
    const link = within(summary()!).getByRole('link', { name: CHOOSE_TEXT })
    // cancelado: o foco foi movido pela loja
    expect(fireEvent.click(link)).toBe(false)
    const error = chooseError()!.closest('[id]')
    expect(document.activeElement).toBe(error)
    expect(link.getAttribute('href')).toBe(`#${error!.id}`)
  })

  test('ela marca a opção com o ponteiro e o resumo some com o foco nele: o foco vai ao rádio marcado', async () => {
    await openSavedWithOptions()
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    pick('PAC')
    await waitFor(() => expect(summary()).toBeNull())
    expect(document.activeElement).toBe(radio('PAC'))
  })

  test('o resumo some com o foco em outro lugar: o foco fica onde está (WCAG 3.2.2)', async () => {
    await openSavedWithOptions()
    await submit()
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    const name = field('Nome completo')
    name.focus()
    pick('PAC')
    await waitFor(() => expect(summary()).toBeNull())
    expect(document.activeElement).toBe(name)
  })

  test('o erro da escolha some com o foco nele (ela marca a opção com o ponteiro): o foco vai ao rádio marcado', async () => {
    const { reply } = await focusChooseError()
    await reply.resolve(quoteOk(BOTH))
    await waitFor(() => radio('PAC'))
    pick('PAC')
    await waitFor(() => expect(chooseError()).toBeNull())
    expect(document.activeElement).toBe(radio('PAC'))
  })

  test('o erro da escolha fica (a cotação chega sem serviço marcado) com o foco nele: segue focável', async () => {
    const { reply, error } = await focusChooseError()
    await reply.resolve(quoteOk(BOTH))
    await waitFor(() => radio('PAC'))
    expect(chooseError()!.closest('[id]')).toBe(error)
    expect(error.getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(error)
    // com rádios na tela, o link do resumo volta a levar ao 1º
    fireEvent.click(within(summary()!).getByRole('link', { name: CHOOSE_TEXT }))
    expect(document.activeElement).toBe(radio('PAC'))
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
    await openSavedWithOptions()
    change('Nome completo', '')
    await submit()
    await waitFor(() => expect(summaryTexts()).toEqual([NAME_TEXT, CHOOSE_TEXT]))
    within(summary()!).getByRole('link', { name: CHOOSE_TEXT }).focus()
    // ela marca a opção com o ponteiro: o link da escolha sai do resumo, que fica
    pick('PAC')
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
    const reply = await chooseErrorWhileQuoting()
    const link = within(summary()!).getByRole('link', { name: CHOOSE_TEXT })
    link.focus()
    await reply.resolve(quoteOk(BOTH))
    await waitFor(() => radio('PAC'))
    expect(link.isConnected).toBe(true)
    expect(document.activeElement).toBe(link)
    expect(link.getAttribute('href')).toBe(`#${radio('PAC').id}`)
  })

  test('trocar o CEP depois de um envio com outro erro: o erro da escolha não aparece durante a consulta (havia escolha no envio)', async () => {
    route.mockResolvedValueOnce(quoteOk(BOTH))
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
    await reply.resolve(quoteOk(BOTH))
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
    await reply.resolve(quoteOk(BOTH))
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
 * Rodada 11B: o que o leitor de tela ouve na tela de verdade (a `DeliveryStep` com o
 * formulário e o resumo; só a guarda é falsa). Um anúncio certo em cada momento.
 */
describe('Entrega: anúncios ao leitor de tela (rodada 11B)', () => {
  // A tela só mostra o formulário com a conta (D-0036).
  beforeEach(() => {
    auth.user = { id: 9, email: ACCOUNT_EMAIL }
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
    route.mockResolvedValueOnce(quoteOk(BOTH)).mockReturnValueOnce(saoPaulo.promise)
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
    await saoPaulo.resolve(quoteOk(pricier))
    await waitFor(() => within(orderSummary).getByText(/Correios SEDEX/))
    await settle()
    expect(heard).toHaveLength(1)
    expect(heard[0]).toMatch(/^Total: R\$\s99,90$/)
  })

  test('trocar o CEP com o SEDEX marcado e o mesmo preço no CEP novo: nada é anunciado', async () => {
    guard.lines = LINES
    route.mockResolvedValue(quoteOk(BOTH))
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
    expect(saidIn(shippingCard())).toEqual([])

    // com o endereço na resposta: sem ele, o aviso de preencher à mão também é dito
    await first.resolve(quoteOk({ ...BOTH, local: PAULISTA.local }))
    await waitFor(() => expect(radio('SEDEX').checked).toBe(true))
    await settle()
    expect(heard).toEqual(['Carregando…'])

    // o cliente troca o CEP: a espera é dele, e é dita
    fireEvent.click(changeCepButton())
    typeCep('20040020')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    expectVisible(optionsSkeleton())
    await waitFor(() => expect(heard).toEqual(['Carregando…', 'Carregando…']))
    expect(saidIn(shippingCard())).toEqual(['Carregando…'])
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
    expect(saidIn(shippingCard())).toEqual(['Carregando…'])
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
    // o frete fora também não trouxe o endereço: o aviso de preencher à mão é dito antes
    await waitFor(() =>
      expect(heard).toEqual([
        'Não conseguimos buscar o endereço deste CEP. Confira os números e preencha os campos abaixo.',
        'Carregando…',
      ]),
    )
  })
})
