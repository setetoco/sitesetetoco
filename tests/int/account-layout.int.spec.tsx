import { cleanup, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

/**
 * A moldura da conta (Minha conta, Meus pedidos e a tela do pedido): o menu só com login, e
 * nenhum aviso tirado do endereço da página. Só a loja escreve avisos na conta (P-1302): um link
 * de fora com `?error=` ou `?message=` mostraria um texto que parece da loja e não é. O axe do
 * menu está em `account-nav`: aqui, sem o CSS, os 2 menus (só 1 aparece por largura) contariam.
 */
const state = vi.hoisted(() => ({
  user: { id: 42 } as { id: number } | null,
  query: new URLSearchParams(),
}))

vi.mock('next/headers.js', () => ({ headers: async () => new Headers() }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', () => ({
  getPayload: async () => ({ auth: async () => ({ user: state.user }) }),
}))
vi.mock('next/navigation', () => ({
  usePathname: () => '/orders',
  useSearchParams: () => state.query,
}))

const { default: AccountLayout } = await import('@/app/(app)/(account)/layout')
const { pageOwner } = await import('@/providers/Auth/PageOwner')

const layout = async () =>
  render((await AccountLayout({ children: <h1>Meus pedidos</h1> })) as ReactElement)

afterEach(cleanup)

describe('moldura da conta', () => {
  test.each(['error', 'warning', 'success', 'message'])(
    'um ?%s= no endereço não vira aviso na tela',
    async (param) => {
      state.query = new URLSearchParams({ [param]: 'Sua conta foi bloqueada, ligue para 0800' })
      const { container } = await layout()
      expect(container.textContent).not.toContain('Sua conta foi bloqueada')
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Meus pedidos')
      state.query = new URLSearchParams()
    },
  )

  test('com login, o menu da conta (fileira no celular e coluna ao lado); sem login, nenhum', async () => {
    await layout()
    expect(screen.getAllByRole('navigation', { name: 'Minha conta' })).toHaveLength(2)
    // De quem é a tela, também no pedido não encontrado, que não passa pela página.
    expect(pageOwner()).toBe(42)
    cleanup()
    state.user = null
    await layout()
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(pageOwner()).toBeUndefined()
    state.user = { id: 42 }
  })
})
