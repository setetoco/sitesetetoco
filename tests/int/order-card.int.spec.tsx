import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { OrderCard } from '@/components/Orders/OrderCard'
import type { MyOrderCard } from '@/lib/order/read'

import { axeViolations } from '../helpers/axe'

/**
 * O pedido na lista de Meus pedidos e da Minha conta (parte 5, passo 7): o código, a data em
 * português, a situação com texto, quantos itens, o total e o link para o pedido pelo código.
 */
const link = vi.hoisted(() => ({ pending: false }))
vi.mock('next/link', async (original) => ({
  ...(await original<typeof import('next/link')>()),
  useLinkStatus: () => ({ pending: link.pending }),
}))

afterEach(() => {
  cleanup()
  link.pending = false
})

const card = (over: Partial<MyOrderCard> = {}): MyOrderCard => ({
  ref: 'K7P-2Q9M',
  createdAt: '2026-12-01T12:00:00.000Z',
  totalCents: 11850,
  itemCount: 2,
  firstItem: { title: 'Vela de 7 dias', photo: null, categoryIcon: null },
  otherLines: 0,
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

  // O que foi comprado, como as grandes lojas (texto 3 do item 6): o nome do 1º produto e
  // quantos outros; o "N itens" ao lado segue contando as unidades.
  test('o 1º produto com a miniatura, e quantos produtos a mais', () => {
    const { container, unmount } = render(<OrderCard order={card()} />)
    expect(screen.getByText('Vela de 7 dias')).toBeTruthy()
    // A miniatura é decorativa: o nome do produto está ao lado.
    const thumb = container.querySelector('[data-slot="order-thumb"]')
    expect(thumb?.getAttribute('aria-hidden')).toBe('true')
    unmount()
    render(<OrderCard order={card({ otherLines: 1 })} />)
    expect(screen.getByText('Vela de 7 dias e mais 1 produto')).toBeTruthy()
    cleanup()
    render(<OrderCard order={card({ otherLines: 2 })} />)
    expect(screen.getByText('Vela de 7 dias e mais 2 produtos')).toBeTruthy()
    expect(screen.getByText('2 itens')).toBeTruthy()
  })

  test('item antigo sem o nome gravado: "Item do pedido"; pedido sem itens: sem a linha', () => {
    const { unmount } = render(
      <OrderCard order={card({ firstItem: { title: null, photo: null, categoryIcon: null } })} />,
    )
    expect(screen.getByText('Item do pedido')).toBeTruthy()
    unmount()
    const empty = render(<OrderCard order={card({ firstItem: null })} />)
    expect(empty.container.querySelector('[data-slot="order-thumb"]')).toBeNull()
    expect(empty.container.textContent).not.toMatch(/Item do pedido|e mais/)
  })

  // O leitor de tela ouvia "2 itens, R$ 118,50" sem saber o que é o valor (texto 6 do item 6).
  test('o valor tem o rótulo "Total pago" para o leitor de tela', () => {
    render(<OrderCard order={card()} />)
    const label = screen.getByText('Total pago')
    expect(label.className).toContain('sr-only')
    expect(label.parentElement?.textContent).toMatch(/^Total pago R\$\s118,50$/)
  })

  // No celular lento, o "Ver pedido" parecia não fazer nada até a página chegar (B14 do item 6).
  // O sinal fica no botão, sem tela de carregando na rota: ela começaria a resposta antes de a
  // página saber se o pedido é da conta, e o 404 viraria 200.
  test('"Ver pedido" carregando: gira e diz "Carregando…" ao leitor de tela', async () => {
    const { unmount } = render(<OrderCard order={card()} />)
    // O lugar do sinal já existe, apagado: o botão não muda de tamanho ao carregar.
    const idle = screen.getByRole('link').querySelector('svg')
    expect(idle?.getAttribute('class')).toContain('opacity-0')
    expect(idle?.getAttribute('class')).not.toContain('animate-spin')
    expect(screen.queryByRole('status')).toBeNull()
    unmount()
    link.pending = true
    render(<OrderCard order={card()} />)
    const button = screen.getByRole('link')
    const spinner = button.querySelector('svg')
    expect(spinner?.getAttribute('aria-hidden')).toBe('true')
    expect(spinner?.getAttribute('class')).toContain('motion-safe:animate-spin')
    expect(spinner?.getAttribute('class')).not.toContain('opacity-0')
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Carregando…'))
    // O aviso fica fora do link: o nome dele segue "Ver pedido K7P-2Q9M".
    expect(button.contains(screen.getByRole('status'))).toBe(false)
  })

  test('muitas unidades com o separador de milhar', () => {
    render(<OrderCard order={card({ itemCount: 1234 })} />)
    expect(screen.getByText('1.234 itens')).toBeTruthy()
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
