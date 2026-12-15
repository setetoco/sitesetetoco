import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { ACCOUNT_NAV_COPY, AccountNav } from '@/components/AccountNav'
import { takeSignOutRequest } from '@/components/Account/useSignOut'
import { axeViolations } from '../helpers/axe'

/**
 * Lote da parte 3 (D-0052): o menu da conta em português (T66), e o "Sair" é um botão que pede a
 * saída na memória da aba e abre /logout, que então sai sozinha (um link de fora só pergunta).
 */
const nav = vi.hoisted(() => ({ pathname: '/account', push: vi.fn<(href: string) => void>() }))
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: nav.push }),
}))

beforeEach(() => {
  nav.push.mockReset()
  takeSignOutRequest()
})
afterEach(cleanup)

describe('AccountNav', () => {
  test('os caminhos da conta, em português', () => {
    render(<AccountNav />)
    expect(
      screen.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      [ACCOUNT_NAV_COPY.settings, '/account'],
      [ACCOUNT_NAV_COPY.addresses, '/account/addresses'],
      [ACCOUNT_NAV_COPY.orders, '/orders'],
    ])
    expect(Object.values(ACCOUNT_NAV_COPY)).toEqual([
      'Minha conta',
      'Endereços',
      'Meus pedidos',
      'Sair',
    ])
  })

  test('"Sair" pede a saída e abre /logout', () => {
    render(<AccountNav />)
    expect(takeSignOutRequest()).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: ACCOUNT_NAV_COPY.signOut }))
    expect(nav.push).toHaveBeenCalledExactlyOnceWith('/logout')
    expect(takeSignOutRequest()).toBe(true)
  })

  test('acessibilidade (axe)', async () => {
    const { container } = render(<AccountNav />)
    expect(await axeViolations(container)).toEqual([])
  })
})
