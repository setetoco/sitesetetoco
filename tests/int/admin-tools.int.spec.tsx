import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { AdminBar } from '@/components/AdminBar'
import { LivePreviewListener } from '@/components/LivePreviewListener'

const auth = vi.hoisted(() => ({ user: null as unknown }))
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ user: auth.user }) }))
vi.mock('@payloadcms/admin-bar', () => ({
  PayloadAdminBar: ({ logo }: { logo: React.ReactNode }) => <div data-testid="barra">{logo}</div>,
}))
vi.mock('@payloadcms/live-preview-react', () => ({
  RefreshRouteOnSave: () => <div data-testid="ouvinte" />,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  auth.user = null
})

/**
 * Ferramentas do painel na loja: o visitante não baixa nem roda nada delas (a barra fazia um
 * pedido de usuário a mais e o ouvinte da pré-visualização recarregava a página ao montar).
 */
describe('barra do admin', () => {
  test.each([
    ['visitante', null],
    ['cliente', { id: 2, roles: ['customer'] }],
  ])('%s: nada', async (_, user) => {
    auth.user = user
    const { container } = render(<AdminBar />)
    await new Promise((r) => setTimeout(r, 20))
    expect(container.innerHTML).toBe('')
  })

  test('admin: a barra, em português', async () => {
    auth.user = { id: 1, roles: ['admin'] }
    render(<AdminBar />)
    expect((await screen.findByTestId('barra')).textContent).toBe('Painel')
  })
})

describe('ouvinte da pré-visualização ao vivo', () => {
  test('página aberta direto (visitante): nada', async () => {
    const { container } = render(<LivePreviewListener />)
    await new Promise((r) => setTimeout(r, 20))
    expect(container.innerHTML).toBe('')
  })

  test('dentro da moldura do painel: liga o ouvinte', async () => {
    vi.stubGlobal('top', {})
    render(<LivePreviewListener />)
    expect(await screen.findByTestId('ouvinte')).toBeTruthy()
  })

  test('na janela separada do painel (pop-out): liga o ouvinte', async () => {
    vi.stubGlobal('opener', {})
    render(<LivePreviewListener />)
    expect(await screen.findByTestId('ouvinte')).toBeTruthy()
  })
})
