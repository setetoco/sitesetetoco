import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CartPage } from '@/components/Cart/CartPage.client'
import { readSaved } from '@/components/Cart/useShippingQuote'
import { UNAVAILABLE } from '@/lib/shipping/messages'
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
import { fakeQuoteRoute, quoteOk, type QuoteReply } from '../helpers/fakeQuoteRoute'
import { memoryStorage } from '../helpers/memoryStorage'
import { settle } from '../helpers/settle'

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

/** O `fetch` da página: só a rota de frete; cada teste diz o que ela responde. */
const { route, signals, fetch: fakeFetch } = fakeQuoteRoute()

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
const totalAnnouncer = () => document.querySelector('[data-slot="cart-total-announcer"]')!
/** O texto que o `Price` escreve para este valor (com espaço comum, como o `getByText` compara). */
const priceText = (props: Parameters<typeof Price>[0]) =>
  renderToStaticMarkup(<Price {...props} />)
    .replace(/<[^>]+>/g, '')
    .replace(/ /g, ' ')

async function calculate(cep: string) {
  fireEvent.change(cepInput(), { target: { value: cep } })
  await act(async () => fireEvent.click(calcButton()))
}

/** Um giro do relógio: o que estava pendente (resposta lida, efeitos, novo render) assenta. */

/** Sai do campo (blur) e espera a validação do blur, que é assíncrona, terminar. */
async function blur() {
  await act(async () => fireEvent.blur(cepInput()))
  await settle()
}

/** Troca o valor do campo e sai dele. */
async function leave(value: string) {
  fireEvent.change(cepInput(), { target: { value } })
  await blur()
}

/** Uma resposta que só sai quando o teste manda. */
function deferred() {
  let release: (reply: QuoteReply) => void = () => {}
  const promise = new Promise<QuoteReply>((resolve) => (release = resolve))
  return { promise, release }
}

describe('ShippingCalculator — digitar o CEP', () => {
  // G10c-carrinho: medido no Chrome (tests/e2e/shipping.e2e.spec.ts): o erro do CEP, que
  // entra ou sai quando o foco deixa o campo, movia "Finalizar compra" e "Continuar
  // comprando" entre apertar e soltar, e o clique se perdia.
  test('apertar um botão ou link do resumo com o ponteiro não tira o foco do CEP; apertar o campo, sim', async () => {
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    for (const name of ['Finalizar compra', 'Continuar comprando']) {
      expect([name, fireEvent.mouseDown(within(summary()).getByRole('link', { name }))]).toEqual([
        name,
        false,
      ])
    }
    expect(fireEvent.mouseDown(calcButton())).toBe(false)
    expect(fireEvent.mouseDown(cepInput())).toBe(true)
  })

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
    // Botão marrom: ação que não é compra (docs/04-frontend/componentes.md, Componentes 2)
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

  // Tarefa 12c: o frete é opcional antes do checkout; passar pelo campo vazio não é erro.
  const fieldError = () =>
    within(summary()).queryByText(/^Informe (o CEP|um CEP válido)/, VISIBLE)?.textContent ?? null

  test('campo vazio + sair dele (Tab) → nenhum erro, nada anunciado', async () => {
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await act(async () => fireEvent.focus(cepInput()))
    await leave('')
    expect(cepInput().hasAttribute('aria-invalid')).toBe(false)
    expect(fieldError()).toBeNull()
    expect(announcer().textContent).toBe('')
  })

  test('algo digitado e incompleto + sair → "Informe um CEP válido (8 números)." no campo', async () => {
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await leave('0901')
    const error = await within(summary()).findByText('Informe um CEP válido (8 números).')
    expect(cepInput().getAttribute('aria-invalid')).toBe('true')
    expect(cepInput().getAttribute('aria-describedby')?.split(' ')).toContain(
      error.closest('[id]')?.id,
    )
    expect(route).not.toHaveBeenCalled()
  })

  test.each([
    ['"Calcular"', () => fireEvent.click(calcButton())],
    ['Enter (envio do formulário)', () => fireEvent.submit(cepInput().form!)],
  ])(
    'campo vazio + %s → "Informe o CEP." no campo, foco nele, sem chamar a rota',
    async (_, send) => {
      renderPage(cartWith(vela()))
      await screen.findByText('1 item')
      await act(async () => send())
      const error = await within(summary()).findByText('Informe o CEP.')
      expect(cepInput().getAttribute('aria-invalid')).toBe('true')
      expect(cepInput().getAttribute('aria-describedby')?.split(' ')).toContain(
        error.closest('[id]')?.id,
      )
      expect(document.activeElement).toBe(cepInput())
      expect(route).not.toHaveBeenCalled()
    },
  )

  test('depois de um erro: corrigir e sair reavalia; apagar tudo e sair limpa o erro', async () => {
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await act(async () => fireEvent.click(calcButton()))
    await within(summary()).findByText('Informe o CEP.')

    await leave('0901')
    expect(fieldError()).toBe('Informe um CEP válido (8 números).')
    await leave('09010000')
    expect(fieldError()).toBeNull()
    expect(cepInput().hasAttribute('aria-invalid')).toBe(false)

    await leave('0901')
    expect(fieldError()).toBe('Informe um CEP válido (8 números).')
    await leave('')
    expect(fieldError()).toBeNull()
    expect(cepInput().hasAttribute('aria-invalid')).toBe(false)
    expect(route).not.toHaveBeenCalled()
  })

  test('manda o CEP só com números e só as linhas vendáveis, sem `variacao` quando não há', async () => {
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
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
    expect(skeleton.querySelectorAll('[data-slot="shipping-option-skeleton"]')).toHaveLength(2)
    // sem `aria-busy` no módulo: calaria o "Carregando…" e a região do resultado, que moram nele
    expect(
      document.querySelector('[data-slot="shipping-calculator"]')!.hasAttribute('aria-busy'),
    ).toBe(false)
    await waitFor(() =>
      expect(within(summary()).getByRole('status').textContent).toBe('Carregando…'),
    )
    await act(async () => reply.release(quoteOk(SANTO_ANDRE)))
    expect(document.querySelector('[data-slot="shipping-skeleton"]')).toBeNull()
  })
})

