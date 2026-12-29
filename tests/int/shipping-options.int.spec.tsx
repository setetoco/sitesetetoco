import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { NO_DELIVERY, UNAVAILABLE } from '@/lib/shipping/messages'
import { ShippingOptions } from '@/components/Shipping/ShippingOptions'
import {
  useShippingQuoteFor,
  type ShippingQuoteView,
} from '@/components/Shipping/useShippingQuoteFor'
import type { CartLineData } from '@/lib/cart/lines'
import { formatBRL } from '@/lib/locale'
import type { QuoteBody } from '@/lib/shipping/contract'
import type { ShippingServiceKey } from '@/lib/shipping/services'
import { fakeQuoteRoute, quoteOk, type QuoteReply } from '../helpers/fakeQuoteRoute'
import { settle } from '../helpers/settle'

/**
 * Etapa 11, tarefa 13A: a escolha do frete sai do carrinho para a Entrega
 * reaproveitar. `ShippingOptions` são as opções que o "Calcular entrega" mostra
 * abaixo do campo; `useShippingQuoteFor` é o núcleo da cotação com o CEP vindo de
 * fora e sem `localStorage` (quem guarda é a casca do carrinho). O carrinho segue
 * provado por `shipping-calculator.int.spec.tsx`.
 */

const PAC = {
  servico: 'pac',
  transportadora: 'Correios',
  nome: 'PAC',
  precoCentavos: 1890,
  prazoMin: 6,
  prazoMax: 9,
  chegaAte: '2026-11-26',
} as const
const SEDEX = {
  servico: 'sedex',
  transportadora: 'Correios',
  nome: 'SEDEX',
  precoCentavos: 2990,
  prazoMin: 2,
  prazoMax: 3,
  chegaAte: '2026-11-18',
} as const
const SANTO_ANDRE: QuoteBody = {
  local: { cidade: 'Santo André', uf: 'SP' },
  diasPostagem: 1,
  opcoes: [PAC, SEDEX],
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ShippingOptions', () => {
  const ready = (body: QuoteBody = SANTO_ANDRE): ShippingQuoteView => ({
    status: 'ready',
    cep: '09010000',
    body,
  })
  const announcer = () => document.querySelector('[data-slot="shipping-announcer"]')!
  const show = (
    view: ShippingQuoteView,
    servico: ShippingServiceKey | null = null,
    choose = vi.fn(),
  ) => {
    render(<ShippingOptions view={view} servico={servico} choose={choose} />)
    return choose
  }

  test('um grupo de rádio "Opções de entrega" com o nome completo de cada opção', () => {
    show(ready())
    const group = screen.getByRole('radiogroup', { name: 'Opções de entrega' })
    expect(
      within(group)
        .getAllByRole('radio')
        .map((radio) => radio.getAttribute('aria-label')),
    ).toEqual([
      `Correios PAC, 6 a 9 dias úteis, ${formatBRL(1890)}`,
      `Correios SEDEX, 2 a 3 dias úteis, ${formatBRL(2990)}`,
    ])
  })

  test('o cartão mostra o prazo, "chega até" no dia de São Paulo e o preço; a descrição soma as etiquetas', () => {
    show(ready())
    const sedex = screen.getAllByRole('radio')[1]!
    const card = sedex.closest('label')!
    expect(card.querySelector('[data-line="prazo"]')!.textContent).toBe('2 a 3 dias úteis')
    expect(card.textContent).toContain('chega até qua., 18 de nov.')
    expect(card.textContent).toContain(formatBRL(2990))
    expect(document.getElementById(sedex.getAttribute('aria-describedby')!)!.textContent).toBe(
      'chega até qua., 18 de nov., Mais rápido',
    )
  })

  test('mínimo igual ao máximo: "3 dias úteis"; um dia: "1 dia útil"', () => {
    show(
      ready({
        ...SANTO_ANDRE,
        opcoes: [
          { ...PAC, prazoMin: 3, prazoMax: 3 },
          { ...SEDEX, prazoMin: 1, prazoMax: 1 },
        ],
      }),
    )
    expect(
      [...document.querySelectorAll('[data-line="prazo"]')].map((line) => line.textContent),
    ).toEqual(['3 dias úteis', '1 dia útil'])
  })

  test('"Econômico" na mais barata e "Mais rápido" na mais rápida; com uma opção só, nenhuma', () => {
    show(ready())
    const [pac, sedex] = screen
      .getAllByRole('radio')
      .map((radio) => radio.closest('label')!.textContent)
    expect(pac).toContain('Econômico')
    expect(pac).not.toContain('Mais rápido')
    expect(sedex).toContain('Mais rápido')
    expect(sedex).not.toContain('Econômico')
    cleanup()
    show(ready({ ...SANTO_ANDRE, opcoes: [SEDEX] }))
    const only = screen.getByRole('radio').closest('label')!.textContent
    expect(only).not.toContain('Econômico')
    expect(only).not.toContain('Mais rápido')
  })

  // Empate não ganha selo: "Econômico" em duas opções do mesmo preço não ajuda a escolher.
  // Cada caso muda só o PAC (R$ 18,90, de 6 a 9 dias); o SEDEX fica (R$ 29,90, de 2 a 3 dias).
  type Terms = { precoCentavos?: number; prazoMin?: number; prazoMax?: number }
  test.each<[string, Terms, string[], string[]]>([
    ['mesmo preço', { precoCentavos: 2990 }, [], ['Mais rápido']],
    ['mesmo prazo', { prazoMin: 2, prazoMax: 3 }, ['Econômico'], []],
    ['mesmo preço e mesmo prazo', { precoCentavos: 2990, prazoMin: 2, prazoMax: 3 }, [], []],
    // o prazo máximo empata e o mínimo decide
    ['mesmo prazo máximo, mínimo menor no SEDEX', { prazoMax: 3 }, ['Econômico'], ['Mais rápido']],
    [
      'a mais barata também é a mais rápida',
      { prazoMin: 1, prazoMax: 2 },
      ['Econômico', 'Mais rápido'],
      [],
    ],
  ])('selos com %s', (_, pac, pacTags, sedexTags) => {
    show(ready({ ...SANTO_ANDRE, opcoes: [{ ...PAC, ...pac }, SEDEX] }))
    const tagsIn = (label: string | null) =>
      ['Econômico', 'Mais rápido'].filter((tag) => label?.includes(tag))
    const [pacLabel, sedexLabel] = screen
      .getAllByRole('radio')
      .map((radio) => radio.closest('label')!.textContent)
    expect(tagsIn(pacLabel ?? null)).toEqual(pacTags)
    expect(tagsIn(sedexLabel ?? null)).toEqual(sedexTags)
  })

  test('nenhuma marcada sem escolha; `servico` marca a dela; escolher outra chama `choose` com o serviço', () => {
    show(ready())
    expect(screen.getAllByRole('radio').some((radio) => (radio as HTMLInputElement).checked)).toBe(
      false,
    )
    cleanup()
    const choose = show(ready(), 'sedex')
    const [pac, sedex] = screen.getAllByRole('radio') as HTMLInputElement[]
    expect(sedex!.checked).toBe(true)
    expect(pac!.checked).toBe(false)
    fireEvent.click(pac!)
    expect(choose).toHaveBeenCalledWith('pac')
  })

  test('a dica com os dias para postar; 0 dia → sem dica', () => {
    show(ready())
    expect(screen.getByText('Prazo já inclui 1 dia útil para postarmos.')).toBeTruthy()
    cleanup()
    show(ready({ ...SANTO_ANDRE, diasPostagem: 0 }))
    expect(document.querySelector('[data-slot="shipping-note"]')).toBeNull()
  })

  test('calculando: esqueleto escondido do leitor, com 2 cartões falsos e "Carregando…" uma vez; sem rádios', async () => {
    show({ status: 'loading', cep: '09010000' })
    const skeleton = document.querySelector('[data-slot="shipping-skeleton"]')!
    expect(skeleton.getAttribute('aria-hidden')).toBe('true')
    expect(skeleton.querySelectorAll('[data-slot="shipping-option-skeleton"]')).toHaveLength(2)
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Carregando…'))
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
  })

  // Rodada 11B: a Entrega abre com o esqueleto da página, que já disse "Carregando…".
  test('calculando com `silentLoading`: o mesmo esqueleto, sem o anúncio (quem usa a peça já anunciou)', async () => {
    render(
      <ShippingOptions
        view={{ status: 'loading', cep: '09010000' }}
        servico={null}
        choose={vi.fn()}
        silentLoading
      />,
    )
    const skeleton = document.querySelector('[data-slot="shipping-skeleton"]')!
    expect(skeleton.querySelectorAll('[data-slot="shipping-option-skeleton"]')).toHaveLength(2)
    // o anúncio entra depois de montar: o momento dele passa sem região nem texto
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByText('Carregando…')).toBeNull()
  })

  test.each<[string, ShippingQuoteView, string]>([
    ['sem cotação', { status: 'idle' }, ''],
    ['calculando', { status: 'loading', cep: '09010000' }, ''],
    ['2 opções com cidade', ready(), '2 opções de entrega para Santo André/SP'],
    [
      '1 opção sem cidade',
      ready({ local: null, diasPostagem: 1, opcoes: [SEDEX] }),
      '1 opção de entrega para 09010-000',
    ],
    ['nenhuma opção', ready({ ...SANTO_ANDRE, opcoes: [] }), NO_DELIVERY],
    [
      'CEP recusado',
      { status: 'error', cep: '09010000', erro: 'naoEncontrado' },
      'CEP não encontrado. Confira os números.',
    ],
    [
      'CEP inválido',
      { status: 'error', cep: '09010000', erro: 'cep' },
      'Informe um CEP válido (8 números).',
    ],
    ['agora não', { status: 'error', cep: '09010000', erro: 'indisponivel' }, UNAVAILABLE],
  ])('região viva educada, %s', (_, view, text) => {
    show(view)
    expect(announcer().getAttribute('aria-live')).toBe('polite')
    expect(announcer().textContent).toBe(text)
  })

  test('nenhuma opção ou erro: sem grupo de rádio e sem dica (a mensagem visível é de quem usa a peça)', () => {
    show(ready({ ...SANTO_ANDRE, opcoes: [] }))
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(document.querySelector('[data-slot="shipping-note"]')).toBeNull()
    expect(
      screen.queryByText(NO_DELIVERY, { ignore: '[data-slot="shipping-announcer"]' }),
    ).toBeNull()
  })
})

