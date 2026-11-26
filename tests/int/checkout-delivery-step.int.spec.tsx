import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { DeliveryStep } from '@/components/Checkout/DeliveryStep'
import type { CartLineData } from '@/lib/cart/lines'

/**
 * Etapa 11, tarefa 13D1: a montagem da tela da Entrega (spec "Telas" 11–14). A
 * guarda é falsa (cada teste diz o estado) e o formulário também: aqui se prova
 * o que a tela monta em cada estado e o caminho do frete até o resumo; o
 * formulário de verdade na página fica no e2e.
 */

type Shipping = { name: string; cents: number } | null
type Guard = { status: 'checking' | 'ready' | 'error'; lines: CartLineData[] }

const guard = vi.hoisted(() => ({
  current: { status: 'checking', lines: [] } as Guard,
  steps: [] as string[],
}))
vi.mock('@/components/Checkout/useCheckoutGuard', () => ({
  useCheckoutGuard: (step: string) => {
    guard.steps.push(step)
    return guard.current
  },
}))

/** O que o formulário falso recebeu: as linhas de cada montagem e cada `onShippingChange`. */
const form = vi.hoisted(() => ({
  mounts: [] as CartLineData[][],
  callbacks: [] as unknown[],
  emit: null as ((shipping: Shipping) => void) | null,
}))
vi.mock('@/components/Checkout/DeliveryForm', async () => {
  const { useEffect, useState } = await import('react')
  function FakeDeliveryForm({
    lines,
    onShippingChange,
  }: {
    lines: CartLineData[]
    onShippingChange?: (shipping: Shipping) => void
  }) {
    // as linhas que o formulário recebeu ao nascer, uma vez por montagem
    const [initial] = useState(lines)
    useEffect(() => {
      form.mounts.push(initial)
    }, [initial])
    form.callbacks.push(onShippingChange)
    form.emit = onShippingChange ?? null
    return <form aria-label="Formulário da Entrega" />
  }
  return { DeliveryForm: FakeDeliveryForm }
})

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
const PAC = { name: 'Correios PAC', cents: 2490 }

const summary = () => screen.queryByRole('complementary', { name: 'Resumo do pedido' })
const deliveryForm = () => screen.queryByRole('form', { name: 'Formulário da Entrega' })
const skeleton = () => document.querySelector('[data-slot="delivery-skeleton"]')
/** "Entrega …" da linha de valores do resumo (rótulo e valor são irmãos no `p`). */
const shippingRow = () =>
  Array.from(within(summary()!).getByText('Entrega').parentElement!.children)
    .map((child) => (child.textContent ?? '').replace(/\s+/g, ' ').trim())
    .join(' ')

beforeEach(() => {
  guard.current = { status: 'checking', lines: [] }
  guard.steps = []
  form.mounts = []
  form.callbacks = []
  form.emit = null
})

afterEach(cleanup)

describe('DeliveryStep — moldura', () => {
  test('pede a guarda da Entrega; etapas com a Entrega atual e o h1 em todos os estados', () => {
    for (const status of ['checking', 'error', 'ready'] as const) {
      guard.current = { status, lines: status === 'ready' ? LINES : [] }
      render(<DeliveryStep />)
      const steps = screen.getByRole('navigation', { name: 'Etapas da compra' })
      expect(steps.querySelector('[aria-current="step"]')?.textContent).toMatch(/Entrega/)
      expect(screen.getByRole('heading', { level: 1, name: 'Entrega' })).toBeTruthy()
      cleanup()
    }
    expect(new Set(guard.steps)).toEqual(new Set(['entrega']))
  })
})

describe('DeliveryStep — pela guarda', () => {
  test('checking: o esqueleto anuncia "Carregando…" e o formulário nunca monta', async () => {
    render(<DeliveryStep />)
    expect(skeleton()).toBeTruthy()
    // os blocos são decorativos; só o anúncio fala
    expect(skeleton()!.querySelector('[aria-hidden="true"]')).toBeTruthy()
    const status = within(skeleton() as HTMLElement).getByRole('status')
    await waitFor(() => expect(status.textContent).toBe('Carregando…'))
    expect(deliveryForm()).toBeNull()
    expect(form.mounts).toEqual([])
    expect(summary()).toBeNull()
  })

  test('error: o aviso do carrinho que não chegou, sem formulário nem resumo', () => {
    guard.current = { status: 'error', lines: [] }
    render(<DeliveryStep />)
    expect(screen.getByText('Não foi possível carregar o seu carrinho.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
    expect(deliveryForm()).toBeNull()
    expect(summary()).toBeNull()
    expect(skeleton()).toBeNull()
    expect(form.mounts).toEqual([])
  })

  test('ready: formulário e resumo (um só), sem esqueleto', () => {
    guard.current = { status: 'ready', lines: LINES }
    render(<DeliveryStep />)
    expect(deliveryForm()).toBeTruthy()
    expect(screen.getAllByRole('complementary', { name: 'Resumo do pedido' })).toHaveLength(1)
    // as linhas da guarda
    expect(within(summary()!).getAllByRole('listitem')).toHaveLength(LINES.length)
    expect(skeleton()).toBeNull()
  })

  test('de checking a ready: o formulário monta uma vez só, já com as linhas da guarda', () => {
    const { rerender } = render(<DeliveryStep />)
    expect(form.mounts).toEqual([])
    guard.current = { status: 'ready', lines: LINES }
    rerender(<DeliveryStep />)
    expect(form.mounts).toEqual([LINES])
  })

  test('no DOM o resumo vem antes do formulário (no celular ele fica acima)', () => {
    guard.current = { status: 'ready', lines: LINES }
    render(<DeliveryStep />)
    const position = summary()!.compareDocumentPosition(deliveryForm()!)
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('DeliveryStep — frete no resumo', () => {
  test('a escolha do frete chega ao resumo; null volta a "A escolher"', () => {
    guard.current = { status: 'ready', lines: LINES }
    render(<DeliveryStep />)
    expect(shippingRow()).toBe('Entrega A escolher')

    act(() => form.emit!(PAC))
    expect(shippingRow()).toMatch(/^Entrega Correios PAC R\$\s24,90$/)

    act(() => form.emit!(null))
    expect(shippingRow()).toBe('Entrega A escolher')
  })

  test('o resumo está pronto (`ready`): a mudança do Total é anunciada', () => {
    guard.current = { status: 'ready', lines: LINES }
    render(<DeliveryStep />)
    const announcer = document.querySelector('[data-slot="checkout-total-announcer"]')!
    expect(announcer.textContent).toBe('')
    act(() => form.emit!(PAC))
    // 6000 + 2490
    expect(announcer.textContent).toMatch(/^Total: R\$\s84,90$/)
  })

  test('o formulário recebe sempre a mesma função (sem uma nova a cada render)', () => {
    guard.current = { status: 'ready', lines: LINES }
    render(<DeliveryStep />)
    act(() => form.emit!(PAC))
    act(() => form.emit!(null))
    expect(form.callbacks.length).toBeGreaterThan(1)
    expect(new Set(form.callbacks).size).toBe(1)
    expect(typeof form.callbacks[0]).toBe('function')
  })
})
