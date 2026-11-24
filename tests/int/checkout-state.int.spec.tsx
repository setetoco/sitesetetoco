import { act, cleanup, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CheckoutStateProvider, useCheckoutState } from '@/components/Checkout/CheckoutState'
import type { CheckoutContact, CheckoutDelivery } from '@/lib/checkout/contract'

import { memoryStorage } from '../helpers/memoryStorage'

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
const SHIPPING = { service: 'pac', seenCents: 2350 } as const

/** O que a Entrega grava ao continuar (tudo menos o CPF). */
const STORED = {
  version: 1,
  email: EMAIL,
  contact: CONTACT,
  delivery: DELIVERY,
  shipping: SHIPPING,
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <CheckoutStateProvider>{children}</CheckoutStateProvider>
)
const renderState = () => renderHook(() => useCheckoutState(), { wrapper })

const storedRaw = () => sessionStorage.getItem(KEY)

beforeEach(() => {
  vi.stubGlobal('sessionStorage', memoryStorage())
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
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

  test('formato corrompido (JSON quebrado ou campo inválido) é descartado e apagado', () => {
    for (const raw of ['{quebrado', JSON.stringify({ ...STORED, shipping: { service: 'x', seenCents: 100 } })]) {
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
