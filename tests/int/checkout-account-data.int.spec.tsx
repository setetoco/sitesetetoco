import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { useFinishSignIn } from '@/components/Account/useFinishSignIn'
import { readSaved, useShippingQuote } from '@/components/Cart/useShippingQuote'
import { CheckoutStateProvider, useCheckoutState } from '@/components/Checkout/CheckoutState'
import { DeliveryForm } from '@/components/Checkout/DeliveryForm'
import {
  readDeliveryDraft,
  writeDeliveryDraft,
} from '@/components/Checkout/DeliveryForm/deliveryDraft'

import { fakeQuoteRoute, quoteOk } from '../helpers/fakeQuoteRoute'
import { memoryStorage } from '../helpers/memoryStorage'
import { CONTACT, CPF, DELIVERY, LINES, PAC, PAULISTA } from '../helpers/checkoutDelivery'

/**
 * Os dados da Entrega guardados no navegador são de uma conta só: o estado do checkout e o
 * rascunho (`sessionStorage`) e o CEP do frete (`localStorage`). Outra conta no mesmo aparelho
 * nunca os recebe, também quando a anterior não passou pelo "Sair". A mesma conta que volta
 * continua de onde parou, e o CEP digitado sem conta segue valendo depois do login.
 */
const ana = { id: 1, email: 'ana@exemplo.com.br' }
const bia = { id: 2, email: 'bia@exemplo.com.br' }
type Account = typeof ana | null | undefined