/** Classes que decidem a caixa (respiro, borda, vão, alinhamento, raio) e a letra de uma linha. */
describe('ShippingCalculator — "Calcular" ocupado durante a consulta', () => {
  const busy = () => [
    calcButton().getAttribute('aria-busy'),
    calcButton().getAttribute('aria-disabled'),
  ]
  const submitButton = () => summary().querySelector<HTMLElement>('button[type="submit"]')!

  test('diz que está ocupado, não consulta de novo a cada clique e volta ao normal com a resposta', async () => {
    const reply = deferred()
    route.mockReturnValue(reply.promise)
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    expect(busy()).toEqual([null, null])
    await calculate('09010000')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    const button = submitButton()
    expect([button.getAttribute('aria-busy'), button.getAttribute('aria-disabled')]).toEqual([
      'true',
      'true',
    ])
    // segue focável (nunca `disabled`: o foco cairia no `body`)
    expect((button as HTMLButtonElement).disabled).toBe(false)
    await act(async () => fireEvent.click(button))
    await act(async () => fireEvent.click(button))
    await act(async () => reply.release(quoteOk(SANTO_ANDRE)))
    await waitFor(() => expect(options()).toHaveLength(2))
    // as opções vieram da 1ª consulta: os cliques não a cancelaram nem pediram outra
    expect(signals[0]!.aborted).toBe(false)
    expect(route).toHaveBeenCalledTimes(1)
  })

  test('outro CEP digitado durante a consulta: o botão volta a valer e consulta o novo', async () => {
    const reply = deferred()
    route.mockReturnValueOnce(reply.promise).mockResolvedValue(quoteOk(SANTO_ANDRE))
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await calculate('09010000')
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1))
    fireEvent.change(cepInput(), { target: { value: '01310100' } })
    expect(busy()).toEqual([null, null])
    await act(async () => fireEvent.click(calcButton()))
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2))
    expect(route.mock.calls[1]![0]).toMatchObject({ cep: '01310100' })
  })
})

const boxOf = (el: Element) =>
  el.className
    .split(' ')
    .filter((name) => /^(p[xy]?-|border$|gap-|items-|rounded-|mt-|size-)/.test(name))
    .sort()
const letterOf = (el: Element) =>
  el.className
    .split(' ')
    .filter((name) => /^(text-(mini|xs|sm|base)|leading-.+)$/.test(name))
    .sort()

