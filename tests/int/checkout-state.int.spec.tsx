import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import CheckoutLayout from '@/app/(app)/checkout/layout'
import {
  CheckoutStateProvider,
  useCheckoutState,
  type CheckoutData,
} from '@/components/Checkout/CheckoutState'
import { takePurchasedCartNotice } from '@/components/Cart/purchasedCart'
import { PurchasedCartWatch } from '@/components/Cart/PurchasedCartWatch'
import { resetGuestCartResume } from '@/components/Cart/useGuestCartResume'
import { JOIN_STARTED_KEY, retryPendingJoins } from '@/components/Cart/useJoinGuestCart'
import { noteAccountChange } from '@/components/Account/signOutRequest'
import { resetEndedSession } from '@/components/Checkout/endedSession'
import { useCheckoutGuard } from '@/components/Checkout/useCheckoutGuard'
import { cartSummary, type CartLineData } from '@/lib/cart/lines'
import type { CheckoutContact, CheckoutDelivery } from '@/lib/checkout/contract'
import type { Cart } from '@/payload-types'

import {
  FakeEcommerceProvider,
  cartWith,
  product,
  server,
  useFakeCart,
  type CartItem as Item,
} from '../helpers/fakeEcommerce'
import { DropsSavedCartKeysOnMount } from '../helpers/dropsSavedCartKeys'
import { memoryStorage } from '../helpers/memoryStorage'

// O carrinho do provider falso do plugin (como em tests/int/cart-page.int.spec.tsx);
// o estado e as ações do carrinho são os de verdade (`useCartActions`, `useCartState`).
vi.mock('@payloadcms/plugin-ecommerce/client/react', async () => ({
  useCart: (await import('../helpers/fakeEcommerce')).useFakeCart,
  // O `clearSession` da retomada do carrinho de convidado (`useGuestCartResume`).
  useEcommerce: (await import('../helpers/fakeEcommerce')).useFakeCart,
}))
// Só compra quem tem conta (D-0036): a conta já entrou (o teste do login muda `auth.user`).
const auth = vi.hoisted(() => ({
  user: { id: 9, email: 'cliente@exemplo.com.br' } as
    { id: number; email: string } | null | undefined,
  unsure: false,
}))
vi.mock('@/providers/Auth', () => ({ useAuth: () => auth }))

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }))
/** O endereço da tela, para o vigia do carrinho comprado (`PurchasedCartWatch`). */
const nav = vi.hoisted(() => ({ pathname: '/checkout/entrega' }))
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => nav.pathname }))

/**
 * O `useCartState` conhece o carrinho já na hidratação (o real só depois dela):
 * isola a regra da guarda que espera o estado do checkout ser lido.
 */
const cartOnHydration = vi.hoisted(() => ({ known: false }))
vi.mock('@/utilities/useHydrated', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utilities/useHydrated')>()
  return { useHydrated: () => actual.useHydrated() || cartOnHydration.known }
})

/**
 * Etapa 11, tarefa 10: o estado do checkout (dados entre a Entrega e o
 * Pagamento; spec "Telas" 14). No `sessionStorage['checkout']` vai tudo menos o
 * CPF, que fica só em memória.
 */

const KEY = 'checkout'
const CPF = '52998224725'
const EMAIL = 'maria@exemplo.com.br'
const CONTACT: CheckoutContact = { name: 'Maria Silva', phone: '11987654321' }
const DELIVERY: CheckoutDelivery = {
  postalCode: '01310100',
  street: 'Avenida Paulista',
  number: '1000',
  district: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
}
/** O serviço, o valor visto e o prazo da cotação (o prazo é só da tela do Pagamento). */
const SHIPPING = {
  service: 'pac',
  seenCents: 2350,
  minDays: 5,
  maxDays: 7,
  chegaAte: '2026-11-27',
} as const

/** O que a Entrega grava ao continuar (tudo menos o CPF). */
const STORED = {
  version: 3,
  account: 9,
  email: EMAIL,
  contact: CONTACT,
  delivery: DELIVERY,
  shipping: SHIPPING,
  productsConfirm: null,
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <CheckoutStateProvider>{children}</CheckoutStateProvider>
)
const renderState = () => renderHook(() => useCheckoutState(), { wrapper })

const storedRaw = () => sessionStorage.getItem(KEY)

beforeEach(() => {
  auth.user = { id: 9, email: 'cliente@exemplo.com.br' }
  auth.unsure = false
  resetGuestCartResume()
  resetEndedSession()
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.stubGlobal('localStorage', memoryStorage())
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  server.mockReset()
  router.replace.mockReset()
  router.push.mockReset()
  cartOnHydration.known = false
})

