import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { CheckoutStatusResult } from '@/components/Checkout/api'
import { CheckoutStateProvider, useCheckoutState } from '@/components/Checkout/CheckoutState'
import { ConfirmationView } from '@/components/Checkout/ConfirmationView'
import { forgetPurchasedCart } from '@/components/Checkout/forgetPurchasedCart'
import type { CheckoutStatus } from '@/lib/checkout/contract'

import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 11, tarefa 18A: a Confirmação (`/checkout/confirmacao/<referência>`; spec
 * "Telas" 11 e 17, "Metas" 3, "Escolhas" 3). O estado da compra vem do
 * `fetchCheckoutStatus` falso (cada teste diz o que ele responde); o relógio é falso.
 * A tela só mostra o que o servidor diz: nunca confirma pagamento sozinha.
 */

const status = vi.hoisted(() =>
  vi.fn<(ref: string, signal?: AbortSignal) => Promise<CheckoutStatusResult>>(),
)
vi.mock('@/components/Checkout/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/Checkout/api')>()),
  fetchCheckoutStatus: status,
}))

const REF = '0b9d4c4e-3f43-4d6e-9d55-1f0c3f9b7a10'
const NOW = new Date('2026-12-01T15:00:00.000Z')
const WAIT_MS = 5 * 60_000

const RESUMO: NonNullable<CheckoutStatus['resumo']> = {
  itens: [
    { title: 'Vela de 7 dias', quantity: 2, unitCents: 3000 },
    { title: 'Guia de miçangas', quantity: 1, unitCents: 4590 },
  ],
  freteCents: 2509,
  descontoCents: 529,
  totalCents: 12_570,
  forma: 'pix',
  primeiroNome: 'Maria',
  cidade: 'Rio de Janeiro',
  uf: 'RJ',
  prazoMin: 5,
  prazoMax: 7,
  chegaAte: '2026-12-10',
}
const PAGO: CheckoutStatus = { estado: 'pago', pedido: 123, resumo: RESUMO }
/** O mesmo pedido pago com cartão: sem desconto, os itens e o frete cheios. */
const PAGO_CARTAO: CheckoutStatus = {
  ...PAGO,
  resumo: { ...RESUMO, forma: 'card', descontoCents: 0, totalCents: 13_099 },
}

const ok = (value: CheckoutStatus): CheckoutStatusResult => ({ ok: true, status: value })
/** O servidor responde sempre `value` (o estado, ou o erro HTTP). */
const answer = (value: CheckoutStatus | number) =>
  status.mockImplementation(async () =>
    typeof value === 'number' ? { ok: false, httpStatus: value } : ok(value),
  )

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const settle = () => advance(0)

const view = (
  <CheckoutStateProvider>
    <ConfirmationView reference={REF} />
  </CheckoutStateProvider>
)

/** A tela que chega por navegação dentro do site (a do Pagamento): monta no navegador. */
async function renderView() {
  const rendered = render(view)
  await settle()
  return rendered
}

/** A carga nova do documento (endereço aberto direto ou F5): o HTML do servidor, hidratado. */
async function loadView() {
  const container = document.body.appendChild(document.createElement('div'))
  container.innerHTML = renderToString(view)
  render(view, { container, hydrate: true })
  await settle()
}

const title = () => screen.getByRole('heading', { level: 1 })
const text = () => document.body.textContent!.replace(/\s+/g, ' ')
const notice = () => document.querySelector('[data-slot="confirmation-notice"]')!.textContent
/** Uma linha do resumo (o termo e o valor), com espaço entre as partes. */
const row = (term: string) =>
  [...screen.getByText(term).parentElement!.children].map((part) => part.textContent).join(' ')
/** O valor de uma linha do resumo, em centavos (lido do "R$ 1.234,56" da tela). */
const cents = (term: string) => Number(row(term).split('R$')[1]!.replace(/\D/g, ''))
/** Os termos do resumo, na ordem da tela. */
const terms = () => [...document.querySelectorAll('dt')].map((dt) => dt.textContent)
const link = (name: string) => screen.getByRole('link', { name })
const calls = () => status.mock.calls.length

