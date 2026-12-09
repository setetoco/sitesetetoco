import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import GlobalError from '@/app/global-error'

afterEach(cleanup)

/** Erro na layout da loja: a página de erro da loja em português, nunca a 500 do Next. */
describe('global-error', () => {
  test('mesmo texto do erro da loja, com tentar de novo e a saída para a página inicial', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const retry = vi.fn()
    render(<GlobalError error={new Error('banco fora')} retry={retry} />, {
      container: document.documentElement,
    })
    expect(document.documentElement.getAttribute('lang')).toBe('pt-BR')
    expect(screen.getByRole('heading', { level: 1, name: 'Algo deu errado' })).toBeTruthy()
    expect(
      screen.getByText(
        'Não conseguimos carregar esta página agora. Tente de novo em alguns instantes.',
      ),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(retry).toHaveBeenCalledOnce()
    expect(
      screen.getByRole('link', { name: 'Voltar para a página inicial' }).getAttribute('href'),
    ).toBe('/')
  })
})
