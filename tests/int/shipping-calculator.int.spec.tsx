import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CartPage } from '@/components/Cart/CartPage.client'
import { Price } from '@/components/store/Price'
import { formatBRL } from '@/lib/locale'
import { pixPrice } from '@/lib/payment'
import type { QuoteBody } from '@/lib/shipping/contract'
import type { Cart } from '@/payload-types'

import {
  FakeEcommerceProvider,
  cartWith,
  product,
  server,
  type CartItem as Item,
} from '../helpers/fakeEcommerce'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 10, tarefa 10: o módulo "Calcular entrega" do `/carrinho` (spec do
 * frete, Metas 1–2 e "Como funciona" 5), dentro do "Resumo do pedido". A rota
 * `POST /carrinho/frete` é simulada no `fetch` (contrato da tarefa 8); o
 * carrinho vem do provider falso do plugin, com as ações de verdade.
 */
vi.mock('@payloadcms/plugin-ecommerce/client/react', async () => ({
  useCart: (await import('../helpers/fakeEcommerce')).useFakeCart,
}))
vi.mock('@/components/ui/sonner', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui/sonner')>()),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ user: null }) }))

const vela = (quantity = 1): Item =>
  ({ id: 'linha-vela', product: product(3, 'Vela de sete dias'), quantity }) as unknown as Item
const esgotada = (): Item =>
  ({
    id: 'linha-esgotada',
    product: { ...product(5, 'Firma de Exu'), inventory: 0 },
    quantity: 1,
  }) as unknown as Item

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

type Reply = { status: number; body: unknown }
const ok = (body: QuoteBody): Reply => ({ status: 200, body })

/** O `fetch` da página: só a rota de frete; cada teste diz o que ela responde. */
const route = vi.fn<(request: { cep: string; itens: unknown[] }) => Promise<Reply> | Reply>()
const signals: AbortSignal[] = []
async function fakeFetch(url: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (String(url) !== '/carrinho/frete' || init?.method !== 'POST') {
    throw new Error(`pedido inesperado: ${String(url)}`)
  }
  if (init.signal) signals.push(init.signal)
  const { status, body } = await route(JSON.parse(String(init.body)))
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

class FakeResizeObserver {
  observe() {}
  disconnect() {}
}

let storage: ReturnType<typeof memoryStorage>

beforeEach(() => {
  storage = memoryStorage()
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('fetch', fakeFetch)
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  server.mockReset()
  route.mockReset()
  signals.length = 0
})

function renderPage(initial: Cart) {
  return render(
    <FakeEcommerceProvider initial={initial}>
      <CartPage categories={[]} />
    </FakeEcommerceProvider>,
  )
}

const summary = () => screen.getByRole('complementary', { name: 'Resumo do pedido' })
const bar = () => document.querySelector<HTMLElement>('[data-slot="cart-mobile-bar"]')!
const cepInput = () => within(summary()).getByLabelText('Calcular entrega') as HTMLInputElement
const calcButton = () => within(summary()).getByRole('button', { name: 'Calcular' })
const options = () => within(summary()).queryAllByRole('radio') as HTMLInputElement[]
const shippingLine = () => within(summary()).getByText('Entrega').parentElement!.textContent
const totalLine = (box: HTMLElement) => within(box).getByText('Total').parentElement!.textContent
/** A mensagem na tela (a região viva, só para o leitor, repete o texto). */
const VISIBLE = { ignore: '[data-slot="shipping-announcer"]' }
const announcer = () => document.querySelector('[data-slot="shipping-announcer"]')!
/** O texto que o `Price` escreve para este valor (com espaço comum, como o `getByText` compara). */
const priceText = (props: Parameters<typeof Price>[0]) =>
  renderToStaticMarkup(<Price {...props} />)
    .replace(/<[^>]+>/g, '')
    .replace(/ /g, ' ')

async function calculate(cep: string) {
  fireEvent.change(cepInput(), { target: { value: cep } })
  await act(async () => fireEvent.click(calcButton()))
}

/** Uma resposta que só sai quando o teste manda. */
function deferred() {
  let release: (reply: Reply) => void = () => {}
  const promise = new Promise<Reply>((resolve) => (release = resolve))
  return { promise, release }
}

describe('ShippingCalculator — digitar o CEP', () => {
  test('rótulo "Calcular entrega", campo de CEP com máscara e teclado numérico, botão "Calcular"', async () => {
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    const input = cepInput()
    expect(input.getAttribute('inputmode')).toBe('numeric')
    expect(input.getAttribute('autocomplete')).toBe('postal-code')
    // o placeholder do protótipo completa o rótulo (nunca o substitui)
    expect(input.getAttribute('placeholder')).toBe('Seu CEP')
    fireEvent.change(input, { target: { value: '09010000' } })
    expect(input.value).toBe('09010-000')
    // Botão marrom: ação que não é compra (docs/design.md, Componentes 2)
    expect(calcButton().className).toContain('bg-acao-primaria')
    expect(shippingLine()).toBe('EntregaCalcule pelo CEP')
  })

  test('CEP inválido → erro no campo, sem chamar a rota', async () => {
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await calculate('0901')
    const error = await within(summary()).findByText('Informe um CEP válido (8 números).')
    expect(cepInput().getAttribute('aria-invalid')).toBe('true')
    expect(cepInput().getAttribute('aria-describedby')?.split(' ')).toContain(
      error.closest('[id]')?.id,
    )
    expect(route).not.toHaveBeenCalled()
  })

  test('manda o CEP só com números e só as linhas vendáveis, sem `variacao` quando não há', async () => {
    route.mockResolvedValue(ok(SANTO_ANDRE))
    renderPage(cartWith(vela(2), esgotada()))
    await screen.findByText('3 itens')
    await calculate('09010000')
    await waitFor(() => expect(route).toHaveBeenCalledOnce())
    expect(route.mock.calls[0]![0]).toEqual({
      cep: '09010000',
      itens: [{ produto: 3, quantidade: 2 }],
    })
  })

  test('só linhas indisponíveis → não chama a rota; "Calcular" travado e ligado ao motivo', async () => {
    renderPage(cartWith(esgotada()))
    await screen.findByText('1 item')
    await calculate('09010000')
    expect(route).not.toHaveBeenCalled()
    expect(calcButton().getAttribute('aria-disabled')).toBe('true')
    expect(calcButton().getAttribute('aria-describedby')).toBe(
      within(summary()).getByText(
        'Remova os itens indisponíveis ou ajuste a quantidade para continuar.',
      ).id,
    )
    expect(shippingLine()).toBe('EntregaCalcule pelo CEP')
    expect(totalLine(summary())).toBe(`Total${formatBRL(0)}`)
  })
})

describe('ShippingCalculator — calculando', () => {
  test('esqueleto que reserva a altura das opções, "Carregando…" para o leitor', async () => {
    const reply = deferred()
    route.mockReturnValue(reply.promise)
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await calculate('09010000')
    const skeleton = document.querySelector('[data-slot="shipping-skeleton"]')!
    expect(skeleton).toBeTruthy()
    expect(skeleton.getAttribute('aria-hidden')).toBe('true')
    expect(skeleton.querySelectorAll('.esqueleto')).toHaveLength(2)
    // sem `aria-busy` no módulo: calaria o "Carregando…" e a região do resultado, que moram nele
    expect(
      document.querySelector('[data-slot="shipping-calculator"]')!.hasAttribute('aria-busy'),
    ).toBe(false)
    await waitFor(() =>
      expect(within(summary()).getByRole('status').textContent).toBe('Carregando…'),
    )
    await act(async () => reply.release(ok(SANTO_ANDRE)))
    expect(document.querySelector('[data-slot="shipping-skeleton"]')).toBeNull()
  })
})

describe('ShippingCalculator — opções', () => {
  async function quoted(body: QuoteBody = SANTO_ANDRE, cart = cartWith(vela())) {
    // começa sem CEP guardado (o 2º render de um teste não recota o CEP do 1º sozinho)
    storage.removeItem('frete')
    route.mockResolvedValue(ok(body))
    renderPage(cart)
    await screen.findByText(/^\d+ ite/)
    await calculate('09010000')
    await waitFor(() => expect(options().length).toBe(body.opcoes.length))
  }

  test('o CEP vira o chip "Entrega para 09010-000 · Santo André/SP" com "Alterar"', async () => {
    await quoted()
    const chip = document.querySelector('[data-slot="shipping-cep"]')!
    expect(chip.textContent).toBe('Entrega para 09010-000 · Santo André/SP' + 'Alterar')
    expect(within(summary()).queryByLabelText('Calcular entrega')).toBeNull()
  })

  test('sem cidade (ViaCEP fora): o chip mostra só o CEP', async () => {
    await quoted({ ...SANTO_ANDRE, local: null })
    expect(document.querySelector('[data-slot="shipping-cep"]')!.textContent).toBe(
      'Entrega para 09010-000Alterar',
    )
  })

  test('um grupo de rádio com nome completo por opção, o prazo e "chega até" no dia de São Paulo', async () => {
    await quoted()
    const group = within(summary()).getByRole('radiogroup', { name: 'Opções de entrega' })
    const [pac, sedex] = within(group).getAllByRole('radio')
    expect(pac!.getAttribute('aria-label')).toBe(
      `Correios PAC, 6 a 9 dias úteis, ${formatBRL(1890)}`,
    )
    expect(sedex!.getAttribute('aria-label')).toBe(
      `Correios SEDEX, 2 a 3 dias úteis, ${formatBRL(2990)}`,
    )
    const card = sedex!.closest('label')!
    expect(card.textContent).toContain('2 a 3 dias úteis')
    expect(card.textContent).toContain('chega até qua., 18 de nov.')
    expect(card.textContent).toContain(formatBRL(2990))
  })

  test('nenhuma opção marcada ao chegar; Entrega "Escolha uma opção" e Total = subtotal', async () => {
    await quoted()
    expect(options().some((radio) => radio.checked)).toBe(false)
    expect(shippingLine()).toBe('EntregaEscolha uma opção')
    expect(totalLine(summary())).toBe(`Total${formatBRL(2490)}`)
  })

  test('escolher SEDEX → total = subtotal + frete e Pix = pixPrice(subtotal) + frete, na barra também', async () => {
    await quoted()
    await act(async () => fireEvent.click(options()[1]!))
    expect(options()[1]!.checked).toBe(true)
    expect(shippingLine()).toBe(`EntregaCorreios SEDEX ${formatBRL(2990)}`)
    expect(totalLine(summary())).toBe(`Total${formatBRL(2490 + 2990)}`)
    expect(totalLine(bar())).toBe(`Total${formatBRL(2490 + 2990)}`)
    expect(
      within(summary()).getByText(priceText({ cents: pixPrice(2490) + 2990, variant: 'pixTotal' })),
    ).toBeTruthy()
  })

  test('região viva anuncia "2 opções de entrega para Santo André/SP"', async () => {
    await quoted()
    expect(announcer().getAttribute('aria-live')).toBe('polite')
    expect(announcer().textContent).toBe('2 opções de entrega para Santo André/SP')
  })

  test('uma opção só e sem cidade: "1 opção de entrega para 09010-000"', async () => {
    await quoted({ local: null, diasPostagem: 1, opcoes: [SEDEX] })
    expect(announcer().textContent).toBe('1 opção de entrega para 09010-000')
  })

  test('dica com os dias para postar da resposta: "1 dia útil" e "N dias úteis"', async () => {
    await quoted()
    expect(within(summary()).getByText('Prazo já inclui 1 dia útil para postarmos.')).toBeTruthy()
    cleanup()
    await quoted({ ...SANTO_ANDRE, diasPostagem: 2 })
    expect(within(summary()).getByText('Prazo já inclui 2 dias úteis para postarmos.')).toBeTruthy()
  })

  test('"Econômico" na mais barata e "Mais rápido" na mais rápida; com uma opção só, nenhuma', async () => {
    await quoted()
    const [pac, sedex] = options().map((radio) => radio.closest('label')!.textContent)
    expect(pac).toContain('Econômico')
    expect(pac).not.toContain('Mais rápido')
    expect(sedex).toContain('Mais rápido')
    expect(sedex).not.toContain('Econômico')
    cleanup()
    await quoted({ ...SANTO_ANDRE, opcoes: [SEDEX] })
    const only = options()[0]!.closest('label')!.textContent
    expect(only).not.toContain('Econômico')
    expect(only).not.toContain('Mais rápido')
  })

  test('"Alterar" volta ao campo com o CEP e o foco; o total volta a não ter frete', async () => {
    await quoted()
    await act(async () => fireEvent.click(options()[1]!))
    await act(async () =>
      fireEvent.click(within(summary()).getByRole('button', { name: 'Alterar CEP' })),
    )
    await waitFor(() => expect(document.activeElement).toBe(cepInput()))
    expect(cepInput().value).toBe('09010-000')
    expect(options()).toHaveLength(0)
    expect(shippingLine()).toBe('EntregaCalcule pelo CEP')
  })

  test('"Finalizar compra" segue ativo sem frete escolhido', async () => {
    await quoted()
    for (const link of screen.getAllByRole('link', { name: 'Finalizar compra' })) {
      expect(link.getAttribute('href')).toBe('/checkout')
      expect(link.hasAttribute('aria-disabled')).toBe(false)
    }
  })
})

describe('ShippingCalculator — erros', () => {
  async function failing(reply: Reply) {
    route.mockResolvedValue(reply)
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await calculate('09010000')
  }

  test('404 → "CEP não encontrado. Confira os números." no campo, anunciado', async () => {
    await failing({ status: 404, body: { erro: 'naoEncontrado' } })
    const text = 'CEP não encontrado. Confira os números.'
    await within(summary()).findByText(text, VISIBLE)
    expect(cepInput().getAttribute('aria-invalid')).toBe('true')
    expect(announcer().textContent).toBe(text)
    expect(shippingLine()).toBe('EntregaCalcule pelo CEP')
  })

  test('503 → "Não foi possível calcular o frete agora. Tente de novo em instantes."', async () => {
    await failing({ status: 503, body: { erro: 'indisponivel' } })
    const text = 'Não foi possível calcular o frete agora. Tente de novo em instantes.'
    const message = await within(summary()).findByText(text, VISIBLE)
    expect(cepInput().getAttribute('aria-describedby')?.split(' ')).toContain(
      message.closest('[id]')?.id,
    )
    expect(announcer().textContent).toBe(text)
    // o resto do carrinho segue: tentar de novo pelo mesmo botão
    route.mockResolvedValue(ok(SANTO_ANDRE))
    await act(async () => fireEvent.click(calcButton()))
    await waitFor(() => expect(options()).toHaveLength(2))
  })

  test('rede fora do ar → a mesma mensagem de "agora não"', async () => {
    route.mockRejectedValue(new Error('rede'))
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await calculate('09010000')
    expect(
      await within(summary()).findByText(
        'Não foi possível calcular o frete agora. Tente de novo em instantes.',
        VISIBLE,
      ),
    ).toBeTruthy()
  })

  test('nenhuma opção → "Não entregamos neste CEP pelos Correios."', async () => {
    await failing(ok({ ...SANTO_ANDRE, opcoes: [] }))
    const text = 'Não entregamos neste CEP pelos Correios.'
    expect(await within(summary()).findByText(text, VISIBLE)).toBeTruthy()
    expect(announcer().textContent).toBe(text)
    expect(shippingLine()).toBe('EntregaCalcule pelo CEP')
  })
})

describe('ShippingCalculator — guardado no aparelho e recotado', () => {
  test('guarda o CEP e o serviço (não o preço); de volta ao carrinho, recota e a escolha volta', async () => {
    route.mockResolvedValue(ok(SANTO_ANDRE))
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await calculate('09010000')
    await waitFor(() => expect(options()).toHaveLength(2))
    await act(async () => fireEvent.click(options()[1]!))
    expect(JSON.parse(storage.getItem('frete')!)).toEqual({ cep: '09010000', servico: 'sedex' })
    cleanup()

    route.mockResolvedValue(
      ok({ ...SANTO_ANDRE, opcoes: [PAC, { ...SEDEX, precoCentavos: 3100 }] }),
    )
    renderPage(cartWith(vela()))
    await waitFor(() => expect(options()).toHaveLength(2))
    expect(route).toHaveBeenCalledTimes(2)
    expect(options()[1]!.checked).toBe(true)
    // o preço é sempre o da última cotação
    expect(shippingLine()).toBe(`EntregaCorreios SEDEX ${formatBRL(3100)}`)
  })

  test('serviço guardado some → "Escolha uma opção", e a escolha sai do aparelho', async () => {
    storage.setItem('frete', JSON.stringify({ cep: '09010000', servico: 'pac' }))
    route.mockResolvedValue(ok({ ...SANTO_ANDRE, opcoes: [SEDEX] }))
    renderPage(cartWith(vela()))
    await waitFor(() => expect(options()).toHaveLength(1))
    expect(options()[0]!.checked).toBe(false)
    expect(shippingLine()).toBe('EntregaEscolha uma opção')
    expect(JSON.parse(storage.getItem('frete')!)).toEqual({ cep: '09010000' })
  })

  test('outro CEP não herda a escolha do anterior', async () => {
    storage.setItem('frete', JSON.stringify({ cep: '09010000', servico: 'sedex' }))
    route.mockResolvedValue(ok(SANTO_ANDRE))
    renderPage(cartWith(vela()))
    await waitFor(() => expect(options()[1]?.checked).toBe(true))
    await act(async () =>
      fireEvent.click(within(summary()).getByRole('button', { name: 'Alterar CEP' })),
    )
    await calculate('20040020')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(options()).toHaveLength(2))
    expect(options().some((radio) => radio.checked)).toBe(false)
  })

  test('localStorage que lança → funciona sem guardar', async () => {
    const throwing = () => {
      throw new Error('bloqueado')
    }
    vi.stubGlobal('localStorage', { getItem: throwing, setItem: throwing, removeItem: throwing })
    route.mockResolvedValue(ok(SANTO_ANDRE))
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await calculate('09010000')
    await waitFor(() => expect(options()).toHaveLength(2))
    await act(async () => fireEvent.click(options()[0]!))
    expect(shippingLine()).toBe(`EntregaCorreios PAC ${formatBRL(1890)}`)
  })

  test('quantidade muda com cotação no ar → vale a última', async () => {
    const first = deferred()
    const second = deferred()
    route.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    renderPage(cartWith(vela(1)))
    await screen.findByText('1 item')
    await calculate('09010000')
    await waitFor(() => expect(route).toHaveBeenCalledOnce())

    server.mockImplementation(async (action) => {
      if (action === 'increment') return cartWith(vela(2))
      throw new Error(`pedido inesperado: ${action}`)
    })
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar quantidade' }))
    await screen.findByText('2 itens')
    // espera ~400 ms sem mudança e cancela a cotação anterior
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2), { timeout: 2000 })
    expect(route.mock.calls[1]![0].itens).toEqual([{ produto: 3, quantidade: 2 }])
    expect(signals[0]!.aborted).toBe(true)

    await act(async () =>
      second.release(ok({ ...SANTO_ANDRE, opcoes: [{ ...SEDEX, precoCentavos: 4000 }] })),
    )
    await act(async () => first.release(ok(SANTO_ANDRE)))
    await waitFor(() => expect(options()).toHaveLength(1))
    expect(options()[0]!.getAttribute('aria-label')).toContain(formatBRL(4000))
  })
})