describe('ShippingCalculator — calculando não empurra o resumo', () => {
  test('cada cartão do esqueleto tem a caixa, o ícone e as linhas do cartão real; a dica também', async () => {
    const reply = deferred()
    route.mockReturnValue(reply.promise)
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await calculate('09010000')
    const fakes = [...document.querySelectorAll('[data-slot="shipping-option-skeleton"]')]
    expect(fakes).toHaveLength(2)
    const fake = fakes[0]!
    const fakeBox = boxOf(fake)
    const fakeIcon = boxOf(fake.querySelector('[data-part="icone"]')!)
    const fakeLines = [...fake.querySelectorAll('[data-line]')].map((line) => ({
      line: line.getAttribute('data-line'),
      letter: letterOf(line),
      oneLine: line.className.split(' ').includes('h-[1lh]'),
    }))
    const fakeNote = document.querySelector('[data-slot="shipping-note-skeleton"]')!
    const fakeNoteBox = [...boxOf(fakeNote), ...letterOf(fakeNote)]
    // o mesmo texto, invisível, debaixo do brilho: quebra nas mesmas linhas que a dica real
    const fakeNoteText = fakeNote.textContent
    expect(fakeLines.every(({ oneLine }) => oneLine)).toBe(true)

    await act(async () => reply.release(quoteOk(SANTO_ANDRE)))
    const real = document.querySelector('[data-slot="shipping-option"]')!
    expect(boxOf(real)).toEqual(fakeBox)
    expect(boxOf(real.querySelector('[data-part="icone"]')!)).toEqual(fakeIcon)
    expect(
      [...real.querySelectorAll('[data-line]')].map((line) => ({
        line: line.getAttribute('data-line'),
        letter: letterOf(line),
      })),
    ).toEqual(fakeLines.map(({ line, letter }) => ({ line, letter })))
    const note = document.querySelector('[data-slot="shipping-note"]')!
    expect([...boxOf(note), ...letterOf(note)]).toEqual(fakeNoteBox)
    expect(note.textContent).toBe(fakeNoteText)
  })
})

describe('ShippingCalculator — o CEP calculado ocupa o lugar do campo', () => {
  test('rótulo na mesma letra e a linha de 44 px, no mesmo vão: o resumo não pula na troca', async () => {
    const reply = deferred()
    route.mockReturnValue(reply.promise)
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await calculate('09010000')
    const label = within(summary()).getByText('Calcular entrega', { selector: 'label' })
    const field = label.parentElement!
    const formBox = [...boxOf(field), ...field.className.split(' ').filter((c) => /^flex/.test(c))]
    const formLabel = [
      ...letterOf(label),
      ...label.className.split(' ').filter((c) => /^font-semi/.test(c)),
    ]
    expect(cepInput().className.split(' ')).toContain('min-h-11')

    await act(async () => reply.release(quoteOk(SANTO_ANDRE)))
    const chip = document.querySelector('[data-slot="shipping-cep"]')!
    expect([...boxOf(chip), ...chip.className.split(' ').filter((c) => /^flex/.test(c))]).toEqual(
      formBox,
    )
    const chipLabel = chip.firstElementChild!
    expect(chipLabel.textContent).toBe('Entrega para ')
    expect([
      ...letterOf(chipLabel),
      ...chipLabel.className.split(' ').filter((c) => /^font-semi/.test(c)),
    ]).toEqual(formLabel)
    const row = chip.lastElementChild!
    expect(row.className.split(' ')).toContain('min-h-11')
    // "Alterar" com 44 px por cima da borda da linha (sem aumentar a linha)
    const change = within(row as HTMLElement).getByRole('button', { name: 'Alterar CEP' })
    expect(change.className.split(' ')).toEqual(expect.arrayContaining(['min-h-11', '-my-px']))
  })
})

describe('ShippingCalculator — o cartão cabe em 320 px', () => {
  test('o preço sobe para a linha de cima (canto superior direito); em "chega até", só a data não quebra', async () => {
    storage.removeItem('frete')
    route.mockResolvedValue(
      quoteOk({ ...SANTO_ANDRE, opcoes: [PAC, { ...SEDEX, precoCentavos: 12090 }] }),
    )
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await calculate('09010000')
    await waitFor(() => expect(options()).toHaveLength(2))
    const card = document.querySelectorAll('[data-slot="shipping-option"]')[1]!
    // item da grade que pode encolher abaixo do conteúdo (senão passa a margem do resumo)
    expect(card.className.split(' ')).toContain('min-w-0')
    const top = card.querySelector('[data-line="topo"]')!
    expect(top.textContent).toBe(`Correios${formatBRL(12090)}`)
    const arrival = card.querySelector('[data-line="chegada"]')!
    // (o selo vem depois, só para o leitor)
    expect(arrival.textContent).toMatch(/^chega até qua\., 18 de nov\.,/)
    // A linha quebra se o texto crescer (WCAG 1.4.12); a data fica inteira numa linha.
    expect(arrival.className.split(' ')).not.toContain('whitespace-nowrap')
    const date = within(arrival as HTMLElement).getByText('qua., 18 de nov.')
    expect(date.className.split(' ')).toContain('whitespace-nowrap')
  })
})

