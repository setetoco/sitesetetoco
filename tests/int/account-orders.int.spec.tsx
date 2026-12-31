import { cleanup, render, screen, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { brand } from '@/lib/brand'
import type { MyOrderCard, MyOrderPage } from '@/lib/order/read'

import { axeViolations } from '../helpers/axe'

/**
 * Meus pedidos e o resumo da Minha conta (parte 5 do checkout, passo 7): leem só por
 * `listMyOrders` (a conta vem do login no servidor), 10 por página com `?pagina=`, estado vazio
 * com saída, página que não existe dá 404 e falha do banco vai à tela de erro, nunca "sem pedidos"
 * (P-1142). A leitura em si está provada em `order-read.int.spec.ts`.
 */
const state = vi.hoisted(() => ({
  back: [] as string[],
  list: vi.fn<
    (payload: unknown, userId: number, page?: number, perPage?: number) => Promise<MyOrderPage>
  >(),
}))

vi.mock('@/components/Account/pageSetup', () => ({
  signedInOrLogin: async (back: string) => {
    state.back.push(back)
    return { payload: { fake: true }, user: { id: 42, name: 'Ana', email: 'ana@exemplo.com.br' } }
  },
}))
vi.mock('@/lib/order/read', () => ({ listMyOrders: state.list }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
// Os dados da conta têm a sua própria suíte (account-screens); aqui, só o lugar deles.
vi.mock('@/components/Account/AccountSettings', () => ({
  AccountSettings: () => <h1>Minha conta</h1>,
}))

const { default: OrdersPage, generateMetadata } = await import('@/app/(app)/(account)/orders/page')
const { default: AccountPage } = await import('@/app/(app)/(account)/account/page')

const card = (n: number): MyOrderCard => ({
  ref: `K7P-${String(n).padStart(4, '2')}`,
  createdAt: '2026-12-01T12:00:00.000Z',
  totalCents: 1000 * n,
  itemCount: 1,
  firstItem: null,
  otherLines: 0,
  situation: { key: 'paid', label: 'Pagamento aprovado' },
})

const page = (pedidos: MyOrderCard[], over: Partial<MyOrderPage> = {}): MyOrderPage => ({
  pedidos,
  page: 1,
  totalPages: 1,
  total: pedidos.length,
  ...over,
})

const orders = (query: Record<string, string | string[]> = {}) =>
  OrdersPage({ searchParams: Promise.resolve(query) })

beforeEach(() => {
  state.back.length = 0
  state.list.mockReset()
})
afterEach(cleanup)

describe('Meus pedidos', () => {
  test('a lista da conta, pelo código de cada pedido, com o título da página', async () => {
    state.list.mockResolvedValue(page([card(3), card(2)]))
    render((await orders()) as ReactElement)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Meus pedidos')
    expect(state.list).toHaveBeenCalledExactlyOnceWith({ fake: true }, 42, 1)
    expect(state.back).toEqual(['/orders'])
    const items = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(items.map((li) => within(li).getByRole('heading').textContent)).toEqual([
      'Pedido K7P-2223',
      'Pedido K7P-2222',
    ])
    // Uma página só: sem paginação nem "Página 1 de 1".
    expect(screen.queryByRole('navigation', { name: 'Paginação' })).toBeNull()
    expect(screen.queryByText(/Página/)).toBeNull()
    // O título já nomeia a página: uma região com o mesmo nome só repetiria "Meus pedidos".
    expect(screen.queryByRole('region')).toBeNull()
  })

  // O Next só anuncia a troca de página ao leitor de tela quando o título da aba muda: na 2ª
  // página, ele diz qual é, como o catálogo (texto 5 do item 6).
  test.each([
    [{}, `Meus pedidos | ${brand.name}`],
    [{ pagina: '1' }, `Meus pedidos | ${brand.name}`],
    [{ pagina: '2' }, `Meus pedidos – página 2 | ${brand.name}`],
    [{ pagina: 'abc' }, `Meus pedidos | ${brand.name}`],
  ])('título da aba com %o: %s', async (query, title) => {
    expect(await generateMetadata({ searchParams: Promise.resolve(query) })).toEqual({
      title: { absolute: title },
    })
    expect(state.list).not.toHaveBeenCalled()
  })

  test('?pagina=2: a 2ª página, com a paginação e a volta do login para ela', async () => {
    state.list.mockResolvedValue(page([card(1)], { page: 2, totalPages: 2, total: 11 }))
    render((await orders({ pagina: '2' })) as ReactElement)
    expect(state.list).toHaveBeenCalledExactlyOnceWith({ fake: true }, 42, 2)
    expect(state.back).toEqual(['/orders?pagina=2'])
    expect(screen.getByText('Página 2 de 2')).toBeTruthy()
    const nav = screen.getByRole('navigation', { name: 'Paginação' })
    expect(
      within(nav)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual(['/orders', '/orders', '/orders?pagina=2'])
  })

  test('sem pedidos: o estado vazio, com a saída para os produtos', async () => {
    state.list.mockResolvedValue(page([]))
    render((await orders()) as ReactElement)
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'Você ainda não fez nenhum pedido',
    )
    expect(screen.getByRole('link', { name: 'Ver produtos' }).getAttribute('href')).toBe('/shop')
  })

  test.each([
    ['torta', 'abc'],
    ['zero', '0'],
    ['com zero à esquerda', '02'],
    ['repetida', ['1', '2']],
  ])('página %s: 404, sem ler o banco', async (_, pagina) => {
    await expect(orders({ pagina })).rejects.toThrow('NEXT_NOT_FOUND')
    expect(state.list).not.toHaveBeenCalled()
  })

  test('página além da última: 404', async () => {
    state.list.mockResolvedValue(page([], { page: 3, totalPages: 2, total: 11 }))
    await expect(orders({ pagina: '3' })).rejects.toThrow('NEXT_NOT_FOUND')
  })

  test('falha do banco vai à tela de erro, nunca "sem pedidos" (P-1142)', async () => {
    state.list.mockRejectedValue(new Error('banco fora'))
    await expect(orders()).rejects.toThrow('banco fora')
  })

  test('acessibilidade (axe)', async () => {
    state.list.mockResolvedValue(page([card(1)], { page: 1, totalPages: 2, total: 11 }))
    const { container } = render((await orders()) as ReactElement)
    expect(await axeViolations(container)).toEqual([])
  })
})

describe('Minha conta: os últimos pedidos', () => {
  test('os 3 mais novos e "Ver todos os pedidos" quando há mais', async () => {
    state.list.mockResolvedValue(page([card(5), card(4), card(3)], { total: 4, totalPages: 2 }))
    render((await AccountPage()) as ReactElement)
    expect(state.back).toEqual(['/account'])
    // Lê só os 3 que mostra (e as tentativas só deles), não a página de 10.
    expect(state.list).toHaveBeenCalledExactlyOnceWith({ fake: true }, 42, 1, 3)
    const section = screen.getByRole('region', { name: 'Últimos pedidos' })
    expect(
      within(section)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['Pedido K7P-2225', 'Pedido K7P-2224', 'Pedido K7P-2223'])
    expect(
      within(section).getByRole('link', { name: 'Ver todos os pedidos' }).getAttribute('href'),
    ).toBe('/orders')
  })

  test('até 3 pedidos: sem "Ver todos"', async () => {
    state.list.mockResolvedValue(page([card(1)]))
    render((await AccountPage()) as ReactElement)
    expect(screen.queryByRole('link', { name: 'Ver todos os pedidos' })).toBeNull()
  })

  test('sem pedidos: o estado vazio dentro da seção (título h3)', async () => {
    state.list.mockResolvedValue(page([]))
    render((await AccountPage()) as ReactElement)
    const section = screen.getByRole('region', { name: 'Últimos pedidos' })
    expect(within(section).getByRole('heading', { level: 3 }).textContent).toBe(
      'Você ainda não fez nenhum pedido',
    )
  })

  test('falha do banco vai à tela de erro, nunca "sem pedidos"', async () => {
    state.list.mockRejectedValue(new Error('banco fora'))
    await expect(AccountPage()).rejects.toThrow('banco fora')
  })
})