let visibility: DocumentVisibilityState
const setVisibility = async (next: DocumentVisibilityState) => {
  visibility = next
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.stubGlobal('localStorage', memoryStorage())
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  })
  answer({ estado: 'aguardando' })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  status.mockReset()
  Reflect.deleteProperty(document, 'visibilityState')
})

describe('Confirmação — cada estado', () => {
  test('ao abrir, consulta o estado pela referência na hora; antes da resposta, o esqueleto', async () => {
    let release = (_: CheckoutStatusResult) => {}
    status.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    await renderView()
    expect(status).toHaveBeenCalledTimes(1)
    expect(status.mock.calls[0]![0]).toBe(REF)
    expect(document.querySelector('[data-slot="confirmation-skeleton"]')).not.toBeNull()
    expect(title().textContent).toBe('Pedido')
    await act(async () => release(ok({ estado: 'aguardando' })))
    expect(document.querySelector('[data-slot="confirmation-skeleton"]')).toBeNull()
  })

  test('aguardando → "Confirmando seu pagamento…", e segue conferindo a cada 5 s', async () => {
    await renderView()
    expect(title().textContent).toBe('Confirmando seu pagamento…')
    expect(text()).toContain('Assim que o Mercado Pago confirmar, o número do pedido aparece aqui.')
    await advance(5_000)
    expect(calls()).toBe(2)
    await advance(5_000)
    expect(calls()).toBe(3)
  })

  test('pago → o nº do pedido, os itens, os valores, a forma, a entrega e o prazo; a espera para', async () => {
    answer(PAGO)
    await renderView()
    expect(title().textContent).toBe('Pedido nº 123 confirmado')
    const page = text()
    expect(page).toContain('Anote o número do pedido para falar com a loja.')
    const items = screen.getAllByRole('listitem').map((li) => li.textContent!.replace(/\s+/g, ' '))
    expect(items).toEqual([
      expect.stringMatching(/^Vela de 7 dias.*Quantidade: 2.*R\$\s60,00$/),
      expect.stringMatching(/^Guia de miçangas.*Quantidade: 1.*R\$\s45,90$/),
    ])
    expect(terms()).toEqual([
      'Subtotal',
      'Entrega',
      'Desconto Pix',
      'Total pago',
      'Forma de pagamento',
    ])
    expect(row('Subtotal')).toMatch(/^Subtotal R\$\s105,90$/)
    expect(row('Entrega')).toMatch(/^Entrega R\$\s25,09$/)
    expect(row('Total pago')).toMatch(/^Total pago R\$\s125,70$/)
    expect(row('Forma de pagamento')).toBe('Forma de pagamento Pix')
    expect(page).toContain('Entrega para Maria — Rio de Janeiro/RJ')
    expect(page).toContain('5 a 7 dias úteis após a confirmação')
    expect(page).toContain('chega até qui., 10 de dez.')
    expect(link('Voltar à loja').getAttribute('href')).toBe('/')
    await advance(60_000)
    expect(calls()).toBe(1)
  })

  test('pago no Pix → "Desconto Pix − R$ X", e Subtotal + Entrega − Desconto = Total pago', async () => {
    answer(PAGO)
    await renderView()
    // O sinal é só para os olhos; o leitor de tela ouve "menos".
    expect(row('Desconto Pix')).toMatch(/^Desconto Pix −menos R\$\s5,29$/)
    expect(screen.getByText('−').getAttribute('aria-hidden')).toBe('true')
    expect(cents('Subtotal') + cents('Entrega') - cents('Desconto Pix')).toBe(cents('Total pago'))
    expect(cents('Total pago')).toBe(12_570)
  })

  test('pago com cartão → "Cartão de crédito", sem a linha do desconto, e Subtotal + Entrega = Total pago', async () => {
    answer(PAGO_CARTAO)
    await renderView()
    expect(row('Forma de pagamento')).toBe('Forma de pagamento Cartão de crédito')
    expect(terms()).toEqual(['Subtotal', 'Entrega', 'Total pago', 'Forma de pagamento'])
    expect(text()).not.toContain('Desconto')
    expect(cents('Subtotal') + cents('Entrega')).toBe(cents('Total pago'))
    expect(cents('Total pago')).toBe(13_099)
  })

  test('o resumo mostra só o primeiro nome e a cidade/UF da entrega', async () => {
    answer(PAGO)
    await renderView()
    const delivery = screen.getByText(/^Entrega para/)
    expect(delivery.textContent).toBe('Entrega para Maria — Rio de Janeiro/RJ')
    // Nada de endereço, CEP, CPF, e-mail ou telefone: a tela não tem onde mostrá-los.
    expect(text()).not.toMatch(/CEP|CPF|@|\d{5}-?\d{3}/)
  })

  test('pago sem o resumo (pedido anterior ao checkout) → o nº do pedido e "Voltar à loja"', async () => {
    answer({ estado: 'pago', pedido: 77 })
    await renderView()
    expect(title().textContent).toBe('Pedido nº 77 confirmado')
    expect(text()).toContain('Anote o número do pedido para falar com a loja.')
    expect(screen.queryByText('Total pago')).toBeNull()
    expect(link('Voltar à loja').getAttribute('href')).toBe('/')
  })

  test('em análise → o que acontece, sem prazo inventado; a espera continua', async () => {
    answer({ estado: 'em_analise', statusDetail: 'pending_review_manual' })
    await renderView()
    expect(title().textContent).toBe('Pagamento em análise')
    expect(text()).toContain(
      'O Mercado Pago está analisando o pagamento. Quando ele responder, o resultado aparece nesta página.',
    )
    expect(text()).not.toMatch(/\d+\s*(minuto|hora|dia)/)
    await advance(10_000)
    expect(calls()).toBe(3)
  })

  test.each<[CheckoutStatus, string, string]>([
    [
      { estado: 'recusado', statusDetail: 'cc_rejected_insufficient_amount' },
      'Pagamento não aprovado',
      'O cartão não tem limite disponível para esta compra. Use outro cartão ou pague com Pix.',
    ],
    [
      { estado: 'recusado' },
      'Pagamento não aprovado',
      'Você pode tentar de novo com Pix ou com outro cartão.',
    ],
    [
      { estado: 'expirado', statusDetail: 'expired' },
      'Código Pix vencido',
      'Este código Pix venceu. Gere um novo para pagar.',
    ],
    [
      { estado: 'cancelado', statusDetail: 'by_collector' },
      'Pagamento cancelado',
      'Este pagamento foi cancelado. Escolha como pagar para tentar de novo.',
    ],
  ])('%j → o motivo e "Voltar ao pagamento"; a espera para', async (value, heading, reason) => {
    answer(value)
    await renderView()
    expect(title().textContent).toBe(heading)
    expect(text()).toContain(reason)
    expect(link('Voltar ao pagamento').getAttribute('href')).toBe('/checkout/pagamento')
    await advance(60_000)
    expect(calls()).toBe(1)
  })

  test.each([400, 404])(
    'referência inválida (%i) → a mensagem e "Voltar à loja"; a espera para',
    async (code) => {
      answer(code)
      await renderView()
      expect(title().textContent).toBe('Pedido não encontrado')
      expect(text()).toContain('Confira se o endereço desta página está completo.')
      expect(link('Voltar à loja').getAttribute('href')).toBe('/')
      await advance(60_000)
      expect(calls()).toBe(1)
    },
  )

  test('nenhum estado promete e-mail', async () => {
    const states: (CheckoutStatus | number)[] = [
      { estado: 'aguardando' },
      PAGO,
      { estado: 'em_analise' },
      { estado: 'recusado' },
      { estado: 'expirado' },
      { estado: 'cancelado' },
      404,
    ]
    for (const value of states) {
      answer(value)
      await renderView()
      expect(text(), JSON.stringify(value)).not.toMatch(/e-?mail/i)
      cleanup()
    }
  })
})