describe('ShippingCalculator — opções', () => {
  async function quoted(body: QuoteBody = SANTO_ANDRE, cart = cartWith(vela())) {
    // começa sem CEP guardado (o 2º render de um teste não recota o CEP do 1º sozinho)
    storage.removeItem('frete')
    route.mockResolvedValue(quoteOk(body))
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

  test('a descrição do rádio diz o dia e os selos, sem ponto duplo', async () => {
    await quoted()
    const sedex = options()[1]!
    const details = document.getElementById(sedex.getAttribute('aria-describedby')!)!
    expect(details.textContent).toBe('chega até qua., 18 de nov., Mais rápido')
  })

  test('o CEP do chip em negrito, sem espaçamento de letra (como o protótipo)', async () => {
    await quoted()
    const cep = within(
      document.querySelector<HTMLElement>('[data-slot="shipping-cep"]')!,
    ).getByText('09010-000')
    expect(cep.className).toContain('font-semiforte')
    expect(cep.className).not.toMatch(/\btracking-/)
  })

  test('"Finalizar compra" segue ativo sem frete escolhido', async () => {
    await quoted()
    for (const link of screen.getAllByRole('link', { name: 'Finalizar compra' })) {
      expect(link.getAttribute('href')).toBe('/checkout/entrega')
      expect(link.hasAttribute('aria-disabled')).toBe(false)
    }
  })
})

describe('ShippingCalculator — foco depois de "Calcular"', () => {
  async function calculating() {
    const reply = deferred()
    route.mockReturnValue(reply.promise)
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    fireEvent.change(cepInput(), { target: { value: '09010000' } })
    calcButton().focus()
    await act(async () => fireEvent.click(calcButton()))
    expect(document.querySelector('[data-slot="shipping-skeleton"]')).toBeTruthy()
    return reply
  }

  test('o cliente esperou no módulo → o foco vai à 1ª opção, sem marcá-la', async () => {
    const reply = await calculating()
    await act(async () => reply.release(quoteOk(SANTO_ANDRE)))
    await waitFor(() => expect(options()).toHaveLength(2))
    // O foco é um efeito depois do desenho: o `waitFor` acima pode ver as opções antes dele.
    await waitFor(() => expect(document.activeElement).toBe(options()[0]))
    expect(options()[0]!.checked).toBe(false)
  })

  test.each([
    ['o "+" da linha', () => screen.getByRole('button', { name: 'Aumentar quantidade' })],
    ['"Finalizar compra"', () => within(summary()).getByRole('link', { name: 'Finalizar compra' })],
  ])('o cliente foi para %s enquanto calculava → o foco fica lá (WCAG 3.2)', async (_, control) => {
    const reply = await calculating()
    const target = control()
    target.focus()
    await act(async () => reply.release(quoteOk(SANTO_ANDRE)))
    await waitFor(() => expect(options()).toHaveLength(2))
    expect(document.activeElement).toBe(target)
  })
})

describe('ShippingCalculator — erros', () => {
  async function failing(reply: QuoteReply) {
    route.mockResolvedValue(reply)
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await calculate('09010000')
  }

  /** O "+" da linha, em foco e clicado: o carrinho passa a 2 velas e a cotação se refaz sozinha. */
  function pressPlus() {
    server.mockImplementation(async (action) => {
      if (action === 'increment') return cartWith(vela(2))
      throw new Error(`pedido inesperado: ${action}`)
    })
    const plus = screen.getByRole('button', { name: 'Aumentar quantidade' })
    plus.focus()
    fireEvent.click(plus)
    return plus
  }

  /** A recotação sozinha (400 ms depois do "+") saiu e a resposta dela já está na tela. */
  async function requoted() {
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2), { timeout: 2000 })
    await settle()
  }

  test('404 → "CEP não encontrado. Confira os números." no campo, anunciado', async () => {
    await failing({ status: 404, body: { erro: 'naoEncontrado' } })
    const text = 'CEP não encontrado. Confira os números.'
    await within(summary()).findByText(text, VISIBLE)
    expect(cepInput().getAttribute('aria-invalid')).toBe('true')
    expect(announcer().textContent).toBe(text)
    expect(shippingLine()).toBe('EntregaCalcule pelo CEP')
  })

  // O erro é daquele CEP: sair do campo não o apaga (WCAG 3.3.1); outro valor, sim.
  const NOT_FOUND = 'CEP não encontrado. Confira os números.'
  const notFound = () => within(summary()).queryByText(NOT_FOUND, VISIBLE)

  test('404 → sair do campo (blur) → o erro do servidor fica no campo', async () => {
    await failing({ status: 404, body: { erro: 'naoEncontrado' } })
    const error = await within(summary()).findByText(NOT_FOUND, VISIBLE)
    await blur()
    expect(notFound()).toBe(error)
    expect(cepInput().getAttribute('aria-invalid')).toBe('true')
    expect(cepInput().getAttribute('aria-describedby')?.split(' ')).toContain(
      error.closest('[id]')?.id,
    )
  })

  test('404 → outro valor e sair → o erro some; de volta ao CEP recusado, o erro volta', async () => {
    await failing({ status: 404, body: { erro: 'naoEncontrado' } })
    await within(summary()).findByText(NOT_FOUND, VISIBLE)
    await leave('09010001')
    expect(notFound()).toBeNull()
    expect(cepInput().hasAttribute('aria-invalid')).toBe(false)
    await leave('09010000')
    expect(notFound()).not.toBeNull()
    expect(cepInput().getAttribute('aria-invalid')).toBe('true')
  })

  test('404 → apagar tudo e sair → o erro some (o vazio não é erro no blur)', async () => {
    await failing({ status: 404, body: { erro: 'naoEncontrado' } })
    await within(summary()).findByText(NOT_FOUND, VISIBLE)
    await leave('')
    expect(notFound()).toBeNull()
    expect(cepInput().hasAttribute('aria-invalid')).toBe(false)
  })

  test('404 → sair do campo → "Calcular" de novo com o mesmo CEP cota de novo', async () => {
    await failing({ status: 404, body: { erro: 'naoEncontrado' } })
    await within(summary()).findByText(NOT_FOUND, VISIBLE)
    await blur()
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    await act(async () => fireEvent.click(calcButton()))
    await waitFor(() => expect(options()).toHaveLength(2))
    expect(route).toHaveBeenCalledTimes(2)
  })

  // /code-review CR1: o erro da rota entra no campo sem mexer no foco; só o "Calcular" da
  // própria pessoa leva o foco ao campo.
  test('404 depois do "Calcular" → o foco vai ao campo', async () => {
    route.mockResolvedValue({ status: 404, body: { erro: 'naoEncontrado' } })
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    fireEvent.change(cepInput(), { target: { value: '09010000' } })
    calcButton().focus()
    await act(async () => fireEvent.click(calcButton()))
    await within(summary()).findByText(NOT_FOUND, VISIBLE)
    expect(document.activeElement).toBe(cepInput())
  })

  test('404 com o cliente já noutro controle (foi ao "+" enquanto calculava) → o foco fica lá', async () => {
    const reply = deferred()
    route.mockReturnValue(reply.promise)
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await calculate('09010000')
    const plus = screen.getByRole('button', { name: 'Aumentar quantidade' })
    plus.focus()
    await act(async () => reply.release({ status: 404, body: { erro: 'naoEncontrado' } }))
    await within(summary()).findByText(NOT_FOUND, VISIBLE)
    expect(cepInput().getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(plus)
  })

  test('404 → recotação sozinha (quantidade) com o mesmo erro: o erro fica e o foco não sai do "+" (WCAG 3.2)', async () => {
    await failing({ status: 404, body: { erro: 'naoEncontrado' } })
    await within(summary()).findByText(NOT_FOUND, VISIBLE)
    const plus = pressPlus()
    await requoted()
    expect(notFound()).not.toBeNull()
    expect(cepInput().getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(plus)
  })

  // /code-review CR2: o erro é da resposta que o trouxe; a resposta seguinte sem ele o tira.
  test('404 → recotação sozinha traz opções → "Alterar": o campo volta sem o erro antigo', async () => {
    await failing({ status: 404, body: { erro: 'naoEncontrado' } })
    await within(summary()).findByText(NOT_FOUND, VISIBLE)
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    pressPlus()
    await waitFor(() => expect(options()).toHaveLength(2), { timeout: 2000 })
    const change = within(summary()).getByRole('button', { name: 'Alterar CEP' })
    // O clique de verdade põe o foco no botão. Sem isso, apertado antes dos efeitos da resposta (o
    // `waitFor` só vê o desenho), o pedido de foco se perde e nada o devolve.
    change.focus()
    await act(async () => fireEvent.click(change))
    await waitFor(() => expect(document.activeElement).toBe(cepInput()))
    expect(cepInput().value).toBe('09010-000')
    expect(notFound()).toBeNull()
    expect(cepInput().hasAttribute('aria-invalid')).toBe(false)
  })

  // P-2007: a resposta na tela é de um CEP, e o campo já mostra outro (sem "Calcular"). A
  // recotação pelos itens espera: o resultado dela cairia no CEP que ela está digitando.
  test.each([
    ['404', { status: 404, body: { erro: 'naoEncontrado' } } as QuoteReply, '20040020', null],
    ['"não entregamos"', quoteOk({ ...SANTO_ANDRE, opcoes: [] }), '20040020', null],
    [
      '404 e CEP pela metade (o erro de digitação fica)',
      { status: 404, body: { erro: 'naoEncontrado' } } as QuoteReply,
      '0901',
      'Informe um CEP válido (8 números).',
    ],
  ])(
    '%s → outro CEP digitado, sem "Calcular" → o "+" não cota o CEP antigo; de volta a ele, cota com os itens de agora',
    async (_, reply, other, typingError) => {
      await failing(reply)
      await settle()
      await leave(other)
      vi.useFakeTimers()
      try {
        pressPlus()
        // 1º o carrinho com as 2 velas na tela; depois, o tempo da recotação pelos itens (400 ms)
        await act(() => vi.advanceTimersByTimeAsync(2000))
        expect(screen.getByText('2 itens')).toBeTruthy()
        await act(() => vi.advanceTimersByTimeAsync(2000))
        expect(route).toHaveBeenCalledOnce()
        expect(notFound()).toBeNull()
        expect(cepInput().hasAttribute('aria-invalid')).toBe(typingError !== null)
        if (typingError) expect(within(summary()).queryByText(typingError, VISIBLE)).not.toBeNull()
        expect(cepInput().value.replace(/\D/g, '')).toBe(other)
        fireEvent.change(cepInput(), { target: { value: '09010000' } })
        await act(() => vi.advanceTimersByTimeAsync(400))
        expect(route).toHaveBeenCalledTimes(2)
        expect(route.mock.calls[1]![0]).toMatchObject({
          cep: '09010000',
          itens: [{ produto: 3, quantidade: 2 }],
        })
      } finally {
        vi.useRealTimers()
      }
    },
  )

  test('404 → outro CEP digitado e o CEP recusado de volta, sem mudar os itens: nada é cotado de novo', async () => {
    await failing({ status: 404, body: { erro: 'naoEncontrado' } })
    await settle()
    vi.useFakeTimers()
    try {
      fireEvent.change(cepInput(), { target: { value: '20040020' } })
      fireEvent.change(cepInput(), { target: { value: '09010000' } })
      await act(() => vi.advanceTimersByTimeAsync(2000))
      expect(route).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  test('404 → outro CEP e "Calcular": a recotação pelos itens volta a valer, com o CEP novo', async () => {
    await failing({ status: 404, body: { erro: 'naoEncontrado' } })
    await settle()
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    await calculate('20040020')
    await waitFor(() => expect(options()).toHaveLength(2))
    pressPlus()
    await waitFor(() => expect(route).toHaveBeenCalledTimes(3), { timeout: 2000 })
    expect(route.mock.calls[2]![0]).toMatchObject({
      cep: '20040020',
      itens: [{ produto: 3, quantidade: 2 }],
    })
  })

  test('404 → "+" → outro CEP digitado com a recotação no ar → ela cai: o campo fica, com o digitado', async () => {
    await failing({ status: 404, body: { erro: 'naoEncontrado' } })
    await within(summary()).findByText(NOT_FOUND, VISIBLE)
    const second = deferred()
    route.mockReturnValueOnce(second.promise)
    pressPlus()
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2), { timeout: 2000 })
    const field = cepInput()
    field.focus()
    fireEvent.change(field, { target: { value: '20040' } })
    await act(async () => second.release(quoteOk(SANTO_ANDRE)))
    await settle()
    expect(signals[1]!.aborted).toBe(true)
    expect(options()).toHaveLength(0)
    expect(cepInput()).toBe(field)
    expect(field.value.replace(/\D/g, '')).toBe('20040')
    expect(document.activeElement).toBe(field)
  })

  test('404 → recotação sozinha volta "agora não": o campo perde o erro do CEP e fica só a mensagem', async () => {
    await failing({ status: 404, body: { erro: 'naoEncontrado' } })
    await within(summary()).findByText(NOT_FOUND, VISIBLE)
    route.mockResolvedValue({ status: 503, body: { erro: 'indisponivel' } })
    pressPlus()
    await within(summary()).findByText(
      'Não foi possível calcular o frete agora. Tente de novo em instantes.',
      VISIBLE,
      { timeout: 2000 },
    )
    // o erro do campo sai um render depois de a mensagem entrar
    await settle()
    expect(notFound()).toBeNull()
    expect(cepInput().hasAttribute('aria-invalid')).toBe(false)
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
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    await act(async () => fireEvent.click(calcButton()))
    await waitFor(() => expect(options()).toHaveLength(2))
  })

  test('429 do limite por IP → a frase do limite (P-1716), nunca "tente de novo em instantes"', async () => {
    await failing({
      status: 429,
      body: { error: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.' },
    })
    const text = 'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.'
    await within(summary()).findByText(text, VISIBLE)
    expect(announcer().textContent).toBe(text)
    expect(within(summary()).queryByText(UNAVAILABLE, VISIBLE)).toBeNull()
  })

  test('erro e depois uma recotação sozinha (quantidade): o foco fica onde o cliente está (WCAG 3.2)', async () => {
    await failing({ status: 503, body: { erro: 'indisponivel' } })
    await within(summary()).findByText(
      'Não foi possível calcular o frete agora. Tente de novo em instantes.',
      VISIBLE,
    )
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    const plus = pressPlus()
    await waitFor(() => expect(options()).toHaveLength(2), { timeout: 2000 })
    expect(document.activeElement).toBe(plus)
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

  test('a rota não responde → aos 15 s, a mesma mensagem de "agora não"', async () => {
    route.mockImplementation(() => new Promise<QuoteReply>(() => {}))
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    vi.useFakeTimers()
    try {
      await calculate('09010000')
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(route).toHaveBeenCalledOnce()
      await act(() => vi.advanceTimersByTimeAsync(14_999))
      // aos 14 999 ms ainda calculando: o esqueleto na tela e a região viva calada
      expect(within(summary()).queryByText(UNAVAILABLE, VISIBLE)).toBeNull()
      expect(document.querySelector('[data-slot="shipping-skeleton"]')).not.toBeNull()
      expect(announcer().textContent).toBe('')
      await act(() => vi.advanceTimersByTimeAsync(1))
      // aos 15 s: a mensagem na tela e dita pela região viva; o esqueleto sai
      expect(within(summary()).getByText(UNAVAILABLE, VISIBLE)).toBeTruthy()
      expect(announcer().textContent).toBe(UNAVAILABLE)
      expect(document.querySelector('[data-slot="shipping-skeleton"]')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  test('nenhuma opção → "Não entregamos neste CEP pelos Correios."', async () => {
    await failing(quoteOk({ ...SANTO_ANDRE, opcoes: [] }))
    const text = 'Não entregamos neste CEP pelos Correios.'
    expect(await within(summary()).findByText(text, VISIBLE)).toBeTruthy()
    expect(announcer().textContent).toBe(text)
    expect(shippingLine()).toBe('EntregaCalcule pelo CEP')
  })
})

describe('ShippingCalculator — guardado no aparelho e recotado', () => {
  test('guarda o CEP e o serviço (não o preço); de volta ao carrinho, recota e a escolha volta', async () => {
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await calculate('09010000')
    await waitFor(() => expect(options()).toHaveLength(2))
    await act(async () => fireEvent.click(options()[1]!))
    expect(JSON.parse(storage.getItem('frete')!)).toEqual({ cep: '09010000', servico: 'sedex' })
    cleanup()

    route.mockResolvedValue(
      quoteOk({ ...SANTO_ANDRE, opcoes: [PAC, { ...SEDEX, precoCentavos: 3100 }] }),
    )
    renderPage(cartWith(vela()))
    await waitFor(() => expect(options()).toHaveLength(2))
    expect(route).toHaveBeenCalledTimes(2)
    expect(options()[1]!.checked).toBe(true)
    // o preço é sempre o da última cotação
    expect(shippingLine()).toBe(`EntregaCorreios SEDEX ${formatBRL(3100)}`)
  })

  // /code-review CR4: a escolha que volta do aparelho não é ação do cliente; o total só é
  // anunciado quando ele escolhe.
  test('de volta ao carrinho com a escolha guardada: a região do total fica calada; escolher outra anuncia', async () => {
    storage.setItem('frete', JSON.stringify({ cep: '09010000', servico: 'sedex' }))
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    renderPage(cartWith(vela()))
    await waitFor(() => expect(options()[1]?.checked).toBe(true))
    expect(totalLine(summary())).toBe(`Total${formatBRL(2490 + 2990)}`)
    expect(totalAnnouncer().textContent).toBe('')
    await act(async () => fireEvent.click(options()[0]!))
    expect(totalAnnouncer().textContent).toBe(`Total: ${formatBRL(2490 + 1890)}`)
  })

  test('escolha guardada → "Alterar" → "Calcular" o mesmo CEP (ação do cliente): o total com frete é anunciado', async () => {
    storage.setItem('frete', JSON.stringify({ cep: '09010000', servico: 'sedex' }))
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    renderPage(cartWith(vela()))
    await waitFor(() => expect(options()[1]?.checked).toBe(true))
    await act(async () =>
      fireEvent.click(within(summary()).getByRole('button', { name: 'Alterar CEP' })),
    )
    expect(totalAnnouncer().textContent).toBe(`Total: ${formatBRL(2490)}`)
    await act(async () => fireEvent.click(calcButton()))
    await waitFor(() => expect(options()[1]?.checked).toBe(true))
    expect(totalAnnouncer().textContent).toBe(`Total: ${formatBRL(2490 + 2990)}`)
  })

  test('serviço guardado some → "Escolha uma opção", e a escolha sai do aparelho', async () => {
    storage.setItem('frete', JSON.stringify({ cep: '09010000', servico: 'pac' }))
    route.mockResolvedValue(quoteOk({ ...SANTO_ANDRE, opcoes: [SEDEX] }))
    renderPage(cartWith(vela()))
    await waitFor(() => expect(options()).toHaveLength(1))
    expect(options()[0]!.checked).toBe(false)
    expect(shippingLine()).toBe('EntregaEscolha uma opção')
    // A gravação é um efeito depois da renderização: o `waitFor` acima pode ver a tela antes dele.
    await waitFor(() => expect(JSON.parse(storage.getItem('frete')!)).toEqual({ cep: '09010000' }))
  })

  test('outro CEP não herda a escolha do anterior', async () => {
    storage.setItem('frete', JSON.stringify({ cep: '09010000', servico: 'sedex' }))
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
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

  // O que o aparelho guarda é dado de fora: serviço que a loja não tem não vira escolha.
  test('serviço guardado que a loja não conhece → só o CEP é lido', () => {
    storage.setItem('frete', JSON.stringify({ cep: '01310100', servico: 'jadlog' }))
    expect(readSaved(null)).toEqual({ cep: '01310100' })
    storage.setItem('frete', JSON.stringify({ cep: '01310100', servico: 'sedex' }))
    expect(readSaved(null)).toEqual({ cep: '01310100', servico: 'sedex' })
  })

  test('localStorage que lança → funciona sem guardar', async () => {
    const throwing = () => {
      throw new Error('bloqueado')
    }
    vi.stubGlobal('localStorage', { getItem: throwing, setItem: throwing, removeItem: throwing })
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    renderPage(cartWith(vela()))
    await screen.findByText('1 item')
    await calculate('09010000')
    await waitFor(() => expect(options()).toHaveLength(2))
    await act(async () => fireEvent.click(options()[0]!))
    expect(shippingLine()).toBe(`EntregaCorreios PAC ${formatBRL(1890)}`)
  })

  test.each([
    ['o CEP guardado', async () => {}],
    ['depois do "Calcular"', () => calculate('09010000')],
  ])(
    'digitar outro CEP com a cotação no ar (%s) → o campo fica, com o digitado e o foco; a cotação cai',
    async (from, start) => {
      if (from === 'o CEP guardado') storage.setItem('frete', JSON.stringify({ cep: '09010000' }))
      const first = deferred()
      route.mockReturnValueOnce(first.promise).mockResolvedValue(quoteOk(SANTO_ANDRE))
      renderPage(cartWith(vela()))
      await screen.findByText('1 item')
      await start()
      await waitFor(() => expect(route).toHaveBeenCalledOnce())

      const field = cepInput()
      field.focus()
      fireEvent.change(field, { target: { value: '20040' } })
      await act(async () => first.release(quoteOk(SANTO_ANDRE)))
      await settle()
      expect(signals[0]!.aborted).toBe(true)
      expect(options()).toHaveLength(0)
      expect(cepInput()).toBe(field)
      expect(field.value.replace(/\D/g, '')).toBe('20040')
      expect(document.activeElement).toBe(field)
      expect(announcer().textContent).toBe('')

      await calculate('20040020')
      await waitFor(() => expect(options()).toHaveLength(2))
      expect(route.mock.calls.map(([request]) => request.cep)).toEqual(['09010000', '20040020'])
    },
  )

  test('tecla que a máscara recusa (o 9º número) com a cotação no ar → a cotação segue', async () => {
    storage.setItem('frete', JSON.stringify({ cep: '09010000' }))
    const first = deferred()
    route.mockReturnValueOnce(first.promise)
    renderPage(cartWith(vela()))
    await waitFor(() => expect(route).toHaveBeenCalledOnce())
    fireEvent.change(cepInput(), { target: { value: '09010-0009' } })
    expect(cepInput().value).toBe('09010-000')
    await act(async () => first.release(quoteOk(SANTO_ANDRE)))
    await waitFor(() => expect(options()).toHaveLength(2))
  })

  test('CEP guardado sem nada à venda, outro CEP digitado, e o item volta à venda → o guardado não toma o campo', async () => {
    storage.setItem('frete', JSON.stringify({ cep: '09010000' }))
    route.mockResolvedValue(quoteOk(SANTO_ANDRE))
    renderPage(cartWith(vela(999)))
    await screen.findByText('999 itens')
    fireEvent.change(cepInput(), { target: { value: '20040' } })
    server.mockImplementation(async (action) => {
      if (action === 'decrement') return cartWith(vela(2))
      throw new Error(`pedido inesperado: ${action}`)
    })
    fireEvent.click(screen.getByRole('button', { name: 'Diminuir quantidade' }))
    await screen.findByText('2 itens')
    await settle()
    expect(cepInput().value.replace(/\D/g, '')).toBe('20040')
    expect(route).not.toHaveBeenCalled()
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
      second.release(quoteOk({ ...SANTO_ANDRE, opcoes: [{ ...SEDEX, precoCentavos: 4000 }] })),
    )
    await act(async () => first.release(quoteOk(SANTO_ANDRE)))
    await waitFor(() => expect(options()).toHaveLength(1))
    expect(options()[0]!.getAttribute('aria-label')).toContain(formatBRL(4000))
  })
})
