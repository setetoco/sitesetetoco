import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CheckoutStateProvider } from '@/components/Checkout/CheckoutState'
import { PaymentStep } from '@/components/Checkout/PaymentStep'
import type { CartLineData } from '@/lib/cart/lines'
import type { CheckoutContact, CheckoutDelivery } from '@/lib/checkout/contract'
import { TURNSTILE_TEST_SITE_KEY } from '@/lib/turnstile'

import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 11, tarefa 14A: a tela do Pagamento sem cobrança (spec "Telas" 11, 12, 14
 * e 15; checkout-pagamento.html). A guarda é falsa (cada teste diz o estado); o
 * estado do checkout é o de verdade, lido do `sessionStorage` como no F5 (o CPF
 * não importa aqui: quem decide pelo CPF é a guarda). A página de verdade, com a
 * guarda de verdade, fica no e2e.
 */

type Guard = { status: 'checking' | 'ready' | 'error'; lines: CartLineData[] }

const guard = vi.hoisted(() => ({
  current: { status: 'checking', lines: [] } as Guard,
  calls: [] as unknown[][],
}))
vi.mock('@/components/Checkout/useCheckoutGuard', () => ({
  useCheckoutGuard: (...args: unknown[]) => {
    guard.calls.push(args)
    return guard.current
  },
}))

/**
 * O painel do Pix (14B1) monta com o Pix marcado: o carrinho do plugin, o roteador e o
 * Turnstile são falsos aqui (o painel é testado em `checkout-pix.int.spec.tsx`).
 */
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useCart: () => ({ cart: { id: 42 }, refreshCart: async () => undefined }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/components/Checkout/useTurnstile', () => ({
  useTurnstile: () => ({ getToken: async () => null, failed: false, container: { current: null } }),
}))

const VELA: CartLineData = {
  id: 'linha-1',
  status: 'ok',
  productId: 7,
  variantId: 21,
  title: 'Vela de 7 dias',
  category: 'Velas',
  variantLabel: 'Cor: Branca',
  href: '/produto/vela-de-7-dias?variacao=branca',
  photo: null,
  unitCents: 3000,
  quantity: 2,
  max: 5,
  itemStock: 5,
  lineCents: 6000,
}
const LINES = [VELA]

const CONTACT: CheckoutContact = { name: 'Maria da Silva', phone: '11987654321' }
const DELIVERY: CheckoutDelivery = {
  postalCode: '20040020',
  street: 'Avenida Rio Branco',
  number: '156',
  complement: 'Sala 3',
  district: 'Centro',
  city: 'Rio de Janeiro',
  state: 'RJ',
}
/** O PAC de R$ 24,90, de 5 a 7 dias úteis, chegando numa quinta-feira. */
const PAC = {
  service: 'pac',
  seenCents: 2490,
  minDays: 5,
  maxDays: 7,
  chegaAte: '2026-11-26',
} as const

/** O que a Entrega gravou ao continuar (o formato de `CheckoutState`). */
function deliverySaved(change: { delivery?: CheckoutDelivery; shipping?: object } = {}) {
  sessionStorage.setItem(
    'checkout',
    JSON.stringify({
      version: 2,
      email: 'maria@exemplo.com',
      contact: CONTACT,
      delivery: DELIVERY,
      shipping: PAC,
      ...change,
    }),
  )
}

const renderStep = () =>
  render(
    <CheckoutStateProvider>
      <PaymentStep turnstileSiteKey={TURNSTILE_TEST_SITE_KEY} />
    </CheckoutStateProvider>,
  )

const summary = () => screen.queryByRole('complementary', { name: 'Resumo do pedido' })
const skeleton = () => document.querySelector('[data-slot="payment-skeleton"]')
const recap = () => document.querySelector<HTMLElement>('[data-slot="delivery-recap"]')
const methods = () => screen.queryByRole('radiogroup', { name: 'Forma de pagamento' })
const radio = (name: string) => within(methods()!).getByRole('radio', { name })
/** O texto de cada linha do resumo da Entrega, sem espaços repetidos. */
const recapLines = () =>
  Array.from(recap()!.querySelectorAll('p')).map((line) =>
    (line.textContent ?? '').replace(/\s+/g, ' ').trim(),
  )