describe('useCheckoutState', () => {
  test('começa vazio', () => {
    const { result } = renderState()
    expect(result.current).toMatchObject({
      hydrated: true,
      email: null,
      contact: null,
      cpf: null,
      delivery: null,
      shipping: null,
    })
  })

  test('CPF nunca chega ao sessionStorage (fica só em memória)', () => {
    const { result } = renderState()
    act(() =>
      result.current.save({
        email: EMAIL,
        contact: CONTACT,
        cpf: CPF,
        delivery: DELIVERY,
        shipping: SHIPPING,
      }),
    )
    expect(result.current.cpf).toBe(CPF)
    expect(storedRaw()).not.toContain(CPF)
    expect(JSON.parse(storedRaw()!)).toEqual(STORED)
  })

  // O CPF de carona num objeto inteiro (a tela tem `{ name, phone, cpf }` numa
  // variável só): do contato e do endereço só vão os campos do contrato.
  test.each<[string, Partial<CheckoutData>, object]>([
    ['contact', { contact: { ...CONTACT, cpf: CPF } as CheckoutContact }, { contact: CONTACT }],
    [
      'delivery',
      { delivery: { ...DELIVERY, complement: 'Apto 12', cpf: CPF } as CheckoutDelivery },
      { delivery: { ...DELIVERY, complement: 'Apto 12' } },
    ],
    [
      'shipping',
      { shipping: { ...SHIPPING, cpf: CPF } as CheckoutData['shipping'] },
      { shipping: SHIPPING },
    ],
    [
      'productsConfirm',
      {
        productsConfirm: {
          cents: 9000,
          message: 'O total dos produtos mudou.',
          cpf: CPF,
        } as CheckoutData['productsConfirm'],
      },
      { productsConfirm: { cents: 9000, message: 'O total dos produtos mudou.' } },
    ],
  ])('CPF dentro de `%s` não chega ao sessionStorage', (_field, partial, stored) => {
    const { result } = renderState()
    act(() => result.current.save(partial))
    expect(storedRaw()).not.toContain(CPF)
    expect(JSON.parse(storedRaw()!)).toEqual({
      version: 3,
      account: 9,
      email: null,
      contact: null,
      delivery: null,
      shipping: null,
      productsConfirm: null,
      ...stored,
    })
  })

  test('gravado antes da marca do total (sem a chave) → vale, sem marca', () => {
    const { productsConfirm: _, ...before } = STORED
    sessionStorage.setItem('checkout', JSON.stringify(before))
    const { result } = renderState()
    expect(result.current).toMatchObject({
      email: EMAIL,
      shipping: SHIPPING,
      productsConfirm: null,
    })
  })

  test('save mescla com o que já existe (memória e sessionStorage)', () => {
    const { result } = renderState()
    act(() => result.current.save({ email: EMAIL, cpf: CPF }))
    act(() => result.current.save({ shipping: SHIPPING }))
    expect(result.current).toMatchObject({ email: EMAIL, cpf: CPF, shipping: SHIPPING })
    expect(JSON.parse(storedRaw()!)).toMatchObject({ email: EMAIL, shipping: SHIPPING })
  })

  test('clear apaga a memória (o CPF também) e a chave', () => {
    const { result } = renderState()
    act(() => result.current.save({ email: EMAIL, cpf: CPF, delivery: DELIVERY }))
    act(() => result.current.clear())
    expect(result.current).toMatchObject({ email: null, cpf: null, delivery: null })
    expect(storedRaw()).toBeNull()
  })

  test('F5: lê o que a Entrega gravou, sem o CPF', () => {
    sessionStorage.setItem(KEY, JSON.stringify(STORED))
    const { result } = renderState()
    expect(result.current).toMatchObject({
      hydrated: true,
      email: EMAIL,
      contact: CONTACT,
      delivery: DELIVERY,
      shipping: SHIPPING,
      cpf: null,
    })
  })

  // A chave passada sem valor vale como vazia: sem isso, ela some do JSON gravado e o
  // F5 descartaria a Entrega inteira (o formato gravado exige as 4 chaves).
  test.each<[string, Partial<CheckoutData>]>([
    ['shipping', { shipping: undefined }],
    ['contact', { contact: undefined }],
  ])('`%s` indefinido + F5: o resto da Entrega fica, a chave vem vazia', (field, partial) => {
    const { result, unmount } = renderState()
    act(() =>
      result.current.save({
        email: EMAIL,
        contact: CONTACT,
        delivery: DELIVERY,
        shipping: SHIPPING,
      }),
    )
    act(() => result.current.save(partial))
    expect(result.current[field as keyof CheckoutData]).toBeNull()
    unmount()

    const reloaded = renderState().result
    expect(reloaded.current).toMatchObject({ email: EMAIL, delivery: DELIVERY, [field]: null })
  })

  test('no HTML do servidor (e na hidratação): `hydrated` falso e nada lido', () => {
    sessionStorage.setItem(KEY, JSON.stringify(STORED))
    const seen: unknown[] = []
    function Probe() {
      const state = useCheckoutState()
      seen.push({ hydrated: state.hydrated, email: state.email })
      return null
    }
    renderToString(
      <CheckoutStateProvider>
        <Probe />
      </CheckoutStateProvider>,
    )
    expect(seen).toEqual([{ hydrated: false, email: null }])
  })

  test('formato velho (outra versão) é descartado e apagado', () => {
    sessionStorage.setItem(KEY, JSON.stringify({ ...STORED, version: 0 }))
    const { result } = renderState()
    expect(result.current).toMatchObject({ hydrated: true, email: null, delivery: null })
    expect(storedRaw()).toBeNull()
  })

  // A versão 1 guardava só o serviço e o valor do frete: sem o prazo o Pagamento não monta o
  // resumo da Entrega. Ela é apagada e o checkout começa vazio (volta à Entrega).
  test('formato da versão 1 (frete sem prazo) é descartado e apagado', () => {
    const { minDays: _min, maxDays: _max, chegaAte: _day, ...oldShipping } = SHIPPING
    sessionStorage.setItem(KEY, JSON.stringify({ ...STORED, version: 1, shipping: oldShipping }))
    const { result } = renderState()
    expect(result.current).toMatchObject({ hydrated: true, email: null, shipping: null })
    expect(storedRaw()).toBeNull()
  })

  test.each<[string, object]>([
    ['sem o dia de chegada', { chegaAte: undefined }],
    ['dia de chegada fora do formato', { chegaAte: '27/11/2026' }],
    ['prazo máximo menor que o mínimo', { minDays: 7, maxDays: 5 }],
    ['prazo não inteiro', { minDays: 1.5 }],
  ])('prazo inválido (%s) é descartado e apagado', (_case, change) => {
    sessionStorage.setItem(KEY, JSON.stringify({ ...STORED, shipping: { ...SHIPPING, ...change } }))
    const { result } = renderState()
    expect(result.current.shipping).toBeNull()
    expect(storedRaw()).toBeNull()
  })

  test('formato corrompido (JSON quebrado ou campo inválido) é descartado e apagado', () => {
    for (const raw of [
      '{quebrado',
      JSON.stringify({ ...STORED, shipping: { ...SHIPPING, service: 'x' } }),
    ]) {
      sessionStorage.setItem(KEY, raw)
      const { result, unmount } = renderState()
      expect(result.current.shipping).toBeNull()
      expect(storedRaw()).toBeNull()
      unmount()
    }
  })

  test('sessionStorage que lança → funciona só em memória', () => {
    const denied = () => {
      throw new DOMException('O acesso ao armazenamento foi negado.', 'SecurityError')
    }
    vi.stubGlobal('sessionStorage', { getItem: denied, setItem: denied, removeItem: denied })
    const { result } = renderState()
    expect(result.current.hydrated).toBe(true)
    act(() => result.current.save({ email: EMAIL, delivery: DELIVERY }))
    expect(result.current).toMatchObject({ email: EMAIL, delivery: DELIVERY })
    act(() => result.current.clear())
    expect(result.current.email).toBeNull()
  })

  test('pedido de foco no CPF vale uma vez só', () => {
    const { result } = renderState()
    expect(result.current.takeFocusRequest()).toBeNull()
    act(() => result.current.requestFocus('cpf'))
    expect(result.current.takeFocusRequest()).toBe('cpf')
    expect(result.current.takeFocusRequest()).toBeNull()
  })

  test('fora do provider: erro claro', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => renderHook(() => useCheckoutState())).toThrow(/CheckoutStateProvider/)
  })
})

const vela = (inventory = 10): Item =>
  ({
    id: 'linha-vela',
    product: { ...product(3, 'Vela de sete dias'), inventory },
    quantity: 1,
  }) as unknown as Item

const OK_CART = cartWith(vela())
/** O mesmo carrinho depois de pago: o webhook marcou a compra (`settle.ts`). */
const PURCHASED_CART: Cart = { ...OK_CART, purchasedAt: '2026-11-20T10:00:00.000Z' }

type Step = Parameters<typeof useCheckoutGuard>[0]
/** O que o teste usa do provider falso do plugin. */
type RefreshableCart = { refreshCart: () => Promise<void> }
type Options = NonNullable<Parameters<typeof useCheckoutGuard>[1]>

/**
 * O provider do plugin com `cart` (sem ele: nenhum carrinho salvo), o vigia do carrinho
 * comprado, como na loja (`src/providers`), e o estado do checkout.
 */
function shopWrapper(cart?: Cart) {
  return function Shop({ children }: { children: ReactNode }) {
    return (
      <FakeEcommerceProvider initial={cart}>
        <PurchasedCartWatch>
          <CheckoutStateProvider>{children}</CheckoutStateProvider>
        </PurchasedCartWatch>
      </FakeEcommerceProvider>
    )
  }
}