describe('Confirmação — a espera', () => {
  test('rede caída ou 503: segue tentando a cada 5 s, sem aviso, no esqueleto', async () => {
    answer(0)
    await renderView()
    answer(503)
    await advance(5_000)
    expect(calls()).toBe(2)
    expect(document.querySelector('[data-slot="confirmation-skeleton"]')).not.toBeNull()
    answer({ estado: 'aguardando' })
    await advance(5_000)
    expect(title().textContent).toBe('Confirmando seu pagamento…')
  })

  test('aba escondida: para; ao voltar, confere na hora e segue a cada 5 s', async () => {
    await renderView()
    await setVisibility('hidden')
    await advance(60_000)
    expect(calls()).toBe(1)
    await setVisibility('visible')
    expect(calls()).toBe(2)
    await advance(5_000)
    expect(calls()).toBe(3)
  })

  test('~5 min sem mudança: para, com o aviso e "Atualizar", que confere na hora e volta a esperar', async () => {
    await renderView()
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
    await advance(WAIT_MS)
    const atWait = calls()
    await advance(60_000)
    expect(calls()).toBe(atWait)
    expect(text()).toContain('Esta página parou de se atualizar sozinha.')
    expect(notice()).toBe('Esta página parou de se atualizar sozinha.')
    const refresh = screen.getByRole('button', { name: 'Atualizar' })
    refresh.focus()
    await act(async () => void fireEvent.click(refresh))
    await settle()
    expect(calls()).toBe(atWait + 1)
    // O botão sai: o foco vai ao título do estado, não ao `body`.
    expect(document.activeElement).toBe(title())
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
    await advance(5_000)
    expect(calls()).toBe(atWait + 2)
  })

  test('mudança de estado recomeça os ~5 min', async () => {
    await renderView()
    await advance(4 * 60_000)
    answer({ estado: 'em_analise' })
    await advance(5_000)
    expect(title().textContent).toBe('Pagamento em análise')
    // 5 min depois da 1ª consulta, mas só 1 depois da mudança: segue esperando.
    await advance(60_000)
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
    const before = calls()
    await advance(5_000)
    expect(calls()).toBe(before + 1)
    await advance(WAIT_MS)
    expect(screen.getByRole('button', { name: 'Atualizar' })).toBeTruthy()
  })

  test('na última consulta dos ~5 min, um estado final vale sem "Atualizar"', async () => {
    await renderView()
    await advance(WAIT_MS - 1)
    answer(PAGO)
    await advance(1)
    expect(title().textContent).toBe('Pedido nº 123 confirmado')
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
  })

  test('sem nenhuma resposta em ~5 min → "Não foi possível consultar o pedido agora." e "Atualizar"', async () => {
    answer(0)
    await renderView()
    await advance(WAIT_MS + 10_000)
    expect(document.querySelector('[data-slot="confirmation-skeleton"]')).toBeNull()
    expect(text()).toContain('Não foi possível consultar o pedido agora.')
    answer(PAGO)
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Atualizar' })))
    await settle()
    expect(title().textContent).toBe('Pedido nº 123 confirmado')
  })
})

