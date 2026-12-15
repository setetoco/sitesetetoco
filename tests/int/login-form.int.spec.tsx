import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { LoginForm } from '@/components/forms/LoginForm'

/** Enviando, o botão fica travado: dois cliques não fazem dois logins (e dois pedidos ao limite por IP). */
const auth = vi.hoisted(() => ({
  login: vi.fn(),
  join: vi.fn(),
  push: vi.fn(),
  order: [] as string[],
}))
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ login: auth.login }) }))
vi.mock('@/components/Cart/useJoinGuestCart', () => ({
  useJoinGuestCart: () => auth.join,
  reloadTo: (url: string) => auth.push(url),
}))
vi.mock('next/navigation', () => ({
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

async function submit() {
  render(<LoginForm />)
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@exemplo.com' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'segredo' } })
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /Continue/ })))
}

test('entrou: junta o carrinho de convidado ao da conta e só depois recarrega na página', async () => {
  auth.order.length = 0
  auth.login.mockResolvedValue({ id: 9 })
  auth.join.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
    auth.order.push('junção')
  })
  auth.push.mockImplementation(() => auth.order.push('página'))
  await submit()
  await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  expect(auth.order).toEqual(['junção', 'página'])
  expect(auth.join).toHaveBeenCalledWith(9)
  expect(auth.push).toHaveBeenCalledWith('/account')
})

test('a junção falhou de vez (erro): a conta já entrou, e a página recarrega mesmo assim', async () => {
  auth.push.mockClear()
  auth.login.mockResolvedValue({ id: 9 })
  auth.join.mockRejectedValue(new Error('sem rede'))
  await submit()
  await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  expect(auth.push).toHaveBeenCalledWith('/account')
})

test('senha errada: nem junta o carrinho nem sai da página', async () => {
  auth.join.mockClear()
  auth.push.mockClear()
  auth.login.mockRejectedValue(new Error('401'))
  await submit()
  expect(auth.join).not.toHaveBeenCalled()
  expect(auth.push).not.toHaveBeenCalled()
})
