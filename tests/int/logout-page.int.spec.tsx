import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { LogoutPage } from '@/app/(app)/logout/LogoutPage'

vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ logout: async () => {} }) }))

afterEach(cleanup)

// A loja não tem `/search` (404): o link de compras vai para a vitrine.
test('depois de sair, o link de compras leva à vitrine que existe', async () => {
  render(<LogoutPage />)
  const links = await screen.findAllByRole('link')
  expect(links.map((link) => link.getAttribute('href'))).toEqual(['/shop', '/login'])
})
