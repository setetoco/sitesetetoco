import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { Toaster, toast } from '@/components/ui/sonner'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  act(() => {
    toast.dismiss()
    vi.runOnlyPendingTimers()
  })
  vi.useRealTimers()
  cleanup()
})

/** O sonner insere o toast num setTimeout: avança um tique depois de chamar. */
function show(fn: () => void) {
  act(() => {
    fn()
  })
  act(() => {
    vi.advanceTimersByTime(10)
  })
}

describe('toast da loja', () => {
  test('a região de avisos tem nome em português', () => {
    render(<Toaster />)
    expect(screen.getByRole('region', { name: /Notificações/ })).toBeTruthy()
  })

  test('erro é anunciado como alerta', () => {
    render(<Toaster />)
    show(() => toast.error('Não foi possível adicionar ao carrinho.'))
    expect(screen.getByRole('alert').textContent).toBe('Não foi possível adicionar ao carrinho.')
  })

  test('erro não some sozinho e fecha pelo botão "Fechar"', () => {
    render(<Toaster />)
    show(() => toast.error('Falha no pagamento.'))
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(screen.getByRole('alert')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  test('sucesso some sozinho e não é alerta', () => {
    render(<Toaster />)
    show(() => toast.success('Item adicionado ao carrinho.'))
    expect(screen.getByText('Item adicionado ao carrinho.')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(screen.queryByText('Item adicionado ao carrinho.')).toBeNull()
  })

  test('sucesso com ação: o botão faz a ação e fecha o aviso', () => {
    const onClick = vi.fn()
    render(<Toaster />)
    show(() =>
      toast.success('Item removido do carrinho.', {
        action: { label: 'Desfazer', onClick },
        duration: 8_000,
      }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
    expect(onClick).toHaveBeenCalledOnce()
    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(screen.queryByText('Item removido do carrinho.')).toBeNull()
  })

  test('sucesso com ação fica pelo tempo pedido (8 s) e some depois', () => {
    render(<Toaster />)
    show(() =>
      toast.success('Item removido do carrinho.', {
        action: { label: 'Desfazer', onClick: () => {} },
        duration: 8_000,
      }),
    )
    act(() => {
      vi.advanceTimersByTime(7_000)
    })
    expect(screen.getByText('Item removido do carrinho.')).toBeTruthy()
    act(() => {
      vi.advanceTimersByTime(3_000)
    })
    expect(screen.queryByText('Item removido do carrinho.')).toBeNull()
  })

  test('o tempo para enquanto o foco está no aviso (WCAG 2.2.1)', () => {
    render(<Toaster />)
    show(() =>
      toast.success('Item removido do carrinho.', {
        action: { label: 'Desfazer', onClick: () => {} },
        duration: 8_000,
      }),
    )
    act(() => {
      screen.getByRole('button', { name: 'Desfazer' }).focus()
    })
    act(() => {
      vi.advanceTimersByTime(30_000)
    })
    expect(screen.getByText('Item removido do carrinho.')).toBeTruthy()
  })

  test('o foco saiu do aviso: o tempo volta a correr e ele some', () => {
    render(
      <>
        <button type="button">Fora do aviso</button>
        <Toaster />
      </>,
    )
    show(() =>
      toast.success('Item removido do carrinho.', {
        action: { label: 'Desfazer', onClick: () => {} },
        duration: 8_000,
      }),
    )
    act(() => {
      screen.getByRole('button', { name: 'Desfazer' }).focus()
    })
    act(() => {
      vi.advanceTimersByTime(30_000)
    })
    act(() => {
      screen.getByRole('button', { name: 'Fora do aviso' }).focus()
    })
    act(() => {
      vi.advanceTimersByTime(9_000)
    })
    expect(screen.queryByText('Item removido do carrinho.')).toBeNull()
  })

  test('sem estilo nem cores próprias do sonner', () => {
    render(<Toaster />)
    show(() => toast.error('Erro'))
    const item = screen.getByRole('alert').closest('[data-sonner-toast]')
    expect(item?.getAttribute('data-rich-colors')).not.toBe('true')
    expect(item?.getAttribute('data-styled')).toBe('false')
  })
})