const auth = vi.hoisted(() => ({
  user: null as { id: number; email: string } | null | undefined,
}))
vi.mock('@/providers/Auth', () => ({ useAuth: () => auth }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
const join = vi.hoisted(() => ({ run: vi.fn(), reloadTo: vi.fn() }))
vi.mock('@/components/Cart/useJoinGuestCart', () => ({
  useJoinGuestCart: () => join.run,
  rememberJoinNotice: vi.fn(),
  reloadTo: join.reloadTo,
}))

const { route, fetch: fakeFetch } = fakeQuoteRoute()
const CEP = DELIVERY.postalCode

beforeEach(() => {
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('fetch', fakeFetch)
  // O jsdom não tem: a caixa do Radix mede o input escondido do formulário.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  route.mockReset()
  route.mockReturnValue(quoteOk({ ...PAULISTA, opcoes: [PAC, { ...PAC, servico: 'sedex' }] }))
  join.run.mockReset()
  join.run.mockResolvedValue({ status: 'none' })
  join.reloadTo.mockReset()
  auth.user = null
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const wrapper = ({ children }: { children: ReactNode }) => (
  <CheckoutStateProvider>{children}</CheckoutStateProvider>
)
const openCheckout = () => {
  const hook = renderHook(useCheckoutState, { wrapper })
  const become = (user: Account) => {
    auth.user = user
    hook.rerender()
  }
  return { state: hook.result, become, leave: hook.unmount }
}
const stored = () => ({
  checkout: sessionStorage.getItem('checkout') !== null,
  draft: sessionStorage.getItem('checkout_entrega') !== null,
  frete: JSON.parse(localStorage.getItem('frete') ?? 'null') as unknown,
})
const NOTHING = { checkout: false, draft: false, frete: null }
const SHIPPING = {
  service: PAC.servico,
  seenCents: PAC.precoCentavos,
  minDays: PAC.prazoMin,
  maxDays: PAC.prazoMax,
  chegaAte: PAC.chegaAte,
}
const FRETE_ANA = { cep: CEP, servico: 'pac', account: ana.id }

/** A Ana preencheu a Entrega e a sessão dela acabou sem o "Sair". */
function leftByAna() {
  auth.user = ana
  localStorage.setItem('frete', JSON.stringify(FRETE_ANA))
  const { state, leave } = openCheckout()
  act(() =>
    state.current.save({
      email: ana.email,
      contact: CONTACT,
      cpf: CPF,
      delivery: DELIVERY,
      shipping: SHIPPING,
    }),
  )
  writeDeliveryDraft(ana.id, { name: CONTACT.name, street: DELIVERY.street })
  leave()
  expect(stored()).toEqual({ checkout: true, draft: true, frete: FRETE_ANA })
  auth.user = null
}

describe('ao entrar na conta (useFinishSignIn)', () => {
  const signIn = async (user: { id: number }, role: 'customer' | 'admin' = 'customer') => {
    const { result } = renderHook(useFinishSignIn)
    await act(() => result.current({ id: user.id, roles: [role] }, '/checkout/entrega'))
  }

  test.each(['customer', 'admin'] as const)(
    'outra conta (%s): nada da anterior fica no aparelho',
    async (role) => {
      leftByAna()
      await signIn(bia, role)
      expect(stored()).toEqual(NOTHING)
    },
  )

  test('some antes de o carrinho se juntar: a junção sem resposta não segura os dados', async () => {
    leftByAna()
    join.run.mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(useFinishSignIn)
    act(() => void result.current({ id: bia.id, roles: ['customer'] }, '/'))
    expect(join.run).toHaveBeenCalledTimes(1)
    expect(stored()).toEqual(NOTHING)
  })

  test('a mesma conta de novo: tudo continua', async () => {
    leftByAna()
    await signIn(ana)
    expect(stored()).toEqual({ checkout: true, draft: true, frete: FRETE_ANA })
  })

  test('o CEP digitado sem conta passa a ser da conta que entrou', async () => {
    localStorage.setItem('frete', JSON.stringify({ cep: CEP, servico: 'pac' }))
    await signIn(bia)
    expect(stored().frete).toEqual({ cep: CEP, servico: 'pac', account: bia.id })
    await signIn(ana)
    expect(stored().frete).toBeNull()
  })
})

describe('estado do checkout e rascunho', () => {
  const EMPTY = { email: null, contact: null, cpf: null, delivery: null, shipping: null }

  test('outra conta: começa vazio, e os dados e o rascunho da anterior saem da aba', () => {
    leftByAna()
    auth.user = bia
    const { state } = openCheckout()
    expect(state.current).toMatchObject({ hydrated: true, ...EMPTY })
    expect(stored()).toMatchObject({ checkout: false, draft: false })
  })

  test('conta ainda sendo conferida: nada é mostrado nem apagado até a resposta', () => {
    leftByAna()
    auth.user = undefined
    const { state, become } = openCheckout()
    expect(state.current).toMatchObject({ hydrated: false, ...EMPTY })
    become(ana)
    expect(state.current).toMatchObject({ hydrated: true, contact: CONTACT, delivery: DELIVERY })
  })

  test('sem conta: vazio, sem apagar; a mesma conta que entra de novo recupera', () => {
    leftByAna()
    const { state, become } = openCheckout()
    expect(state.current).toMatchObject({ hydrated: true, ...EMPTY })
    expect(readDeliveryDraft(null)).toBeNull()
    expect(stored()).toMatchObject({ checkout: true, draft: true })
    become(ana)
    expect(state.current).toMatchObject({ contact: CONTACT, delivery: DELIVERY })
    expect(readDeliveryDraft(ana.id)).toMatchObject({ name: CONTACT.name })
  })

  test('na memória da página também (o CPF): a sessão cai, outra conta entra', () => {
    auth.user = ana
    const { state, become } = openCheckout()
    act(() => state.current.save({ contact: CONTACT, cpf: CPF }))
    const late = state.current
    become(null)
    expect(state.current).toMatchObject(EMPTY)
    expect(state.current.readLatest()).toMatchObject(EMPTY)
    become(bia)
    expect(state.current).toMatchObject(EMPTY)
    // A resposta atrasada de um pedido da Ana não lê os dados da Bia nem regrava os dela.
    act(() => state.current.save({ email: bia.email }))
    act(() => late.save({ delivery: DELIVERY }))
    expect(late.readLatest()).toMatchObject(EMPTY)
    expect(state.current).toMatchObject({ ...EMPTY, email: bia.email })
    expect(sessionStorage.getItem('checkout')).not.toContain(DELIVERY.street)
  })

  test('sem conta, nada é guardado', () => {
    const { state } = openCheckout()
    act(() => state.current.save({ contact: CONTACT }))
    writeDeliveryDraft(null, { name: CONTACT.name })
    expect(state.current).toMatchObject(EMPTY)
    expect(stored()).toEqual(NOTHING)
  })

  test('a Entrega de outra conta abre sem nada da anterior, nem o CEP e o serviço do carrinho', () => {
    leftByAna()
    auth.user = bia
    render(<DeliveryForm lines={LINES} />, { wrapper })
    const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value
    expect(value('Nome completo')).toBe('')
    expect(value('Comece pelo CEP')).toBe('')
    expect(route).not.toHaveBeenCalled()
  })
})

describe('CEP do frete no carrinho (useShippingQuote)', () => {
  const openCart = () => {
    const hook = renderHook(() => useShippingQuote(LINES))
    const become = (user: Account) => {
      auth.user = user
      hook.rerender()
    }
    return { quote: hook.result, become }
  }
  const quoted = (quote: { current: ReturnType<typeof useShippingQuote> }) =>
    waitFor(() => expect(quote.current.view.status).toBe('ready'))

  test('outra conta: o campo vazio, nada cotado, e o CEP da anterior sai do aparelho', () => {
    leftByAna()
    auth.user = bia
    const { quote } = openCart()
    expect(quote.current).toMatchObject({ cep: '', servico: null, view: { status: 'idle' } })
    expect(route).not.toHaveBeenCalled()
    expect(stored().frete).toBeNull()
  })

  test('a cotação volta antes de se saber a conta: o CEP segue da dona, e some se é outra', async () => {
    leftByAna()
    auth.user = undefined
    const { quote, become } = openCart()
    await quoted(quote)
    expect(stored().frete).toEqual(FRETE_ANA)
    become(bia)
    expect(quote.current).toMatchObject({ cep: '', servico: null, view: { status: 'idle' } })
    expect(stored().frete).toBeNull()
  })

  test('sem conta, com o CEP da Ana: recotar não o torna de ninguém, e a Bia não o recebe', async () => {
    leftByAna()
    const { quote } = openCart()
    await quoted(quote)
    act(() => quote.current.choose('sedex'))
    expect(stored().frete).toEqual({ ...FRETE_ANA, servico: 'sedex' })
    expect(readSaved(bia.id)).toBeNull()
    expect(readSaved(ana.id)).toMatchObject({ cep: CEP })
  })

  test('CEP novo digitado: sem conta, de ninguém; com conta, dela', async () => {
    leftByAna()
    const { quote, become } = openCart()
    await quoted(quote)
    act(() => quote.current.calculate('09010000'))
    await waitFor(() => expect(stored().frete).toEqual({ cep: '09010000' }))
    become(bia)
    expect(quote.current.cep).toBe('09010000')
    expect(stored().frete).toEqual({ cep: '09010000', account: bia.id })
  })
})
