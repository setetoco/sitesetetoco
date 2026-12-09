import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { AdminBar } from '@/components/AdminBar'
import { LivePreviewListener } from '@/components/LivePreviewListener'

const auth = vi.hoisted(() => ({ user: null as unknown }))
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ user: auth.user }) }))
const barProps = vi.hoisted(() => ({ current: {} as Record<string, unknown> }))
vi.mock('@payloadcms/admin-bar', () => ({
  PayloadAdminBar: (props: { logo: React.ReactNode }) => {
    barProps.current = props
    return <div data-testid="barra">{props.logo}</div>
  },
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

  test('admin: login lido no mesmo endereço da página (com ou sem www), sem faixa vazia em volta', async () => {
    auth.user = { id: 1, roles: ['admin'] }
    render(<AdminBar />)
    const bar = await screen.findByTestId('barra')
    // '' = caminho relativo: o `/api/users/me` vai para onde a loja abriu, com o cookie
    expect(barProps.current.cmsURL).toBe('')
    // o espaço é da barra: se ela não aparecer, nada de faixa escura de 16 px
    for (let el = bar.parentElement; el; el = el.parentElement) {
      expect(el.className).not.toMatch(/\bp[ytb]?-/)
    }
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