describe('Confirmação — anúncio e foco', () => {
  test('carga nova do documento: o 1º estado é anunciado uma vez, sem mexer no foco', async () => {
    await loadView()
    expect(notice()).toBe('Confirmando seu pagamento…')
    expect(document.activeElement).toBe(document.body)
    await advance(5_000)
    expect(notice()).toBe('Confirmando seu pagamento…')
    expect(document.activeElement).toBe(document.body)
  })

  test('chegada do Pagamento: o foco no título; o 1º estado leva o foco ao título dele, sem anúncio', async () => {
    let release = (_: CheckoutStatusResult) => {}
    status.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    await renderView()
    expect(title().textContent).toBe('Pedido')
    expect(document.activeElement).toBe(title())
    await act(async () => release(ok({ estado: 'aguardando' })))
    expect(title().textContent).toBe('Confirmando seu pagamento…')
    expect(document.activeElement).toBe(title())
    expect(notice()).toBe('')
  })

  test('o estado mudou → o foco vai ao título novo (só na mudança)', async () => {
    await loadView()
    answer({ estado: 'em_analise' })
    await advance(5_000)
    expect(document.activeElement).toBe(title())
    expect(title().textContent).toBe('Pagamento em análise')
    screen.getByText(/^O Mercado Pago está analisando/).setAttribute('tabindex', '-1')
    screen.getByText(/^O Mercado Pago está analisando/).focus()
    await advance(5_000)
    // O mesmo estado: o foco fica onde o cliente o deixou.
    expect(document.activeElement).not.toBe(title())
    answer(PAGO)
    await advance(5_000)
    expect(document.activeElement).toBe(title())
    expect(title().textContent).toBe('Pedido nº 123 confirmado')
    // O foco já diz o estado novo: a região viva não repete.
    expect(notice()).toBe('Confirmando seu pagamento…')
  })
})