/** "Rótulo valor" de cada linha de valores do resumo do pedido (Subtotal, Entrega, …). */
const summaryValues = () =>
  within(summary()!)
    .getAllByText(/^(Subtotal|Entrega|Desconto Pix|Total)$/)
    .map((label) =>
      Array.from(label.parentElement!.children)
        .map((child) => child.textContent ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )

beforeEach(() => {
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.stubGlobal('localStorage', memoryStorage())
  guard.current = { status: 'checking', lines: [] }
  guard.calls = []
  deliverySaved()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('PaymentStep — moldura', () => {
  test('pede a guarda do Pagamento, ainda sem Pix reabrível; etapas e h1 em todos os estados', () => {
    for (const status of ['checking', 'error', 'ready'] as const) {
      guard.current = { status, lines: status === 'ready' ? LINES : [] }
      renderStep()
      const steps = screen.getByRole('navigation', { name: 'Etapas da compra' })
      expect(steps.querySelector('[aria-current="step"]')?.textContent).toMatch(/Pagamento/)
      expect(screen.getByRole('heading', { level: 1, name: 'Pagamento' })).toBeTruthy()
      cleanup()
    }
    expect(guard.calls.length).toBeGreaterThan(0)
    for (const call of guard.calls) expect(call).toEqual(['pagamento', { pixReopen: 'none' }])
  })
})

describe('PaymentStep — pela guarda', () => {
  test('checking: o esqueleto anuncia "Carregando…" uma vez; nada da tela pronta', async () => {
    renderStep()
    expect(skeleton()).toBeTruthy()
    // os blocos são decorativos; só o anúncio fala
    expect(skeleton()!.querySelector('[aria-hidden="true"]')).toBeTruthy()
    const status = within(skeleton() as HTMLElement).getByRole('status')
    await waitFor(() => expect(status.textContent).toBe('Carregando…'))
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(recap()).toBeNull()
    expect(methods()).toBeNull()
    expect(summary()).toBeNull()
    // nada focável dentro dele
    expect(within(skeleton() as HTMLElement).queryAllByRole('link')).toEqual([])
  })

  test('error: o aviso do carrinho que não chegou, sem a tela nem o esqueleto', () => {
    guard.current = { status: 'error', lines: [] }
    renderStep()
    expect(screen.getByText('Não foi possível carregar o seu carrinho.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
    expect(recap()).toBeNull()
    expect(methods()).toBeNull()
    expect(summary()).toBeNull()
    expect(skeleton()).toBeNull()
  })

  test('ready: o resumo da Entrega, a escolha da forma e o resumo do pedido (com as linhas da guarda)', () => {
    guard.current = { status: 'ready', lines: LINES }
    renderStep()
    expect(skeleton()).toBeNull()
    expect(recap()).toBeTruthy()
    expect(methods()).toBeTruthy()
    expect(screen.getAllByRole('complementary', { name: 'Resumo do pedido' })).toHaveLength(1)
    expect(within(summary()!).getAllByRole('listitem')).toHaveLength(LINES.length)
  })
})

describe('PaymentStep — resumo da Entrega', () => {
  beforeEach(() => {
    guard.current = { status: 'ready', lines: LINES }
  })

  test('nome, endereço, serviço e prazo da Entrega', () => {
    renderStep()
    expect(recapLines()).toEqual([
      'Entrega para Maria da Silva',
      'Avenida Rio Branco, 156, Sala 3 — Centro, Rio de Janeiro/RJ · CEP 20040-020',
      'Correios PAC — 5 a 7 dias úteis · chega até qui., 26 de nov.',
    ])
  })

  test('quem vai receber, se informado, é o nome; sem complemento e com o mesmo prazo nos dois dias', () => {
    const { complement: _complement, ...noComplement } = DELIVERY
    deliverySaved({
      delivery: { ...noComplement, number: 'S/N', recipient: 'Ana Souza' },
      shipping: { ...PAC, service: 'sedex', seenCents: 3990, minDays: 3, maxDays: 3 },
    })
    renderStep()
    expect(recapLines()).toEqual([
      'Entrega para Ana Souza',
      'Avenida Rio Branco, S/N — Centro, Rio de Janeiro/RJ · CEP 20040-020',
      'Correios SEDEX — 3 dias úteis · chega até qui., 26 de nov.',
    ])
  })

  test('"Alterar" leva à Entrega (que volta preenchida)', () => {
    renderStep()
    const change = within(recap()!).getByRole('link', { name: /^Alterar/ })
    expect(change.getAttribute('href')).toBe('/checkout/entrega')
    // o nome diz o que muda, sem perder o texto à vista (WCAG 2.5.3)
    expect(change.textContent?.replace(/\s+/g, ' ').trim()).toBe('Alterar entrega')
  })

  test('o frete visto na Entrega vai ao resumo do pedido', () => {
    renderStep()
    expect(summaryValues()).toEqual([
      expect.stringMatching(/^Subtotal R\$\s60,00$/),
      expect.stringMatching(/^Entrega Correios PAC R\$\s24,90$/),
      expect.stringMatching(/^Total R\$\s84,90$/),
    ])
  })
})

describe('PaymentStep — escolha da forma', () => {
  beforeEach(() => {
    guard.current = { status: 'ready', lines: LINES }
  })

  const description = (element: HTMLElement) =>
    (element.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()

  test('Pix e Cartão, nada marcado ao chegar', () => {
    renderStep()
    const radios = within(methods()!).getAllByRole('radio') as HTMLInputElement[]
    expect(radios.map((r) => r.checked)).toEqual([false, false])
    expect(radio('Pix')).toBeTruthy()
    expect(radio('Cartão de crédito')).toBeTruthy()
  })

  test('Pix diz o desconto nos produtos; Cartão, as parcelas da vitrine sobre o Total com frete', () => {
    renderStep()
    expect(description(radio('Pix'))).toBe(
      'Aprovação na hora, direto no app do seu banco 5% de desconto nos produtos',
    )
    // 6000 + 2490 = 8490 → 3 × 2830
    expect(description(radio('Cartão de crédito'))).toMatch(/^ou 3x de R\$\s28,30 sem juros$/)
  })

  test('Cartão sem parcelamento (Total abaixo de 2 parcelas mínimas): sem texto de parcelas', () => {
    const cheap = { ...VELA, quantity: 1, unitCents: 400, lineCents: 400 }
    guard.current = { status: 'ready', lines: [cheap] }
    deliverySaved({ shipping: { ...PAC, seenCents: 500 } })
    renderStep()
    expect(description(radio('Cartão de crédito'))).toBe('')
    expect(within(methods()!).queryByText(/sem juros/)).toBeNull()
  })

  test('marcar Pix: o resumo mostra "Desconto Pix" e o Total do Pix', () => {
    renderStep()
    act(() => fireEvent.click(radio('Pix')))
    expect((radio('Pix') as HTMLInputElement).checked).toBe(true)
    // desconto só nos produtos: 5% de 6000 = 300; Total 5700 + 2490
    expect(summaryValues()).toEqual([
      expect.stringMatching(/^Subtotal R\$\s60,00$/),
      expect.stringMatching(/^Entrega Correios PAC R\$\s24,90$/),
      expect.stringMatching(/^Desconto Pix −menos R\$\s3,00$/),
      expect.stringMatching(/^Total R\$\s81,90$/),
    ])
  })

  test('marcar Cartão depois do Pix: o resumo volta ao Total cheio, sem desconto', () => {
    renderStep()
    act(() => fireEvent.click(radio('Pix')))
    act(() => fireEvent.click(radio('Cartão de crédito')))
    expect((radio('Pix') as HTMLInputElement).checked).toBe(false)
    expect((radio('Cartão de crédito') as HTMLInputElement).checked).toBe(true)
    expect(summaryValues()).toEqual([
      expect.stringMatching(/^Subtotal R\$\s60,00$/),
      expect.stringMatching(/^Entrega Correios PAC R\$\s24,90$/),
      expect.stringMatching(/^Total R\$\s84,90$/),
    ])
  })

  test('a troca de forma muda o Total e o leitor ouve o novo, uma vez', () => {
    renderStep()
    const announcer = document.querySelector('[data-slot="checkout-total-announcer"]')!
    expect(announcer.textContent).toBe('')
    act(() => fireEvent.click(radio('Pix')))
    expect(announcer.textContent).toMatch(/^Total: R\$\s81,90$/)
  })

  test('com o Pix marcado, o painel do Pix aparece; o do cartão segue vazio (Tarefa 16)', () => {
    renderStep()
    act(() => fireEvent.click(radio('Pix')))
    const panels = document.querySelectorAll('[data-slot="payment-panel"]')
    expect(panels).toHaveLength(1)
    expect(panels[0]!.querySelector('[data-slot="pix-panel"]')).toBeTruthy()
    expect(within(methods()!).getByRole('button', { name: 'Gerar código Pix' })).toBeTruthy()
    act(() => fireEvent.click(radio('Cartão de crédito')))
    expect(document.querySelector('[data-slot="payment-panel"]')).toBeNull()
    expect(within(methods()!).queryAllByRole('button')).toEqual([])
  })
})
