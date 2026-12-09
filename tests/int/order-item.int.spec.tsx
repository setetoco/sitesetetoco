import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'

import { OrderItem } from '@/components/OrderItem'
import type { Order } from '@/payload-types'

afterEach(cleanup)

const order = (amount: number | null): Order =>
  ({
    id: 7,
    amount,
    items: [{ id: 'a', product: 1, quantity: 1 }],
    createdAt: '2026-12-01T12:00:00.000Z',
    updatedAt: '2026-12-01T12:00:00.000Z',
  }) as unknown as Order

// `amount && …` com 0 desenha um "0" solto na linha do pedido.
test('pedido de valor 0: mostra R$ 0,00, nunca um "0" solto', () => {
  const { container } = render(<OrderItem order={order(0)} />)
  const line = container.querySelector('p.text-xs')!
  expect(line.textContent).toMatch(/R\$\s0,00/)
})

test('pedido sem valor: a linha fica só com os itens', () => {
  render(<OrderItem order={order(null)} />)
  expect(screen.queryByText('•')).toBeNull()
})