describe('useShippingQuoteFor', () => {
  const line = (quantity = 1): CartLineData =>
    ({ id: 'linha-vela', status: 'ok', productId: 3, quantity }) as CartLineData
  const LINES = [line()]

  const { route, signals, fetch: quoteFetch } = fakeQuoteRoute()

  beforeEach(() => {
    route.mockReset()
    signals.length = 0
    vi.stubGlobal('fetch', quoteFetch)
  })

  function deferred() {
    let release: (reply: QuoteReply) => void = () => {}
    const promise = new Promise<QuoteReply>((resolve) => (release = resolve))
    return { promise, release }
  }

  /** Um giro do relógio: a resposta lida, os efeitos e o novo render assentam. */

  type Props = {
    cep: string | null
    lines?: CartLineData[]
    initialService?: ShippingServiceKey | null
    onStaleItems?: () => Promise<void>
  }
  function quoteFor(initialProps: Props) {
    return renderHook(
      ({ cep, lines = LINES, initialService, onStaleItems }: Props) =>
        useShippingQuoteFor(cep, lines, { initialService, onStaleItems }),
      { initialProps },
    )
  }

  test('CEP `null` não cota (fica sem cotação); com CEP, cota só as linhas à venda', async () => {
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    const hook = quoteFor({ cep: null })
    await settle()
    expect(route).not.toHaveBeenCalled()
    expect(hook.result.current.view).toEqual({ status: 'idle' })

    hook.rerender({ cep: '09010000' })
    expect(hook.result.current.view).toEqual({ status: 'loading', cep: '09010000' })
    await settle()
    expect(route).toHaveBeenCalledOnce()
    expect(route.mock.calls[0]![0]).toEqual({
      cep: '09010000',
      itens: [{ produto: 3, quantidade: 1 }],
    })
    expect(hook.result.current.view).toEqual({
      status: 'ready',
      cep: '09010000',
      body: SANTO_ANDRE,
    })
    expect(hook.result.current.canQuote).toBe(true)
  })

  test('sem linha à venda: `canQuote` falso e a rota não é chamada', async () => {
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    const hook = quoteFor({ cep: '09010000', lines: [{ ...line(), status: 'unavailable' }] })
    await settle()
    expect(route).not.toHaveBeenCalled()
    expect(hook.result.current.canQuote).toBe(false)
    expect(hook.result.current.view).toEqual({ status: 'idle' })
  })

  test('CEP muda → recota; a escolha que segue na nova cotação fica, a que sumiu cai', async () => {
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    const hook = quoteFor({ cep: '09010000' })
    await settle()
    act(() => hook.result.current.choose('sedex'))
    expect(hook.result.current.servico).toBe('sedex')

    hook.rerender({ cep: '20040020' })
    await settle()
    expect(route).toHaveBeenCalledTimes(2)
    expect(route.mock.calls[1]![0].cep).toBe('20040020')
    expect(hook.result.current.servico).toBe('sedex')

    route.mockResolvedValue(quoteOk({ ...SANTO_ANDRE, opcoes: [PAC] }))
    hook.rerender({ cep: '01001000' })
    await settle()
    expect(hook.result.current.view).toMatchObject({ status: 'ready', cep: '01001000' })
    expect(hook.result.current.servico).toBeNull()
    // a escolha que caiu não volta numa cotação seguinte que a traga de novo
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    hook.rerender({ cep: '09010000' })
    await settle()
    expect(hook.result.current.servico).toBeNull()
  })

  test('a resposta velha nunca vence a nova (a anterior é cancelada)', async () => {
    const first = deferred()
    const second = deferred()
    route.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const hook = quoteFor({ cep: '09010000' })
    await settle()
    hook.rerender({ cep: '20040020' })
    await settle()
    expect(route).toHaveBeenCalledTimes(2)
    expect(signals[0]!.aborted).toBe(true)

    const newer = { ...SANTO_ANDRE, opcoes: [{ ...SEDEX, precoCentavos: 4000 }] }
    await act(async () => second.release(quoteOk(newer)))
    await act(async () => first.release(quoteOk(SANTO_ANDRE)))
    await settle()
    expect(hook.result.current.view).toEqual({ status: 'ready', cep: '20040020', body: newer })
  })

  test('CEP vira `null` com a cotação em voo: ela é cancelada, fica sem cotação, e de volta ao CEP cota de novo', async () => {
    const late = deferred()
    route.mockReturnValueOnce(late.promise)
    const hook = quoteFor({ cep: '09010000' })
    await settle()
    expect(route).toHaveBeenCalledOnce()
    hook.rerender({ cep: null })
    expect(signals[0]!.aborted).toBe(true)
    expect(hook.result.current.view).toEqual({ status: 'idle' })
    await act(async () => late.release(quoteOk(SANTO_ANDRE)))
    await settle()
    // de volta ao mesmo CEP: o pedido cancelado não deixou resposta (sem a guarda do hook, a
    // falha do cancelamento viraria "agora não" aqui); cota de novo
    route.mockResolvedValueOnce(quoteOk({ ...SANTO_ANDRE, opcoes: [PAC] }))
    hook.rerender({ cep: '09010000' })
    expect(hook.result.current.view).toEqual({ status: 'loading', cep: '09010000' })
    await settle()
    expect(route).toHaveBeenCalledTimes(2)
    expect(hook.result.current.view).toEqual({
      status: 'ready',
      cep: '09010000',
      body: { ...SANTO_ANDRE, opcoes: [PAC] },
    })
  })

  test('os itens mudam → recota 400 ms depois, com a resposta anterior na tela até a nova chegar', async () => {
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    const hook = quoteFor({ cep: '09010000' })
    await settle()
    vi.useFakeTimers()
    try {
      hook.rerender({ cep: '09010000', lines: [line(2)] })
      await act(async () => vi.advanceTimersByTime(399))
      expect(route).toHaveBeenCalledOnce()
      expect(hook.result.current.view.status).toBe('ready')
      await act(async () => vi.advanceTimersByTime(1))
      expect(route).toHaveBeenCalledTimes(2)
      expect(route.mock.calls[1]![0].itens).toEqual([{ produto: 3, quantidade: 2 }])
    } finally {
      vi.useRealTimers()
    }
  })

  test('`initialService` vem marcado só se estiver na cotação', async () => {
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    const hook = quoteFor({ cep: '09010000', initialService: 'sedex' })
    // antes da cotação, nada marcado
    expect(hook.result.current.servico).toBeNull()
    await settle()
    expect(hook.result.current.servico).toBe('sedex')
    hook.unmount()

    route.mockResolvedValue(quoteOk({ ...SANTO_ANDRE, opcoes: [PAC] }))
    const missing = quoteFor({ cep: '09010000', initialService: 'sedex' })
    await settle()
    expect(missing.result.current.servico).toBeNull()
  })

  test('`retry` cota de novo o mesmo CEP ("Tentar de novo"), mostrando o "calculando"', async () => {
    route.mockResolvedValue({ status: 503, body: { erro: 'indisponivel' } })
    const hook = quoteFor({ cep: '09010000' })
    await settle()
    expect(hook.result.current.view).toEqual({
      status: 'error',
      cep: '09010000',
      erro: 'indisponivel',
    })

    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    act(() => hook.result.current.retry())
    expect(hook.result.current.view).toEqual({ status: 'loading', cep: '09010000' })
    await settle()
    expect(route).toHaveBeenCalledTimes(2)
    expect(route.mock.calls[1]![0].cep).toBe('09010000')
    expect(hook.result.current.view.status).toBe('ready')
  })

  // P-1118: a rota recusa os itens (400 `itens`: um saiu de venda ou do estoque entre a tela e a
  // cotação). O carrinho e o estoque são lidos de novo (`onStaleItems`) e, mudadas as linhas, a
  // cotação sai sozinha com as de agora; "Tentar de novo" com os mesmos itens repetia o erro.
  describe('400 `itens`: relê o carrinho e recota', () => {
    const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
    const ITENS = { status: 400, body: { erro: 'itens' } }
    const OTHER = [{ ...line(), id: 'linha-guia', productId: 8 }]

    beforeEach(() => {
      vi.useFakeTimers()
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    test('pede a releitura uma vez, sem mostrar erro; as linhas mudam → cota as de agora', async () => {
      const reread = deferred()
      route.mockResolvedValueOnce(ITENS).mockResolvedValueOnce(quoteOk(SANTO_ANDRE))
      const onStaleItems = vi.fn(() => reread.promise.then(() => undefined))
      const hook = quoteFor({ cep: '09010000', onStaleItems })
      await advance(0)
      expect(onStaleItems).toHaveBeenCalledOnce()
      // relendo: o "calculando", nunca o erro
      expect(hook.result.current.view).toEqual({ status: 'loading', cep: '09010000' })

      // o carrinho lido chega (as linhas mudam) antes de a releitura terminar
      hook.rerender({ cep: '09010000', lines: OTHER, onStaleItems })
      await act(async () => reread.release({ status: 0, body: null }))
      await advance(400)
      expect(route).toHaveBeenCalledTimes(2)
      expect(route.mock.calls[1]![0].itens).toEqual([{ produto: 8, quantidade: 1 }])
      expect(hook.result.current.view).toEqual({
        status: 'ready',
        cep: '09010000',
        body: SANTO_ANDRE,
      })
      expect(onStaleItems).toHaveBeenCalledOnce()
    })

    test('a releitura não muda as linhas: o erro ("agora não"), e só uma releitura; outro CEP ou "Tentar de novo" relê outra vez', async () => {
      route.mockResolvedValue(ITENS)
      const onStaleItems = vi.fn(async () => undefined)
      const hook = quoteFor({ cep: '09010000', onStaleItems })
      await advance(0)
      expect(onStaleItems).toHaveBeenCalledOnce()
      expect(route).toHaveBeenCalledOnce()
      expect(hook.result.current.view).toEqual({
        status: 'error',
        cep: '09010000',
        erro: 'indisponivel',
      })
      // outro CEP com os mesmos itens (P-1189): a recusa é desta cotação, relê outra vez (uma)
      hook.rerender({ cep: '20040020', onStaleItems })
      await advance(0)
      expect(route).toHaveBeenCalledTimes(2)
      expect(onStaleItems).toHaveBeenCalledTimes(2)
      expect(hook.result.current.view).toMatchObject({ status: 'error', cep: '20040020' })

      act(() => hook.result.current.retry())
      await advance(0)
      expect(route).toHaveBeenCalledTimes(3)
      expect(onStaleItems).toHaveBeenCalledTimes(3)
      expect(hook.result.current.view.status).toBe('error')
    })

    test('o CEP muda durante a releitura: a resposta velha não vira erro do CEP novo', async () => {
      const reread = deferred()
      route.mockResolvedValueOnce(ITENS).mockResolvedValueOnce(quoteOk(SANTO_ANDRE))
      const onStaleItems = vi.fn(() => reread.promise.then(() => undefined))
      const hook = quoteFor({ cep: '09010000', onStaleItems })
      await advance(0)
      hook.rerender({ cep: '20040020', onStaleItems })
      await advance(0)
      await act(async () => reread.release({ status: 0, body: null }))
      await advance(0)
      expect(hook.result.current.view).toEqual({
        status: 'ready',
        cep: '20040020',
        body: SANTO_ANDRE,
      })
    })

    test('sem quem releia (`onStaleItems` ausente): o erro, como antes', async () => {
      route.mockResolvedValue(ITENS)
      const hook = quoteFor({ cep: '09010000' })
      await advance(0)
      expect(hook.result.current.view).toEqual({
        status: 'error',
        cep: '09010000',
        erro: 'indisponivel',
      })
    })

    test.each([
      ['400 `cep`', { status: 400, body: { erro: 'cep' } }],
      ['503 `itens` (só o 400 é a recusa dos itens)', { status: 503, body: { erro: 'itens' } }],
    ])('%s não relê', async (_case, reply) => {
      route.mockResolvedValue(reply)
      const onStaleItems = vi.fn(async () => undefined)
      quoteFor({ cep: '09010000', onStaleItems })
      await advance(0)
      expect(onStaleItems).not.toHaveBeenCalled()
    })
  })

  describe('tempo limite de 15 s', () => {
    /** Uma rota que nunca responde (rede travada). */
    const never = () => new Promise<QuoteReply>(() => {})
    /** Avança o relógio falso e deixa a resposta, os efeitos e o render assentarem. */
    const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

    beforeEach(() => {
      vi.useFakeTimers()
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    test('a rota não responde → `loading` até 14 999 ms; aos 15 s, "agora não" (`indisponivel`)', async () => {
      route.mockImplementation(never)
      const hook = quoteFor({ cep: '09010000' })
      await advance(0)
      expect(route).toHaveBeenCalledOnce()
      await advance(14_999)
      expect(hook.result.current.view).toEqual({ status: 'loading', cep: '09010000' })
      await advance(1)
      expect(hook.result.current.view).toEqual({
        status: 'error',
        cep: '09010000',
        erro: 'indisponivel',
      })
    })

    test('cotação nova antes dos 15 s → o tempo da anterior nunca vira erro, nem de volta ao mesmo CEP', async () => {
      const back = deferred()
      route
        .mockImplementationOnce(never)
        .mockResolvedValueOnce(quoteOk(SANTO_ANDRE))
        .mockReturnValueOnce(back.promise)
      const hook = quoteFor({ cep: '09010000' })
      await advance(5_000)
      hook.rerender({ cep: '20040020' })
      await advance(3_000)
      expect(hook.result.current.view).toMatchObject({ status: 'ready', cep: '20040020' })
      // de volta ao primeiro CEP: a mesma chave da cotação que ficou sem resposta
      hook.rerender({ cep: '09010000' })
      await advance(0)
      await act(async () => back.release(quoteOk(SANTO_ANDRE)))
      await advance(0)
      expect(route).toHaveBeenCalledTimes(3)
      expect(hook.result.current.view).toEqual({
        status: 'ready',
        cep: '09010000',
        body: SANTO_ANDRE,
      })
      await advance(30_000)
      expect(hook.result.current.view).toEqual({
        status: 'ready',
        cep: '09010000',
        body: SANTO_ANDRE,
      })
    })

    test('resposta dentro do prazo (aos 14 999 ms) → fica, e nada muda depois dos 15 s', async () => {
      const late = deferred()
      route.mockReturnValueOnce(late.promise)
      const hook = quoteFor({ cep: '09010000' })
      await advance(14_999)
      await act(async () => late.release(quoteOk(SANTO_ANDRE)))
      await advance(0)
      expect(hook.result.current.view).toEqual({
        status: 'ready',
        cep: '09010000',
        body: SANTO_ANDRE,
      })
      await advance(30_000)
      expect(hook.result.current.view).toEqual({
        status: 'ready',
        cep: '09010000',
        body: SANTO_ANDRE,
      })
    })
  })

  test('nunca toca o `localStorage` (quem guarda o CEP do carrinho é a casca)', async () => {
    const touched: PropertyKey[] = []
    const spy = new Proxy({} as Storage, {
      get: (_, key) => {
        touched.push(key)
        return () => null
      },
    })
    vi.stubGlobal('localStorage', spy)
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    const hook = quoteFor({ cep: '09010000', initialService: 'pac' })
    await settle()
    act(() => hook.result.current.choose('sedex'))
    hook.rerender({ cep: '20040020' })
    await settle()
    act(() => hook.result.current.retry())
    await settle()
    expect(hook.result.current.servico).toBe('sedex')
    expect(touched).toEqual([])
  })
})
