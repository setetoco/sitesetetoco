import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'

import { OrderCard } from '@/components/Orders/OrderCard'
import type { MyOrderCard } from '@/lib/order/read'

import { axeViolations } from '../helpers/axe'

/**
 * O pedido na lista de Meus pedidos e da Minha conta (parte 5, passo 7): o código, a data em
 * português, a situação com texto, quantos itens, o total e o link para o pedido pelo código.
 */
afterEach(cleanup)

const card = (over: Partial<MyOrderCard> = {}): MyOrderCard => ({
  ref: 'K7P-2Q9M',
  createdAt: '2026-12-01T12:00:00.000Z',
  totalCents: 11850,
  itemCount: 2,
  situation: { key: 'paid', label: 'Pagamento aprovado' },
  ...over,
})

describe('OrderCard', () => {
  test('código, data, situação, itens, total e o link pelo código', () => {
    render(<OrderCard order={card()} />)
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Pedido K7P-2Q9M')
    expect(screen.getByText('1 de dezembro de 2026').getAttribute('dateTime')).toBe(
      '2026-12-01T12:00:00.000Z',
    )
    expect(screen.getByText('Pagamento aprovado')).toBeTruthy()
    expect(screen.getByText('2 itens')).toBeTruthy()
    expect(screen.getByText(/R\$\s118,50/)).toBeTruthy()
    const link = screen.getByRole('link')
    expect(link.getAttribute('href')).toBe('/orders/K7P-2Q9M')
    // O nome do link diz qual pedido abre (vários "Ver pedido" na mesma lista).
    expect(link.textContent).toBe('Ver pedido K7P-2Q9M')
  })

  test('1 item no singular; dentro da Minha conta o título é h3', () => {
    render(<OrderCard order={card({ itemCount: 1 })} headingLevel="h3" />)
    expect(screen.getByText('1 item')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3 })).toBeTruthy()
  })

  test('total 0 mostra R$ 0,00; sem total, nada de valor solto', () => {
    const { container, unmount } = render(<OrderCard order={card({ totalCents: 0 })} />)
    expect(container.textContent).toMatch(/R\$\s0,00/)
    unmount()
    const empty = render(<OrderCard order={card({ totalCents: null })} />)
    expect(empty.container.textContent).not.toMatch(/R\$|\b0\b/)
  })

  test('acessibilidade (axe)', async () => {
    const { container } = render(
      <ul>
        <li>
          <OrderCard order={card()} />
        </li>
      </ul>,
    )
    expect(await axeViolations(container)).toEqual([])
  })
})
