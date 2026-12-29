import { act, cleanup, render, screen } from '@testing-library/react'
import { StrictMode, useEffect, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'

import Entrega, { metadata as deliveryMetadata } from '@/app/(app)/checkout/entrega/page'
import Pagamento, { metadata as paymentMetadata } from '@/app/(app)/checkout/pagamento/page'
import { CheckoutStateProvider, useCheckoutState } from '@/components/Checkout/CheckoutState'
import type { CartLineData } from '@/lib/cart/lines'

import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 11, tarefa 17: o checkout sem JavaScript e o foco ao trocar de tela (spec
 * "Telas" 11 e 18). As páginas de verdade (a Entrega com o `DeliveryForm` de verdade);
 * só a guarda é falsa (cada teste diz o estado de cada tela). A troca de tela é a de
 * uma navegação do App Router: a página de antes sai e a nova monta, sob o mesmo
 * estado do checkout (o do layout). A carga nova do documento é a do navegador: o HTML
 * do servidor, hidratado (`hydrate`); o `render` é a chegada por navegação dentro do site.
 */

type Step = 'entrega' | 'pagamento'
type Guard = { status: 'checking' | 'ready' | 'error'; lines: CartLineData[] }

const guard = vi.hoisted(() => ({
  entrega: { status: 'ready', lines: [] } as Guard,
  pagamento: { status: 'checking', lines: [] } as Guard,
}))
vi.mock('@/components/Checkout/useCheckoutGuard', () => ({
  useCheckoutGuard: (step: Step) => guard[step],
}))

// Só compra quem tem conta (D-0036): a conta já entrou (o teste sem login muda `auth.user`).
const auth = vi.hoisted(() => ({
  user: { id: 9, email: 'cliente@exemplo.com.br' } as { id: number; email: string } | null,
}))
vi.mock('@/providers/Auth', () => ({ useAuth: () => auth }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useCart: () => ({ cart: { id: 42 }, refreshCart: async () => undefined }),
  // o bloco da conta (sem login) junta o carrinho depois de entrar; aqui ninguém entra
  useEcommerce: () => ({ clearSession: () => undefined }),
}))
vi.mock('@/components/Checkout/useTurnstile', () => ({
  useTurnstile: () => ({
    getToken: async () => ({ token: null, reason: 'failed' }),
    container: { current: null },
  }),
}))
/** Nenhum Pix aberto: o Pagamento pergunta ao abrir (com a Entrega gravada). */
vi.mock('@/components/Checkout/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/Checkout/api')>()),
  fetchOpenPix: async () => ({ kind: 'none' }),
}))

/** O jsdom não tem `ResizeObserver` (a caixa do Radix mede o input escondido do formulário). */
class NoResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let checkout: ReturnType<typeof useCheckoutState>
function Probe() {
  const state = useCheckoutState()
  useEffect(() => {
    checkout = state
  })
  return null
}

const PAGES: Record<Step, () => ReactNode> = { entrega: Entrega, pagamento: Pagamento }

/** A tela `step` dentro do estado do checkout (o layout), sob o StrictMode do `next dev`. */
const tree = (step: Step) => {
  const Page = PAGES[step]
  return (
    <StrictMode>
      <CheckoutStateProvider>
        <Probe />
        <Page />
      </CheckoutStateProvider>
    </StrictMode>
  )
}

/** A carga nova do documento (endereço aberto direto ou F5): o HTML do servidor, hidratado. */
const hydrate = (step: Step) => {
  const container = document.body.appendChild(document.createElement('div'))
  container.innerHTML = renderToString(tree(step))
  return render(tree(step), { container, hydrate: true })
}

/** Deixa os efeitos e as promessas pendentes terminarem. */
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 10)))

const heading = (name: string) => screen.getByRole('heading', { level: 1, name })
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement

const NOTICE = 'Ative o JavaScript para finalizar a compra.'
const JS_ONLY = '[class~="noscript:hidden"]'

