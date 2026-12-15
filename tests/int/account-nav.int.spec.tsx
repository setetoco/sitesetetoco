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

  test.each([
    ['/account', 'Minha conta'],
    ['/account/addresses', 'Endereços'],
    ['/orders', 'Meus pedidos'],
    ['/orders/K7P-2Q9M', 'Meus pedidos'],
  ])('em %s, o item aberto leva aria-current="page" (e só ele)', (pathname, label) => {
    nav.pathname = pathname
    render(<AccountNav />)
    const current = screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current'))
    expect(current.map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([
      [label, 'page'],
    ])
    nav.pathname = '/account'
  })

  test('"/ordersx" não é Meus pedidos', () => {
    nav.pathname = '/ordersx'
    render(<AccountNav />)
    expect(screen.getAllByRole('link').some((a) => a.hasAttribute('aria-current'))).toBe(false)
    nav.pathname = '/account'
  })

  test('no celular (fileira): os 3 caminhos e "Sair" na mesma lista, num menu com nome', () => {
    render(<AccountNav layout="row" />)
    const menu = screen.getByRole('navigation', { name: 'Minha conta' })
    const items = screen.getAllByRole('listitem').map((li) => li.textContent)
    expect(items).toEqual(['Minha conta', 'Endereços', 'Meus pedidos', 'Sair'])
    expect(menu.querySelector('hr')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: ACCOUNT_NAV_COPY.signOut }))
    expect(nav.push).toHaveBeenCalledExactlyOnceWith('/logout')
  })

  test('acessibilidade (axe)', async () => {
    const { container } = render(<AccountNav />)
    expect(await axeViolations(container)).toEqual([])
  })
})