/** A guarda numa tela, com o estado do checkout ao lado (o mesmo provider). */
function renderGuard(step: Step, { cart, ...options }: Options & { cart?: Cart } = {}) {
  nav.pathname = `/checkout/${step}`
  return renderHook(
    (props: { step: Step; options: Options }) => ({
      guard: useCheckoutGuard(props.step, props.options),
      checkout: useCheckoutState(),
    }),
    { initialProps: { step, options }, wrapper: shopWrapper(cart) },
  )
}

/** A Entrega gravou tudo (no `sessionStorage`, como faz ao continuar); o CPF não fica lá. */
const deliverySaved = (stored: object = STORED) =>
  sessionStorage.setItem(KEY, JSON.stringify(stored))

describe('useCheckoutGuard — o carrinho', () => {
  test('vazio → /carrinho (replace, nunca push)', () => {
    const { result } = renderGuard('entrega')
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
    expect(router.push).not.toHaveBeenCalled()
    expect(result.current.guard.status).toBe('checking')
  })

  // P-1149: o carrinho da conta (sem o segredo do convidado) comprado sai como o de convidado;
  // na carga nova o plugin abre o carrinho aberto mais novo da conta (D-0049).
  test('comprado (`purchasedAt`), carrinho da conta → a chave sai e o /carrinho abre numa carga nova, com o aviso; o roteador não é usado', () => {
    const replace = vi.fn<(url: string) => void>()
    vi.stubGlobal('location', { replace, pathname: '/checkout/entrega', search: '' })
    localStorage.setItem('cart', '1')
    const { result } = renderGuard('entrega', { cart: PURCHASED_CART })
    expect(result.current.guard.status).toBe('checking')
    expect(replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
    expect(router.replace).not.toHaveBeenCalled()
    expect(localStorage.getItem('cart')).toBeNull()
    expect(takePurchasedCartNotice()).toBe(true)
    window.dispatchEvent(new Event('pagehide'))
  })
  test('com linha que não pode ser paga (sem estoque) → /carrinho', () => {
    renderGuard('entrega', { cart: cartWith(vela(0)) })
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
  })

  test('carrinho que pode ser pago: a Entrega abre, com as linhas', () => {
    const { result } = renderGuard('entrega', { cart: OK_CART })
    expect(router.replace).not.toHaveBeenCalled()
    expect(result.current.guard.status).toBe('ready')
    expect(result.current.guard.lines.map((line) => [line.title, line.status])).toEqual([
      ['Vela de sete dias', 'ok'],
    ])
  })

  test('carregando: espera (`checking`), sem redirecionar', () => {
    localStorage.setItem('cart', '1')
    server.mockImplementation(() => new Promise<Cart>(() => {}))
    const { result } = renderGuard('pagamento')
    expect(result.current.guard.status).toBe('checking')
    expect(router.replace).not.toHaveBeenCalled()
  })

  test('não chegou no prazo: `error`, sem redirecionar', () => {
    vi.useFakeTimers()
    localStorage.setItem('cart', '1')
    server.mockImplementation(() => new Promise<Cart>(() => {}))
    const { result } = renderGuard('pagamento')
    act(() => vi.advanceTimersByTime(10_000))
    expect(result.current.guard.status).toBe('error')
    expect(router.replace).not.toHaveBeenCalled()
  })
})

/**
 * A sessão acabou sem o "Sair", e a página do checkout recarregou: o aparelho ainda guarda o
 * carrinho da conta (a chave `cart` do plugin, sem o segredo que só o de convidado tem), que o
 * visitante não consegue ler. Os itens seguem na conta: a Entrega pede para entrar de novo.
 */
describe('useCheckoutGuard — a sessão que acabou com o carrinho da conta no aparelho', () => {
  beforeEach(() => {
    auth.user = null
    localStorage.setItem('cart', '7')
    // O plugin ainda tenta ler o carrinho salvo (e não consegue).
    server.mockImplementation(() => new Promise<Cart>(() => {}))
  })

  test('na Entrega: `sessionEnded`, sem esperar o carrinho e sem ir ao /carrinho', () => {
    const { result } = renderGuard('entrega')
    expect(result.current.guard.status).toBe('sessionEnded')
    expect(router.replace).not.toHaveBeenCalled()
  })

  test('na Entrega, o plugin descarta a chave do carrinho que não leu: segue `sessionEnded`', () => {
    const { result, rerender } = renderGuard('entrega')
    localStorage.removeItem('cart')
    rerender({ step: 'entrega', options: {} })
    expect(result.current.guard.status).toBe('sessionEnded')
    expect(router.replace).not.toHaveBeenCalled()
  })

  test('no Pagamento: vai à Entrega, que pede para entrar', () => {
    const { result } = renderGuard('pagamento')
    expect(result.current.guard.status).toBe('checking')
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
  })

  test('entrou pelo bloco da conta: segue `sessionEnded` (o bloco no lugar) até a página abrir de novo', () => {
    const { result, rerender } = renderGuard('entrega')
    auth.user = { id: 9, email: 'cliente@exemplo.com.br' }
    rerender({ step: 'entrega', options: {} })
    expect(result.current.guard.status).toBe('sessionEnded')
    expect(router.replace).not.toHaveBeenCalled()
  })

  test('com a sessão ainda conferida: espera', () => {
    auth.user = undefined
    const { result } = renderGuard('entrega')
    expect(result.current.guard.status).toBe('checking')
    expect(router.replace).not.toHaveBeenCalled()
  })

  test.each([
    [
      'carrinho de convidado (a chave com o segredo)',
      () => localStorage.setItem('cart_secret', 's'),
    ],
    ['a conta saiu pelo "Sair" depois da carga', () => noteAccountChange({ left: true })],
    ['nenhum carrinho salvo', () => localStorage.removeItem('cart')],
    // "Não sei" não é "a sessão acabou": a tela não afirma o que o servidor não disse (P-2463).
    [
      'as leituras da conta falharam todas (visitante sem certeza)',
      () => {
        auth.unsure = true
      },
    ],
  ])('não é sessão que acabou: %s → a regra do carrinho vazio (/carrinho)', async (_case, set) => {
    if (_case.startsWith('a conta saiu')) {
      // A carga viu o carrinho da conta; o "Sair" veio depois, e levou o carrinho do aparelho.
      const { result, rerender } = renderGuard('entrega')
      expect(result.current.guard.status).toBe('sessionEnded')
      set()
      localStorage.removeItem('cart')
      rerender({ step: 'entrega', options: {} })
      await waitFor(() => expect(router.replace).toHaveBeenCalledExactlyOnceWith('/carrinho'))
      return
    }
    set()
    server.mockReset()
    server.mockImplementation(async () => {
      throw new Error('recusado')
    })
    const { result } = renderGuard('entrega')
    expect(result.current.guard.status).not.toBe('sessionEnded')
    localStorage.removeItem('cart')
    localStorage.removeItem('cart_secret')
    await waitFor(() => expect(router.replace).toHaveBeenCalledExactlyOnceWith('/carrinho'))
  })

  test('com itens no carrinho do aparelho (a visitante escolheu de novo, na mesma carga): a etapa segue a regra de sempre', () => {
    const { result } = renderGuard('entrega', { cart: OK_CART })
    expect(result.current.guard.status).toBe('ready')
  })
})

/**
 * A página recarregou entre o login e a junção do carrinho: a conta abre o checkout já logada,
 * com o carrinho de convidado anotado antes do login e ainda por juntar (`useGuestCartResume`).
 */
describe('useCheckoutGuard — o carrinho de convidado que a entrada não chegou a juntar', () => {
  const noteGuest = () =>
    localStorage.setItem(
      JOIN_STARTED_KEY,
      JSON.stringify({ cartID: '41', secret: 's41', savedAt: Date.now() }),
    )
  const joined = () => new Response(JSON.stringify({ ok: true, cartID: 7, adjusted: false }))
  let join: ReturnType<typeof vi.fn>
  let assign: ReturnType<typeof vi.fn>
  /** A rota responde só quando o teste manda: as junções da loja andam em fila, uma por vez. */
  let answerJoin: (response: Response) => void
  beforeEach(() => {
    join = vi.fn(() => new Promise<Response>((resolve) => (answerJoin = resolve)))
    vi.stubGlobal('fetch', join)
    assign = vi.fn()
    vi.stubGlobal('location', { assign, pathname: '/checkout/entrega', search: '' })
  })

  test.each(['entrega', 'pagamento'] as const)(
    'na etapa %s, enquanto junta: espera (`checking`), sem redirecionar, mesmo com o carrinho vazio',
    async (step) => {
      noteGuest()
      // A conta sem carrinho: o provider nada tem a mostrar, e a guarda iria ao /carrinho.
      const { result } = renderGuard(step)
      expect(result.current.guard.status).toBe('checking')
      await waitFor(() => expect(join).toHaveBeenCalledTimes(1))
      expect(router.replace).not.toHaveBeenCalled()
      // Juntou: a página abre de novo, inteira, e até lá nada redireciona.
      answerJoin(joined())
      await waitFor(() => expect(assign).toHaveBeenCalledTimes(1))
      expect(result.current.guard.status).toBe('checking')
      expect(router.replace).not.toHaveBeenCalled()
    },
  )

  test('enquanto junta, o carrinho do aparelho (o de convidado, ou outro da conta) não abre a etapa; juntou, a mesma página abre de novo', async () => {
    noteGuest()
    const { result } = renderGuard('entrega', { cart: OK_CART })
    expect(result.current.guard.status).toBe('checking')
    await waitFor(() => expect(join).toHaveBeenCalledTimes(1))
    answerJoin(joined())
    await waitFor(() => expect(assign).toHaveBeenCalledExactlyOnceWith('/checkout/entrega'))
    expect(result.current.guard.status).toBe('checking')
    expect(router.replace).not.toHaveBeenCalled()
  })

  // A conta não tem itens seus no aparelho: nunca o carrinho vazio (os itens existem, só não
  // entraram), e a tela da falha fica no lugar enquanto tenta de novo.
  test.each([
    ['sem carrinho no aparelho (a entrada que falhou o tirou)', undefined],
    ['com o aparelho ainda no carrinho de convidado', { ...OK_CART, id: 41 }],
  ])(
    'não deu para juntar, %s: `joinFailed`, sem redirecionar; `retryJoin` tenta com a tela no lugar e junta',
    async (_name, cart) => {
      noteGuest()
      join.mockImplementation(async () => new Response('{}', { status: 503 }))
      const { result } = renderGuard('pagamento', { cart })
      await waitFor(() => expect(result.current.guard.status).toBe('joinFailed'))
      expect(result.current.guard.joinRetrying).toBe(false)
      expect(router.replace).not.toHaveBeenCalled()
      expect(assign).not.toHaveBeenCalled()
      join.mockImplementation(() => new Promise<Response>((resolve) => (answerJoin = resolve)))
      act(() => result.current.guard.retryJoin())
      expect(result.current.guard).toMatchObject({ status: 'joinFailed', joinRetrying: true })
      await waitFor(() => expect(join).toHaveBeenCalledTimes(2))
      answerJoin(joined())
      await waitFor(() => expect(assign).toHaveBeenCalledTimes(1))
      expect(result.current.guard.status).toBe('checking')
      expect(router.replace).not.toHaveBeenCalled()
    },
  )

  test('não deu para juntar, com o aparelho já no carrinho da conta, com itens: a etapa abre com ele, sem travar a compra', async () => {
    noteGuest()
    join.mockImplementation(async () => new Response('{}', { status: 503 }))
    const { result } = renderGuard('entrega', { cart: OK_CART })
    expect(result.current.guard.status).toBe('checking')
    await waitFor(() => expect(result.current.guard.status).toBe('ready'))
    expect(router.replace).not.toHaveBeenCalled()
    expect(assign).not.toHaveBeenCalled()
  })

  // A leitura da sessão que não responde não pode esconder o erro do carrinho para sempre.
  test('a sessão ainda conferida e o carrinho que não chegou no prazo: `error`, não o esqueleto sem fim', () => {
    vi.useFakeTimers()
    noteGuest()
    auth.user = undefined
    localStorage.setItem('cart', '1')
    server.mockImplementation(() => new Promise<Cart>(() => {}))
    const { result } = renderGuard('entrega')
    expect(result.current.guard.status).toBe('checking')
    act(() => vi.advanceTimersByTime(10_000))
    expect(result.current.guard.status).toBe('error')
    expect(join).not.toHaveBeenCalled()
  })

  test('a conta entrou pelo bloco da Entrega: quem junta é a entrada; a guarda segue pronta e não pergunta', async () => {
    auth.user = null
    noteGuest()
    join.mockImplementation(async () => new Response('{}', { status: 503 }))
    const { result, rerender } = renderGuard('entrega', { cart: OK_CART })
    expect(result.current.guard.status).toBe('ready')
    auth.user = { id: 9, email: 'cliente@exemplo.com.br' }
    rerender({ step: 'entrega', options: {} })
    expect(result.current.guard).toMatchObject({ status: 'ready', signingIn: true })
    // As junções andam em fila: a da guarda, se existisse, teria ido à rota antes desta voltar.
    await retryPendingJoins(9)
    expect(join).not.toHaveBeenCalled()
  })

  test('sem anotação: nada muda (a etapa abre, e nada é perguntado)', () => {
    const { result } = renderGuard('entrega', { cart: OK_CART })
    expect(result.current.guard.status).toBe('ready')
    expect(join).not.toHaveBeenCalled()
  })
})

/**
 * F5 na Entrega: o HTML do servidor e a hidratação; devolve o `status` de cada desenho. As
 * chaves salvas saem ao montar (`DropsSavedCartKeysOnMount`, o StrictMode do dev), com o
 * login (`useAuth`, `null`) já respondido.
 */
function reloadDelivery() {
  nav.pathname = '/checkout/entrega'
  const statuses: string[] = []
  function DeliveryPage() {
    statuses.push(useCheckoutGuard('entrega').status)
    return null
  }
  const page = (
    <DropsSavedCartKeysOnMount>
      <FakeEcommerceProvider>
        <PurchasedCartWatch>
          <CheckoutStateProvider>
            <DeliveryPage />
          </CheckoutStateProvider>
        </PurchasedCartWatch>
      </FakeEcommerceProvider>
    </DropsSavedCartKeysOnMount>
  )
  const container = document.createElement('div')
  container.innerHTML = renderToString(page)
  document.body.append(container)
  statuses.length = 0
  render(page, { container, hydrate: true })
  return statuses
}

describe('useCheckoutGuard — F5 com o carrinho salvo', () => {
  test('a chave apagada ao montar (StrictMode do dev), carrinho ainda chegando: espera, sem redirecionar; abre quando ele chega', async () => {
    localStorage.setItem('cart', '1')
    let arrive: (cart: Cart) => void = () => {}
    server.mockImplementation(() => new Promise<Cart>((resolve) => (arrive = resolve)))
    const statuses = reloadDelivery()
    expect(server).toHaveBeenCalledExactlyOnceWith('restore')
    expect(localStorage.getItem('cart')).toBeNull()
    expect(statuses.at(-1)).toBe('checking')
    expect(router.replace).not.toHaveBeenCalled()

    await act(async () => arrive(OK_CART))
    expect(statuses.at(-1)).toBe('ready')
    expect(router.replace).not.toHaveBeenCalled()
  })

  test('sem carrinho salvo: /carrinho', () => {
    reloadDelivery()
    expect(server).not.toHaveBeenCalled()
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
  })
})

/**
 * O GRAVE da revisão da rodada 11D: o carrinho de convidado já comprado (a Confirmação não
 * chegou a ver o `pago`) ficava no navegador, e o cliente rodava entre a Entrega, o 409 do
 * pagamento e o `/carrinho` com os mesmos itens. Com `purchasedAt` no carrinho lido, a
 * guarda o tira do navegador (as chaves do plugin) e abre o `/carrinho` numa carga nova
 * (`location.replace`: o provider do plugin começa sem carrinho), com o aviso marcado.
 */
describe('useCheckoutGuard — o carrinho de convidado já comprado sai do navegador', () => {
  let replace: ReturnType<typeof vi.fn<(url: string) => void>>
  const saveGuestCart = () => {
    localStorage.setItem('cart', '1')
    localStorage.setItem('cart_secret', 'segredo-do-convidado')
  }
  const savedKeys = () => [localStorage.getItem('cart'), localStorage.getItem('cart_secret')]

  /** Outra aba montou um carrinho novo: as chaves do navegador passam a ser as dele. */
  const saveNewCart = () => {
    localStorage.setItem('cart', '2')
    localStorage.setItem('cart_secret', 'segredo-novo')
  }

  beforeEach(() => {
    replace = vi.fn<(url: string) => void>()
    vi.stubGlobal('location', { replace, pathname: '/checkout/entrega', search: '' })
    saveGuestCart()
  })

  // A página "saiu": a guarda da saída (uma vez) de um teste não sobra para o próximo.
  afterEach(() => void window.dispatchEvent(new Event('pagehide')))

  /**
   * O Important da revisão da correção 1: a aba que ainda tem o carrinho comprado na memória
   * apagava as chaves do navegador mesmo quando elas já eram de um carrinho novo, montado
   * noutra aba. As chaves só saem quando a chave `cart` é a do carrinho comprado.
   */
  test('a chave já é de outro carrinho (montado noutra aba) → nada sai, nem ao sair; a aba recarrega no lugar, sem o aviso', async () => {
    saveNewCart()
    const { result } = renderGuard('entrega', { cart: PURCHASED_CART })
    expect(savedKeys()).toEqual(['2', 'segredo-novo'])
    // Nunca fica no esqueleto: a carga nova mostra o carrinho atual. O vigia confere a
    // chave de novo depois dos efeitos do desenho (o plugin pode ainda não ter gravado).
    expect(result.current.guard.status).toBe('checking')
    await act(async () => {})
    expect(replace).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
    expect(router.replace).not.toHaveBeenCalled()
    expect(takePurchasedCartNotice()).toBe(false)
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual(['2', 'segredo-novo'])
  })

  test('outra aba monta um carrinho novo entre a saída das chaves e a saída da página → o novo fica', () => {
    renderGuard('entrega', { cart: PURCHASED_CART })
    expect(savedKeys()).toEqual([null, null])
    saveNewCart()
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual(['2', 'segredo-novo'])
  })

  test.each<Step>(['entrega', 'pagamento'])(
    'na tela "%s": as chaves saem, o /carrinho abre numa carga nova com o aviso marcado, e o roteador não é usado',
    (step) => {
      const { result } = renderGuard(step, { cart: PURCHASED_CART })
      expect(savedKeys()).toEqual([null, null])
      expect(replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
      expect(router.replace).not.toHaveBeenCalled()
      expect(result.current.guard.status).toBe('checking')
      // O aviso vale uma vez (o `/carrinho` o mostra ao abrir).
      expect(takePurchasedCartNotice()).toBe(true)
      expect(takePurchasedCartNotice()).toBe(false)
    },
  )

  test('carrinho não comprado nunca sai: as chaves, a tela e o aviso ficam como estão', () => {
    const { result } = renderGuard('entrega', { cart: { ...OK_CART, purchasedAt: null } })
    expect(result.current.guard.status).toBe('ready')
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
    expect(replace).not.toHaveBeenCalled()
    expect(router.replace).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
    expect(takePurchasedCartNotice()).toBe(false)
  })

  // O 409 do pagamento faz o painel ler o carrinho de novo (`refreshCart`): é aí que a
  // tela aberta antes da compra descobre que ele já foi comprado.
  test('o carrinho lido de novo chega comprado (depois do 409 do pagamento) → sai do mesmo jeito', async () => {
    server.mockImplementation(async (action) => {
      if (action === 'refresh') return PURCHASED_CART
      throw new Error(`pedido inesperado: ${action}`)
    })
    nav.pathname = '/checkout/entrega'
    const { result } = renderHook(
      () => ({ guard: useCheckoutGuard('entrega'), plugin: useFakeCart() as RefreshableCart }),
      { wrapper: shopWrapper(OK_CART) },
    )
    expect(result.current.guard.status).toBe('ready')
    expect(replace).not.toHaveBeenCalled()

    await act(() => result.current.plugin.refreshCart())
    expect(savedKeys()).toEqual([null, null])
    expect(replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
    expect(router.replace).not.toHaveBeenCalled()
    expect(result.current.guard.status).toBe('checking')
  })

  // A recarga da saída não veio (cancelada com Esc): a tela não fica no esqueleto para sempre.
  test.each<[Step]>([['entrega'], ['pagamento']])(
    'em %s, a saída do carrinho comprado não aconteceu em 30 s → `error` (a tela mostra "recarregar")',
    (step) => {
      vi.useFakeTimers()
      try {
        deliverySaved()
        const { result } = renderGuard(step, { cart: PURCHASED_CART })
        expect(result.current.guard.status).toBe('checking')
        expect(replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
        act(() => void vi.advanceTimersByTime(29_999))
        expect(result.current.guard.status).toBe('checking')
        act(() => void vi.advanceTimersByTime(1))
        expect(result.current.guard.status).toBe('error')
        expect(router.replace).not.toHaveBeenCalled()
      } finally {
        vi.useRealTimers()
      }
    },
  )

  /**
   * O Pix pago no app do banco, e o cliente volta à aba do Pagamento: o carrinho é lido de
   * novo (comprado) na mesma hora em que a espera confere o estado. Com um pagamento
   * acompanhado pela tela (`paying`), quem age é a espera, que leva à Confirmação (lá o
   * carrinho sai, e o cliente vê o número do pedido): a guarda não tira ninguém do lugar.
   */
  test.each<[string, Cart]>([
    ['com as linhas ainda à venda', PURCHASED_CART],
    // A compra levou a última unidade: a linha relida já não pode ser paga.
    ['com a linha sem estoque', { ...cartWith(vela(0)), purchasedAt: PURCHASED_CART.purchasedAt }],
  ])(
    'no Pagamento com um pagamento acompanhado (`paying`), o carrinho comprado %s fica e a tela segue pronta; a espera acabou sem confirmação → sai',
    (_case, cart) => {
      deliverySaved()
      const { result, rerender } = renderGuard('pagamento', {
        cart,
        pixReopen: 'available',
        paying: true,
      })
      expect(result.current.guard.status).toBe('ready')
      expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
      expect(replace).not.toHaveBeenCalled()
      expect(router.replace).not.toHaveBeenCalled()
      expect(takePurchasedCartNotice()).toBe(false)

      rerender({ step: 'pagamento', options: { pixReopen: 'none', paying: false } })
      expect(savedKeys()).toEqual([null, null])
      expect(replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
      expect(router.replace).not.toHaveBeenCalled()
      expect(result.current.guard.status).toBe('checking')
    },
  )

  test('`paying` só segura o carrinho comprado: o não comprado com linha que não pode ser paga → /carrinho', () => {
    renderGuard('pagamento', { cart: cartWith(vela(0)), paying: true })
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
    expect(replace).not.toHaveBeenCalled()
  })

  // Decisão do dono (24/12/2026): o Pix já gerado não muda por uma opção que sumiu do painel.
  describe('a variação do carrinho perdeu uma opção (a cor)', () => {
    const type = (id: number, label: string) => ({ id, label, name: label.toLowerCase() })
    const sale = { _status: 'published', priceInBRLEnabled: true, priceInBRL: 2490, inventory: 5 }
    const withoutColor = cartWith({
      id: 'linha-guia',
      product: {
        ...product(4, 'Guia de Ogum'),
        enableVariants: true,
        variantTypes: [type(1, 'Cor'), type(2, 'Tamanho')],
      },
      variant: {
        ...sale,
        id: 9,
        product: 4,
        options: [{ id: 21, variantType: 2, label: 'Grande', value: 'grande' }],
      },
      quantity: 1,
    } as unknown as Item)

    test.each<[string, Options]>([
      ['com o Pix à vista', { pixReopen: 'available', paying: true }],
      ['enquanto pergunta pelo Pix aberto (F5)', { pixReopen: 'checking' }],
      ['com o limite de perguntas pelo Pix aberto', { pixReopen: 'limited' }],
    ])('%s → a tela e o total ficam', (_, options) => {
      deliverySaved()
      const { result } = renderGuard('pagamento', { cart: withoutColor, ...options })
      expect(result.current.guard.lines[0]!.status).toBe('ok')
      expect(cartSummary(result.current.guard.lines).subtotalCents).toBe(2490)
      expect(router.replace).not.toHaveBeenCalled()
    })

    test('sem Pix para acompanhar → o /carrinho, que mostra o motivo', () => {
      deliverySaved()
      const { result, rerender } = renderGuard('pagamento', {
        cart: withoutColor,
        pixReopen: 'available',
        paying: true,
      })
      rerender({ step: 'pagamento', options: { pixReopen: 'none', paying: false } })
      expect(result.current.guard.lines[0]!.status).toBe('unavailable')
      expect(router.replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
    })
  })

  /**
   * O Important do `/code-review` do item (a) da Arrumação: na espera acima, o carrinho
   * relido chega comprado e com o estoque que a própria compra baixou; a linha virava
   * "acima do estoque" (ou "Indisponível") e saía do Subtotal: o resumo e os totais do
   * Pagamento caíam para R$ 0,00 enquanto a tela esperava. Enquanto a guarda segura o
   * carrinho comprado, as linhas são as da última vez em que ele podia ser pago.
   */
  describe('as linhas na espera do pagamento (`paying` com o carrinho comprado)', () => {
    /** `quantity` velas (R$ 24,90 cada) numa linha, com `inventory` no estoque. */
    const velas = (quantity: number, inventory: number): Item => ({ ...vela(inventory), quantity })
    const boughtAt = PURCHASED_CART.purchasedAt

    /** A guarda do Pagamento (Pix reaberto: sem pedir o CPF) com o carrinho que o teste relê. */
    function renderPaying(cart: Cart, paying: boolean) {
      deliverySaved()
      nav.pathname = '/checkout/pagamento'
      return renderHook(
        (props: { paying: boolean }) => ({
          guard: useCheckoutGuard('pagamento', { pixReopen: 'available', paying: props.paying }),
          plugin: useFakeCart() as RefreshableCart,
        }),
        { initialProps: { paying }, wrapper: shopWrapper(cart) },
      )
    }
    /** O carrinho lido de novo (a aba volta à vista; o 409 do pagamento) chega assim. */
    const readAgain = async (result: { current: { plugin: RefreshableCart } }, cart: Cart) => {
      server.mockImplementation(async (action) => {
        if (action === 'refresh') return cart
        throw new Error(`pedido inesperado: ${action}`)
      })
      await act(() => result.current.plugin.refreshCart())
    }
    const shown = (lines: CartLineData[]) =>
      lines.map(({ status, quantity, lineCents }) => ({ status, quantity, lineCents }))

    test.each<[string, number, CartLineData['status']]>([
      // Estoque 3, compra de 2: sobra 1, e a linha de 2 fica acima do estoque.
      ['acima do estoque', 1, 'overStock'],
      // A compra levou as últimas 2 unidades.
      ['indisponível', 0, 'unavailable'],
    ])(
      'o carrinho relido comprado, com a linha %s pela própria compra → as linhas e o Subtotal seguem os de antes; acabada a espera, valem as de agora',
      async (_case, left, status) => {
        const { result, rerender } = renderPaying(cartWith(velas(2, 2 + left)), true)
        const before = result.current.guard.lines
        expect(shown(before)).toEqual([{ status: 'ok', quantity: 2, lineCents: 4980 }])

        await readAgain(result, { ...cartWith(velas(2, left)), purchasedAt: boughtAt })
        expect(result.current.guard.status).toBe('ready')
        expect(result.current.guard.lines).toEqual(before)
        expect(cartSummary(result.current.guard.lines).subtotalCents).toBe(4980)
        expect(replace).not.toHaveBeenCalled()
        expect(router.replace).not.toHaveBeenCalled()

        // A espera acabou sem confirmação: o carrinho comprado sai, julgado pelo estoque de agora.
        rerender({ paying: false })
        expect(result.current.guard.status).toBe('checking')
        expect(shown(result.current.guard.lines)).toEqual([
          { status, quantity: 2, lineCents: 4980 },
        ])
        expect(replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
      },
    )

    // Fora da espera de um carrinho comprado, nada muda: a regra do item (a) e a guarda.
    test.each<[string, boolean]>([
      ['sem `paying`', false],
      ['com `paying`', true],
    ])(
      '%s, o carrinho relido NÃO comprado com a linha acima do estoque → a linha de agora, fora do Subtotal, e o /carrinho',
      async (_case, paying) => {
        const { result } = renderPaying(cartWith(velas(2, 3)), paying)
        expect(result.current.guard.status).toBe('ready')

        await readAgain(result, cartWith(velas(2, 1)))
        expect(shown(result.current.guard.lines)).toEqual([
          { status: 'overStock', quantity: 2, lineCents: 4980 },
        ])
        expect(cartSummary(result.current.guard.lines).subtotalCents).toBe(0)
        expect(result.current.guard.status).toBe('checking')
        expect(router.replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
        expect(replace).not.toHaveBeenCalled()
      },
    )

    // O carrinho mudado noutra aba com o código Pix à vista: a tentativa nova manda o
    // total do carrinho de agora. Só o comprado fica como estava, no último valor pronto.
    test('com `paying`, o carrinho não comprado que muda segue o de agora; comprado depois, fica nesse último', async () => {
      const { result } = renderPaying(cartWith(velas(2, 4)), true)
      await readAgain(result, cartWith(velas(3, 4)))
      expect(result.current.guard.status).toBe('ready')
      expect(shown(result.current.guard.lines)).toEqual([
        { status: 'ok', quantity: 3, lineCents: 7470 },
      ])

      await readAgain(result, { ...cartWith(velas(3, 1)), purchasedAt: boughtAt })
      expect(result.current.guard.status).toBe('ready')
      expect(shown(result.current.guard.lines)).toEqual([
        { status: 'ok', quantity: 3, lineCents: 7470 },
      ])
    })
  })

  test('o plugin regrava as chaves antes de a página sair → elas saem de novo ao sair', () => {
    renderGuard('entrega', { cart: PURCHASED_CART })
    saveGuestCart()
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual([null, null])
  })

  test('F5 no dev (as chaves apagadas ao montar) e o carrinho salvo chega comprado → sai mesmo assim', async () => {
    let arrive: (cart: Cart) => void = () => {}
    server.mockImplementation(() => new Promise<Cart>((resolve) => (arrive = resolve)))
    const statuses = reloadDelivery()
    expect(savedKeys()).toEqual([null, null])
    expect(replace).not.toHaveBeenCalled()

    // Nesse instante a chave não existe: não é "outro carrinho", é o comprado.
    await act(async () => arrive(PURCHASED_CART))
    expect(replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
    expect(router.replace).not.toHaveBeenCalled()
    expect(statuses.at(-1)).toBe('checking')
    expect(takePurchasedCartNotice()).toBe(true)
    // O plugin regrava as chaves do comprado logo depois: elas saem quando a página sai.
    saveGuestCart()
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual([null, null])
  })

  test('`sessionStorage` bloqueado → o carrinho sai do mesmo jeito, só sem o aviso', () => {
    const denied = () => {
      throw new DOMException('O acesso ao armazenamento foi negado.', 'SecurityError')
    }
    vi.stubGlobal('sessionStorage', { getItem: denied, setItem: denied, removeItem: denied })
    renderGuard('entrega', { cart: PURCHASED_CART })
    expect(savedKeys()).toEqual([null, null])
    expect(replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
    expect(takePurchasedCartNotice()).toBe(false)
  })
})

describe('useCheckoutGuard — o Pagamento', () => {
  test('a regra do carrinho vem antes: carrinho inválido e entrega incompleta → /carrinho', () => {
    renderGuard('pagamento', { cart: cartWith(vela(0)) })
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
  })

  test('nada gravado (entrou direto no Pagamento) → /checkout/entrega, sem pedido de foco', () => {
    const { result } = renderGuard('pagamento', { cart: OK_CART })
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
    expect(result.current.checkout.takeFocusRequest()).toBeNull()
  })

  // Cada parte da "entrega completa" sozinha: o resto completo e o CPF em memória.
  test.each<[string, Partial<CheckoutData>]>([
    ['e-mail inválido', { email: 'maria@' }],
    ['contato incompleto', { contact: { name: 'Maria', phone: CONTACT.phone } }],
    ['endereço incompleto', { delivery: { ...DELIVERY, street: '' } }],
    ['sem frete escolhido', { shipping: null }],
    ['frete indefinido', { shipping: undefined }],
    ['frete sem formato', { shipping: {} as CheckoutData['shipping'] }],
  ])('entrega incompleta (%s) → /checkout/entrega, sem pedido de foco', (_case, change) => {
    deliverySaved()
    const { result, rerender } = renderGuard('entrega', { cart: OK_CART })
    act(() => result.current.checkout.save({ cpf: CPF, ...change }))
    rerender({ step: 'pagamento', options: {} })
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
    expect(result.current.checkout.takeFocusRequest()).toBeNull()
  })

  // Só compra quem tem conta (D-0036): a Entrega pede o login no lugar do formulário.
  test('sem login, com a entrega completa e o CPF → /checkout/entrega, sem pedido de foco', () => {
    deliverySaved()
    const { result, rerender } = renderGuard('entrega', { cart: OK_CART })
    act(() => result.current.checkout.save({ cpf: CPF }))
    auth.user = null
    rerender({ step: 'pagamento', options: {} })
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
    expect(result.current.guard.status).toBe('checking')
    expect(result.current.checkout.takeFocusRequest()).toBeNull()
  })

  test('sessão ainda conferida: espera (`checking`), sem redirecionar; depois abre', () => {
    deliverySaved()
    const { result, rerender } = renderGuard('entrega', { cart: OK_CART })
    act(() => result.current.checkout.save({ cpf: CPF }))
    auth.user = undefined
    rerender({ step: 'pagamento', options: {} })
    expect(result.current.guard.status).toBe('checking')
    expect(router.replace).not.toHaveBeenCalled()
    auth.user = { id: 9, email: 'cliente@exemplo.com.br' }
    rerender({ step: 'pagamento', options: {} })
    expect(router.replace).not.toHaveBeenCalled()
    expect(result.current.guard.status).toBe('ready')
  })

  test('sem login na Entrega: a guarda abre (a tela mostra o login)', () => {
    auth.user = null
    const { result } = renderGuard('entrega', { cart: OK_CART })
    expect(router.replace).not.toHaveBeenCalled()
    expect(result.current.guard.status).toBe('ready')
  })

  // Passo 3.6.4 (revisão do 3.6.3): a conta entrou pelo bloco da Entrega; a junção esvazia o
  // carrinho do provider antes da recarga. Nada muda até lá: sem /carrinho no meio da recarga.
  test('entrou pelo bloco da Entrega: pronta, as linhas de antes e nenhum redirecionamento até a recarga', () => {
    auth.user = null
    const { result, rerender } = renderHook(
      () => ({
        guard: useCheckoutGuard('entrega'),
        cart: useFakeCart() as { clearSession: () => void },
      }),
      { wrapper: shopWrapper(OK_CART) },
    )
    expect(result.current.guard).toMatchObject({ status: 'ready', signingIn: false })
    const before = result.current.guard.lines
    expect(before).toHaveLength(1)
    auth.user = { id: 9, email: 'cliente@exemplo.com.br' }
    rerender()
    act(() => result.current.cart.clearSession())
    expect(result.current.guard).toMatchObject({ status: 'ready', signingIn: true })
    expect(result.current.guard.lines).toBe(before)
    expect(router.replace).not.toHaveBeenCalled()
  })

  // Revisão de segurança do 3.6.4: no Pagamento não há bloco da conta; a conta que aparece
  // depois de uma carga sem conta não pula as conferências (Entrega completa, CPF).
  test('no Pagamento, nunca `signingIn`: a conta que aparece depois segue as conferências', () => {
    auth.user = null
    const { result, rerender } = renderGuard('pagamento', { cart: OK_CART })
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
    auth.user = { id: 9, email: 'cliente@exemplo.com.br' }
    rerender({ step: 'pagamento', options: {} })
    expect(result.current.guard.signingIn).toBe(false)
    expect(result.current.guard.status).not.toBe('ready')
  })

  test('abriu com a conta: nunca `signingIn`; o carrinho que esvazia leva ao /carrinho', () => {
    const { result } = renderHook(
      () => ({
        guard: useCheckoutGuard('entrega'),
        cart: useFakeCart() as { clearSession: () => void },
      }),
      { wrapper: shopWrapper(OK_CART) },
    )
    act(() => result.current.cart.clearSession())
    expect(result.current.guard.signingIn).toBe(false)
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
  })

  test('sem login e carrinho vazio no Pagamento → /carrinho (a regra do carrinho vem antes)', () => {
    auth.user = null
    renderGuard('pagamento')
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
  })

  test('sem CPF em memória e sem Pix reabrível → /checkout/entrega com foco no CPF', () => {
    deliverySaved()
    const { result } = renderGuard('pagamento', { cart: OK_CART })
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
    expect(result.current.checkout.takeFocusRequest()).toBe('cpf')
  })

  test('da Entrega ao Pagamento com o CPF em memória: abre, com as linhas', () => {
    deliverySaved()
    const { result, rerender } = renderGuard('entrega', { cart: OK_CART })
    act(() => result.current.checkout.save({ cpf: CPF }))
    rerender({ step: 'pagamento', options: {} })
    expect(router.replace).not.toHaveBeenCalled()
    expect(result.current.guard.status).toBe('ready')
    expect(result.current.guard.lines).toHaveLength(1)
  })

  test('Pix reabrível sem CPF: abre (o código volta sem pedir nada)', () => {
    deliverySaved()
    const { result } = renderGuard('pagamento', { cart: OK_CART, pixReopen: 'available' })
    expect(router.replace).not.toHaveBeenCalled()
    expect(result.current.guard.status).toBe('ready')
  })

  // P-1716: o 429 não diz se há Pix aberto; a tela mostra a frase do limite, sem mandar à Entrega.
  test('Pix aberto no limite (429) sem CPF: abre, sem redirecionar nem pedir o CPF', () => {
    deliverySaved()
    const { result } = renderGuard('pagamento', { cart: OK_CART, pixReopen: 'limited' })
    expect(router.replace).not.toHaveBeenCalled()
    expect(result.current.guard.status).toBe('ready')
    expect(result.current.checkout.takeFocusRequest()).toBeNull()
  })

  // O Pix sendo conferido só segura a regra do CPF: as do carrinho e da entrega valem.
  test('Pix sendo conferido e carrinho vazio → /carrinho', () => {
    renderGuard('pagamento', { pixReopen: 'checking' })
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/carrinho')
  })

  test('Pix sendo conferido e entrega incompleta → /checkout/entrega, sem pedido de foco', () => {
    const { result } = renderGuard('pagamento', { cart: OK_CART, pixReopen: 'checking' })
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
    expect(result.current.checkout.takeFocusRequest()).toBeNull()
  })

  test('Pix sendo conferido com o CPF em memória: abre (não há regra do CPF a segurar)', () => {
    deliverySaved()
    const { result, rerender } = renderGuard('entrega', { cart: OK_CART })
    act(() => result.current.checkout.save({ cpf: CPF }))
    rerender({ step: 'pagamento', options: { pixReopen: 'checking' } })
    expect(router.replace).not.toHaveBeenCalled()
    expect(result.current.guard.status).toBe('ready')
  })

  test('Pix sendo conferido, entrega completa e sem CPF: espera (`checking`), sem redirecionar', () => {
    deliverySaved()
    const { result, rerender } = renderGuard('pagamento', { cart: OK_CART, pixReopen: 'checking' })
    expect(result.current.guard.status).toBe('checking')
    expect(router.replace).not.toHaveBeenCalled()
    // a rota respondeu que não há Pix: aí a regra do CPF vale
    rerender({ step: 'pagamento', options: { pixReopen: 'none' } })
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/checkout/entrega')
  })

  test('F5 no Pagamento (hidratação) com a entrega gravada e o Pix reabrível: fica no Pagamento', () => {
    cartOnHydration.known = true
    deliverySaved()
    const statuses: string[] = []
    function PaymentPage() {
      statuses.push(useCheckoutGuard('pagamento', { pixReopen: 'available' }).status)
      return null
    }
    const page = (
      <FakeEcommerceProvider initial={OK_CART}>
        <CheckoutStateProvider>
          <PaymentPage />
        </CheckoutStateProvider>
      </FakeEcommerceProvider>
    )
    const container = document.createElement('div')
    container.innerHTML = renderToString(page)
    document.body.append(container)
    statuses.length = 0

    render(page, { container, hydrate: true })
    expect(statuses[0]).toBe('checking')
    expect(statuses.at(-1)).toBe('ready')
    expect(router.replace).not.toHaveBeenCalled()
  })
})

describe('layout do checkout', () => {
  test('monta o estado: o que a Entrega gravou (o CPF também) segue no Pagamento', () => {
    function Delivery() {
      const { save } = useCheckoutState()
      return (
        <button type="button" onClick={() => save({ email: EMAIL, cpf: CPF })}>
          Continuar
        </button>
      )
    }
    function Payment() {
      const { email, cpf } = useCheckoutState()
      return <p>{`${email} ${cpf}`}</p>
    }
    const { getByRole, getByText, rerender } = render(
      <CheckoutLayout>
        <Delivery />
      </CheckoutLayout>,
    )
    act(() => getByRole('button', { name: 'Continuar' }).click())
    rerender(
      <CheckoutLayout>
        <Payment />
      </CheckoutLayout>,
    )
    expect(getByText(`${EMAIL} ${CPF}`)).toBeTruthy()
  })
})