beforeEach(() => {
  auth.user = { id: 9, email: 'cliente@exemplo.com.br' }
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('ResizeObserver', NoResizeObserver)
  guard.entrega = { status: 'ready', lines: [] }
  guard.pagamento = { status: 'checking', lines: [] }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('checkout: títulos por tela', () => {
  test('"Entrega — Finalizar compra" e "Pagamento — Finalizar compra" (o modelo da loja completa)', () => {
    expect(deliveryMetadata.title).toBe('Entrega — Finalizar compra')
    expect(paymentMetadata.title).toBe('Pagamento — Finalizar compra')
  })
})

describe('checkout sem JavaScript (spec "Telas" 18)', () => {
  test.each([
    ['entrega', 'Entrega', 'delivery-skeleton'],
    ['pagamento', 'Pagamento', 'payment-skeleton'],
  ] as const)(
    '%s: o aviso logo abaixo do h1; o esqueleto do HTML do servidor fica escondido',
    (step, title, skeleton) => {
      guard[step] = { status: 'checking', lines: [] }
      const html = renderToString(tree(step))
      // o DOMParser não executa script: o conteúdo do <noscript> vira DOM de verdade
      const doc = new DOMParser().parseFromString(html, 'text/html')
      const noscripts = doc.querySelectorAll('noscript')
      expect(noscripts).toHaveLength(1)
      expect(noscripts[0].textContent).toBe(NOTICE)
      const h1 = doc.querySelector('h1')
      expect(h1?.textContent).toBe(title)
      expect(h1?.nextElementSibling).toBe(noscripts[0])
      expect(noscripts[0].closest(JS_ONLY)).toBeNull()
      expect(doc.querySelector(`[data-slot="${skeleton}"]`)?.closest(JS_ONLY)).toBeTruthy()
      // as etapas são links: seguem à vista
      expect(doc.querySelector('nav')?.closest(JS_ONLY)).toBeNull()
    },
  )

  test('com JavaScript, nenhum estado da tela fica fora do bloco escondido sem ele', async () => {
    for (const status of ['error', 'ready'] as const) {
      guard.entrega = { status, lines: [] }
      render(tree('entrega'))
      await settle()
      const marker =
        status === 'ready'
          ? screen.getByRole('button', { name: 'Continuar para o pagamento' })
          : screen.getByRole('button', { name: /Tentar de novo/ })
      expect([status, marker.closest(JS_ONLY) !== null]).toEqual([status, true])
      cleanup()
    }

    // sem login: o bloco da conta no lugar do formulário
    auth.user = null
    guard.entrega = { status: 'ready', lines: [] }
    render(tree('entrega'))
    await settle()
    expect(
      screen.getByRole('heading', { level: 2, name: 'Entrar' }).closest(JS_ONLY),
    ).not.toBeNull()
    cleanup()
    auth.user = { id: 9, email: 'cliente@exemplo.com.br' }

    // o Pagamento pronto: a Entrega gravada, o resumo e a escolha da forma
    sessionStorage.setItem(
      'checkout',
      JSON.stringify({
        version: 3,
        account: 9,
        email: 'maria@exemplo.com',
        contact: { name: 'Maria da Silva', phone: '11987654321' },
        delivery: {
          postalCode: '20040020',
          street: 'Avenida Rio Branco',
          number: '156',
          district: 'Centro',
          city: 'Rio de Janeiro',
          state: 'RJ',
        },
        shipping: {
          service: 'pac',
          seenCents: 2490,
          minDays: 5,
          maxDays: 7,
          chegaAte: '2026-11-26',
        },
      }),
    )
    for (const status of ['error', 'ready'] as const) {
      guard.pagamento = { status, lines: [] }
      render(tree('pagamento'))
      await settle()
      const marker =
        status === 'ready'
          ? screen.getByRole('radiogroup', { name: 'Forma de pagamento' })
          : screen.getByRole('button', { name: /Tentar de novo/ })
      expect([status, marker.closest(JS_ONLY) !== null]).toEqual([status, true])
      cleanup()
    }
  })
})

describe('checkout: o foco vai ao título da tela nova (spec "Telas" 11)', () => {
  test('carga nova do documento (endereço aberto direto ou F5): nenhum foco; a troca de tela seguinte leva ao h1', async () => {
    for (const [step, next, title] of [
      ['entrega', 'pagamento', 'Pagamento'],
      ['pagamento', 'entrega', 'Entrega'],
    ] as const) {
      const { rerender } = hydrate(step)
      await settle()
      expect([step, document.activeElement]).toEqual([step, document.body])

      rerender(tree(next))
      await settle()
      expect([step, document.activeElement]).toEqual([step, heading(title)])
      cleanup()
    }
  })

  /**
   * A carga nova pelo tipo de navegação do navegador (`PerformanceNavigationTiming.type`) e
   * pelo `document.referrer` (a origem, na política padrão do navegador).
   */
  const loadedBy = (type: NavigationTimingType, referrer: string) => {
    const getEntries = vi
      .spyOn(performance, 'getEntriesByType')
      .mockImplementation((kind) =>
        kind === 'navigation' ? ([{ type }] as unknown as PerformanceEntryList) : [],
      )
    const getReferrer = vi.spyOn(document, 'referrer', 'get').mockReturnValue(referrer)
    onTestFinished(() => {
      getEntries.mockRestore()
      getReferrer.mockRestore()
    })
  }

  // O "Finalizar compra" é um `<a>` (a CSP rígida do checkout pede a carga nova, D-0053).
  test('carga nova por um link do próprio site (o "Finalizar compra"): o h1 da Entrega', async () => {
    loadedBy('navigate', `${location.origin}/carrinho`)
    hydrate('entrega')
    await settle()
    expect(document.activeElement).toBe(heading('Entrega'))
  })

  test.each([
    ['F5', 'reload', `${location.origin}/carrinho`],
    ['voltar do navegador', 'back_forward', `${location.origin}/carrinho`],
    ['endereço digitado', 'navigate', ''],
    ['link de outro site', 'navigate', 'https://outro.exemplo.com/'],
  ] as const)('carga nova pelo %s: nenhum foco', async (_, type, referrer) => {
    loadedBy(type, referrer)
    hydrate('entrega')
    await settle()
    expect(document.activeElement).toBe(document.body)
  })

  // O estado do checkout nasce com a tela (o layout monta junto): não é ele quem diz de onde ela veio.
  test('chegada por navegação dentro do site (o "Finalizar compra" do carrinho): o h1 da Entrega', async () => {
    render(tree('entrega'))
    await settle()
    expect(document.activeElement).toBe(heading('Entrega'))
  })

  test('Entrega → Pagamento → Entrega: o h1 da tela nova, focável só por script', async () => {
    const { rerender } = render(tree('entrega'))
    await settle()

    rerender(tree('pagamento'))
    await settle()
    expect(document.activeElement).toBe(heading('Pagamento'))
    expect(heading('Pagamento').tabIndex).toBe(-1)

    rerender(tree('entrega'))
    await settle()
    expect(document.activeElement).toBe(heading('Entrega'))
    expect(heading('Entrega').tabIndex).toBe(-1)
  })

  // G10c: o pedido de foco é para um campo da Entrega. Se ela não chegou a mostrar o formulário
  // (a guarda ainda conferia e o cliente foi ao Pagamento), o pedido sobra; no Pagamento ele
  // não vale, e o foco não pode cair no `body`.
  test('um pedido de foco que sobrou sem uso não tira o foco do h1 do Pagamento', async () => {
    guard.entrega = { status: 'checking', lines: [] }
    const { rerender } = render(tree('entrega'))
    await settle()
    act(() => checkout.requestFocus('cpf'))

    rerender(tree('pagamento'))
    await settle()
    expect(checkout.peekFocusRequest()).toBe('cpf')
    expect(document.activeElement).toBe(heading('Pagamento'))
  })

  // O `h1` nem passa pelo foco antes do campo: o leitor ouviria o título e logo o campo.
  test.each([
    ['o CPF', 'cpf' as const, 'CPF'],
    [
      'a Cidade recusada',
      {
        field: 'city' as const,
        message: 'Este CEP é de São Paulo — SP. Corrija a cidade e o estado, ou troque o CEP.',
      },
      'Cidade',
    ],
  ])(
    'o pedido de foco do Pagamento vale mais: %s, e o h1 nunca recebe o foco',
    async (_, request, label) => {
      const { rerender } = render(tree('pagamento'))
      await settle()
      act(() => checkout.requestFocus(request))
      const focused: EventTarget[] = []
      const record = (event: FocusEvent) => void focused.push(event.target!)
      document.addEventListener('focus', record, true)
      onTestFinished(() => document.removeEventListener('focus', record, true))
      rerender(tree('entrega'))
      await settle()
      expect(document.activeElement).toBe(field(label))
      expect(focused).not.toContain(heading('Entrega'))
      expect(checkout.peekFocusRequest()).toBeNull()
    },
  )
})