describe('Confirmação — o carrinho comprado sai só do navegador (Tarefa 18B)', () => {
  /** O caminho da própria Confirmação: a recarga volta a ele. */
  const PATH = `/checkout/confirmacao/${REF}`
  /** O e-mail que a Entrega deixou no estado do checkout (fictício). */
  const EMAIL = 'cliente@exemplo.com'
  const CHECKOUT = JSON.stringify({
    version: 2,
    email: EMAIL,
    contact: null,
    delivery: null,
    shipping: null,
  })

  let replace: ReturnType<typeof vi.fn<(url: string) => void>>
  let fetchSpy: ReturnType<typeof vi.fn<typeof fetch>>

  /** O que o estado do checkout tem agora (o e-mail), para ver a limpeza. */
  function CheckoutEmail() {
    return <output data-testid="checkout-email">{useCheckoutState().email ?? ''}</output>
  }
  const checkoutEmail = () => screen.getByTestId('checkout-email').textContent

  async function renderWithState(reference = REF) {
    render(
      <CheckoutStateProvider>
        <CheckoutEmail />
        <ConfirmationView reference={reference} />
      </CheckoutStateProvider>,
    )
    await settle()
  }

  /** O carrinho de convidado do plugin no `localStorage` (id e segredo fictícios). */
  const saveGuestCart = (id = '42', secret = 'segredo-do-convidado') => {
    localStorage.setItem('cart', id)
    localStorage.setItem('cart_secret', secret)
  }
  /** A página da compra paga saiu, e o cliente montou outro carrinho e voltou à Entrega. */
  const leaveAndShopAgain = () => {
    window.dispatchEvent(new Event('pagehide'))
    cleanup()
    saveGuestCart('43', 'segredo-novo')
    sessionStorage.setItem('checkout', CHECKOUT)
  }
  /** As referências que este navegador marcou como já tratadas. */
  const MARK = 'checkout_forgotten_carts'
  const marked = (): unknown => JSON.parse(localStorage.getItem(MARK)!)
  const savedKeys = () => [localStorage.getItem('cart'), localStorage.getItem('cart_secret')]
  const cartCalls = () =>
    fetchSpy.mock.calls.filter(([input]) => String(input).includes('/api/carts'))
  /** A Confirmação aberta neste endereço (o caminho dela, com o que vier depois). */
  const openAt = (suffix = '') => {
    const { href, pathname, search, hash } = new URL(`http://localhost:3000${PATH}${suffix}`)
    vi.stubGlobal('location', { href, pathname, search, hash, replace })
  }

  beforeEach(() => {
    replace = vi.fn<(url: string) => void>()
    openAt()
    fetchSpy = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchSpy)
    sessionStorage.setItem('checkout', CHECKOUT)
    saveGuestCart()
  })

  // A página "saiu": a guarda da saída (uma vez) de um teste não sobra para o próximo.
  afterEach(() => void window.dispatchEvent(new Event('pagehide')))

  test('pago → as 2 chaves saem, o estado do checkout é limpo e a página recarrega 1 vez; nenhuma chamada a /api/carts', async () => {
    answer(PAGO)
    await renderWithState()
    expect(savedKeys()).toEqual([null, null])
    expect(checkoutEmail()).toBe('')
    expect(sessionStorage.getItem('checkout')).toBeNull()
    expect(replace).toHaveBeenCalledTimes(1)
    expect(replace).toHaveBeenCalledWith(PATH)
    expect(cartCalls()).toEqual([])
  })

  // Com `#` no endereço, `location.replace` do mesmo endereço só rola até a âncora.
  test.each([
    ['#conteudo', PATH],
    ['?origem=pix#conteudo', `${PATH}?origem=pix`],
  ])('endereço terminado em "%s" → recarrega sem a âncora', async (suffix, reloaded) => {
    openAt(suffix)
    answer(PAGO)
    await renderWithState()
    expect(replace).toHaveBeenCalledTimes(1)
    expect(replace).toHaveBeenCalledWith(reloaded)
  })

  // `em_analise` ainda pode terminar em recusa: o cliente voltaria ao Pagamento sem carrinho.
  test.each<[string, CheckoutStatus | number]>([
    ['aguardando', { estado: 'aguardando' }],
    ['em_analise', { estado: 'em_analise' }],
    ['recusado', { estado: 'recusado' }],
    ['expirado', { estado: 'expirado' }],
    ['cancelado', { estado: 'cancelado' }],
    ['referência inválida', 404],
  ])('%s → o carrinho e o estado ficam; sem recarga', async (_, value) => {
    answer(value)
    await renderWithState()
    await advance(5_000)
    expect(savedKeys()).toEqual(['42', 'segredo-do-convidado'])
    expect(checkoutEmail()).toBe(EMAIL)
    expect(sessionStorage.getItem('checkout')).toBe(CHECKOUT)
    expect(replace).not.toHaveBeenCalled()
  })

  test('depois da recarga (sem as chaves), o pago não recarrega de novo', async () => {
    localStorage.removeItem('cart')
    localStorage.removeItem('cart_secret')
    answer(PAGO)
    await renderWithState()
    expect(title().textContent).toBe('Pedido nº 123 confirmado')
    expect(checkoutEmail()).toBe('')
    expect(replace).not.toHaveBeenCalled()
  })

  test('em análise e depois pago na mesma página → o carrinho fica na análise e sai, uma vez, no pago', async () => {
    answer({ estado: 'em_analise' })
    await renderWithState()
    await advance(5_000)
    expect(title().textContent).toBe('Pagamento em análise')
    expect(savedKeys()).toEqual(['42', 'segredo-do-convidado'])
    expect(checkoutEmail()).toBe(EMAIL)
    expect(replace).not.toHaveBeenCalled()
    answer(PAGO)
    await advance(5_000)
    expect(title().textContent).toBe('Pedido nº 123 confirmado')
    expect(savedKeys()).toEqual([null, null])
    expect(checkoutEmail()).toBe('')
    expect(replace).toHaveBeenCalledTimes(1)
  })

  test('a mesma Confirmação reaberta com um carrinho novo (voltar, o link de novo ou F5) → o carrinho novo e o estado ficam; sem recarga', async () => {
    answer(PAGO)
    await renderWithState()
    expect(replace).toHaveBeenCalledTimes(1)
    leaveAndShopAgain()
    await renderWithState()
    expect(title().textContent).toBe('Pedido nº 123 confirmado')
    expect(savedKeys()).toEqual(['43', 'segredo-novo'])
    expect(checkoutEmail()).toBe(EMAIL)
    expect(sessionStorage.getItem('checkout')).toBe(CHECKOUT)
    expect(replace).toHaveBeenCalledTimes(1)
    // Nem ao sair: nenhuma guarda da saída ficou para apagar o carrinho novo.
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual(['43', 'segredo-novo'])
  })

  test('a marca é por referência: outra compra paga tira o carrinho dela', async () => {
    answer(PAGO)
    await renderWithState()
    leaveAndShopAgain()
    await renderWithState('7c1e5b0a-52f1-4f0b-8a3e-2d9f6c4b1e77')
    expect(savedKeys()).toEqual([null, null])
    expect(checkoutEmail()).toBe('')
    expect(replace).toHaveBeenCalledTimes(2)
  })

  test('a referência é marcada antes de as chaves saírem', async () => {
    const order: string[] = []
    const storage = memoryStorage()
    vi.stubGlobal('localStorage', {
      ...storage,
      setItem: (key: string, value: string) => {
        order.push(`set ${key}`)
        storage.setItem(key, value)
      },
      removeItem: (key: string) => {
        order.push(`remove ${key}`)
        storage.removeItem(key)
      },
    })
    forgetPurchasedCart(REF, () => order.push('clear'), true)
    expect(order).toEqual([`set ${MARK}`, 'remove cart', 'remove cart_secret', 'clear'])
    expect(marked()).toEqual([REF])
  })

  test('a marca guarda só as últimas 10 referências', () => {
    const refs = Array.from({ length: 12 }, (_, index) => `referencia-${index}`)
    const clear = vi.fn<() => void>()
    for (const ref of refs) forgetPurchasedCart(ref, clear, false)
    expect(clear).toHaveBeenCalledTimes(12)
    expect(marked()).toEqual(refs.slice(-10))
    // As 10 últimas seguem marcadas (nada acontece); as 2 mais antigas, não.
    for (const ref of refs.slice(-10)) forgetPurchasedCart(ref, clear, false)
    expect(clear).toHaveBeenCalledTimes(12)
    forgetPurchasedCart(refs[0]!, clear, false)
    expect(clear).toHaveBeenCalledTimes(13)
    expect(marked()).toHaveLength(10)
  })

  test.each(['não é JSON', '{"de":"outro formato"}'])(
    'marca ilegível (%s) → vale como nenhuma: o carrinho comprado sai e a marca é regravada',
    async (saved) => {
      localStorage.setItem(MARK, saved)
      answer(PAGO)
      await renderWithState()
      expect(savedKeys()).toEqual([null, null])
      expect(replace).toHaveBeenCalledTimes(1)
      expect(marked()).toEqual([REF])
    },
  )

  test('cliente logado (o carrinho da conta, sem segredo): a chave e o estado saem, sem recarga', async () => {
    localStorage.removeItem('cart_secret')
    answer(PAGO)
    await renderWithState()
    expect(savedKeys()).toEqual([null, null])
    expect(checkoutEmail()).toBe('')
    expect(replace).not.toHaveBeenCalled()
    expect(cartCalls()).toEqual([])
  })

  test('o plugin regrava as chaves antes de a página sair (leitura do carrinho que chega depois) → elas saem ao sair', async () => {
    answer(PAGO)
    await renderWithState()
    saveGuestCart()
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual([null, null])
  })

  test('as chaves sumiram entre o 1º desenho e o pago (StrictMode do dev) → recarrega mesmo assim', async () => {
    let release = (_: CheckoutStatusResult) => {}
    status.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    await renderWithState()
    // O plugin apaga as chaves ao montar (no dev) e as regrava quando a leitura do carrinho volta.
    localStorage.removeItem('cart')
    localStorage.removeItem('cart_secret')
    await act(async () => release(ok(PAGO)))
    expect(replace).toHaveBeenCalledTimes(1)
  })

  test('localStorage que lança erro → a tela segue, o estado é limpo e não recarrega', async () => {
    const blocked = () => {
      throw new DOMException('bloqueado', 'SecurityError')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
    answer(PAGO)
    await renderWithState()
    expect(title().textContent).toBe('Pedido nº 123 confirmado')
    expect(checkoutEmail()).toBe('')
    expect(replace).not.toHaveBeenCalled()
  })
})
