import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { LoginForm } from '@/components/forms/LoginForm'

/** Enviando, o botão fica travado: dois cliques não fazem dois logins (e dois pedidos ao limite por IP). */
const auth = vi.hoisted(() => ({ login: vi.fn() }))
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ login: auth.login }) }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

afterEach(cleanup)

test('enviando: o botão fica desabilitado até a resposta', async () => {
  let answer = () => {}
  auth.login.mockImplementation(() => new Promise<void>((r) => (answer = r)))
  render(<LoginForm />)
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@exemplo.com' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'segredo' } })
  const button = screen.getByRole('button', { name: /Continue|Processing/ })
  await act(async () => fireEvent.click(button))
  expect(button.getAttribute('aria-disabled')).toBe('true')
  await act(async () => fireEvent.click(button))
  expect(auth.login).toHaveBeenCalledTimes(1)
  await act(async () => answer())
})
