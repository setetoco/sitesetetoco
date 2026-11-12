import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { leaveToast, Toaster, toast } from '@/components/ui/sonner'

import { browserDropsFocusStolenOnBlur } from '../helpers/browserFocus'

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

const UNDO_MESSAGE = 'Item removido do carrinho.'

/** Mostra o aviso de remoção com "Desfazer" (8 s) e devolve o botão. */
function showUndo(onClick: () => void = () => {}) {
  show(() =>
    toast.success(UNDO_MESSAGE, { action: { label: 'Desfazer', onClick }, duration: 8_000 }),
  )
  return screen.getByRole('button', { name: 'Desfazer' })
}

/** Animação de saída do sonner 1.7 (`TIME_BEFORE_UNMOUNT`): fechado, o aviso ainda fica isto na tela. */
const EXIT_MS = 200

/**
 * Fecha o aviso (`close`, ou o prazo dele daqui a `closesIn` ms) e faz `event`
 * no último instante da saída: o aviso ainda está na tela e o sonner o retira
 * logo a seguir. O sonner refaz um aviso num timer, que aqui cai depois da
 * retirada: sem a trava, o aviso já retirado volta. O navegador chega a isso
 * quando a retirada atrasa (página ocupada) e o foco muda nesse meio-tempo.
 */
function closeThenAtLastInstant({
  close = () => {},
  closesIn = 0,
  event,
}: {
  close?: () => void
  closesIn?: number
  event: () => void
}) {
  const item = screen.getByText(UNDO_MESSAGE).closest('[data-sonner-toast]')!
  let leaving: string | null = null
  // Criado antes do timer de retirada do sonner: no mesmo instante, roda primeiro.
  setTimeout(() => {
    leaving = item.isConnected ? item.getAttribute('data-removed') : null
    act(event)
  }, closesIn + EXIT_MS)
  close()
  // Em dois passos: o React só desenha o "saindo" quando o `act` termina.
  act(() => {
    vi.advanceTimersByTime(closesIn)
  })
  act(() => {
    vi.advanceTimersByTime(EXIT_MS)
  })
  // O instante era mesmo o último: o aviso estava saindo e foi retirado logo depois.
  expect(leaving).toBe('true')
  expect(item.isConnected).toBe(false)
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

  // Como o "Desfazer" (`leaveToast`): com o foco deixado no "Fechar", o sonner o
  // devolveria só quando a lista de avisos sai da tela, por cima de onde o foco
  // estiver nessa hora.
  test('"Fechar" do erro: o foco volta na hora a quem o tinha antes do aviso e não pula depois', () => {
    browserDropsFocusStolenOnBlur()
    render(
      <>
        <button type="button">Antes do aviso</button>
        <button type="button">Outro ponto</button>
        <Toaster />
      </>,
    )
    const before = screen.getByRole('button', { name: 'Antes do aviso' })
    const elsewhere = screen.getByRole('button', { name: 'Outro ponto' })
    act(() => {
      before.focus()
    })
    show(() => toast.error('Falha no pagamento.'))
    const close = screen.getByRole('button', { name: 'Fechar' })
    act(() => {
      close.focus()
      fireEvent.click(close)
    })
    expect(document.activeElement).toBe(before)
    act(() => {
      elsewhere.focus()
    })
    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.activeElement).toBe(elsewhere)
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

  test('sucesso com ação: dois cliques seguidos fazem a ação uma vez só', () => {
    const onClick = vi.fn()
    render(<Toaster />)
    const button = showUndo(onClick)
    // fechado, o aviso ainda fica na tela durante a animação de saída
    fireEvent.click(button)
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledOnce()
  })

  test('fechado pelo botão, o aviso não volta quando o foco sai dele', () => {
    render(<Toaster />)
    const button = showUndo()
    act(() => {
      button.focus()
    })
    closeThenAtLastInstant({
      close: () => fireEvent.click(button),
      event: () => fireEvent.blur(button),
    })
    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(screen.queryByText(UNDO_MESSAGE)).toBeNull()
  })

  test('fechado pelo prazo, o aviso não volta quando o foco entra nele', () => {
    render(<Toaster />)
    const button = showUndo()
    // o `show` já gastou 10 ms dos 8 s
    closeThenAtLastInstant({ closesIn: 8_000 - 10, event: () => button.focus() })
    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(screen.queryByText(UNDO_MESSAGE)).toBeNull()
  })

  test('arrastado para fora, o aviso não volta quando o foco sai dele', () => {
    render(<Toaster />)
    const button = showUndo()
    act(() => {
      button.focus()
    })
    const text = screen.getByText(UNDO_MESSAGE)
    // o jsdom não tem captura de ponteiro (o sonner pede ao começar o arrasto)
    Object.assign(text, { setPointerCapture: () => {} })
    closeThenAtLastInstant({
      // o aviso fica embaixo, à esquerda: sai arrastado para a esquerda
      close: () => {
        fireEvent.pointerDown(text, { clientX: 100, clientY: 100 })
        fireEvent.pointerMove(text, { clientX: 60, clientY: 100 })
        fireEvent.pointerMove(text, { clientX: 20, clientY: 100 })
        fireEvent.pointerUp(text, { clientX: 20, clientY: 100 })
      },
      event: () => fireEvent.blur(button),
    })
    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(screen.queryByText(UNDO_MESSAGE)).toBeNull()
  })

  // O "Desfazer" do carrinho guarda o lugar da linha só enquanto pode acontecer.
  test('`onExpire`: avisa uma vez quando o aviso fecha sem a ação (pelo prazo ou arrastado)', () => {
    render(<Toaster />)
    const onExpire = vi.fn()
    show(() =>
      toast.success(UNDO_MESSAGE, {
        action: { label: 'Desfazer', onClick: () => {} },
        duration: 8_000,
        onExpire,
      }),
    )
    act(() => {
      vi.advanceTimersByTime(7_000)
    })
    expect(onExpire).not.toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(2_000)
    })
    expect(onExpire).toHaveBeenCalledOnce()

    const dragged = vi.fn()
    show(() =>
      toast.success(UNDO_MESSAGE, {
        action: { label: 'Desfazer', onClick: () => {} },
        duration: 8_000,
        onExpire: dragged,
      }),
    )
    const text = screen.getByText(UNDO_MESSAGE)
    Object.assign(text, { setPointerCapture: () => {} })
    fireEvent.pointerDown(text, { clientX: 100, clientY: 100 })
    fireEvent.pointerMove(text, { clientX: 60, clientY: 100 })
    fireEvent.pointerMove(text, { clientX: 20, clientY: 100 })
    fireEvent.pointerUp(text, { clientX: 20, clientY: 100 })
    // Na hora do arraste, bem antes dos 8 s do prazo.
    expect(dragged).toHaveBeenCalledOnce()
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(dragged).toHaveBeenCalledOnce()
  })

  test('`onExpire`: nunca depois da ação feita', () => {
    render(<Toaster />)
    const onExpire = vi.fn()
    show(() =>
      toast.success(UNDO_MESSAGE, {
        action: { label: 'Desfazer', onClick: () => {} },
        duration: 8_000,
        onExpire,
      }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(onExpire).not.toHaveBeenCalled()
  })

  test('leaveToast: tira o foco do aviso (o sonner o devolve a quem o tinha antes) e diz onde ele ficou; o `focus()` seguinte pousa', () => {
    browserDropsFocusStolenOnBlur()
    render(
      <>
        <button type="button">Antes do aviso</button>
        <button type="button">Resultado da ação</button>
        <Toaster />
      </>,
    )
    const before = screen.getByRole('button', { name: 'Antes do aviso' })
    const result = screen.getByRole('button', { name: 'Resultado da ação' })
    act(() => {
      before.focus()
    })
    const button = showUndo()
    act(() => {
      button.focus()
    })
    let leftAt: Element | null = null
    act(() => {
      leftAt = leaveToast()
    })
    expect(leftAt).toBe(before)
    expect(document.activeElement).toBe(before)
    act(() => {
      result.focus()
    })
    expect(document.activeElement).toBe(result)
  })

  test('leaveToast: com o foco fora do aviso, não mexe nele e devolve `null`', () => {
    render(
      <>
        <button type="button">Fora do aviso</button>
        <Toaster />
      </>,
    )
    showUndo()
    const outside = screen.getByRole('button', { name: 'Fora do aviso' })
    let leftAt: Element | null = outside
    act(() => {
      outside.focus()
      leftAt = leaveToast()
    })
    expect(leftAt).toBeNull()
    expect(document.activeElement).toBe(outside)
  })

  test('acima da barra presa (a do carrinho no celular); sem barra, a distância padrão do sonner', () => {
    render(<Toaster />)
    show(() => toast.success('Item adicionado ao carrinho.'))
    const toaster = document.querySelector<HTMLElement>('[data-sonner-toaster]')!
    // 32 px e 16 px (até 600 px de largura) são os padrões do sonner 1.7; a
    // variável só existe enquanto a barra está na tela (0 a partir de lg)
    expect(toaster.style.getPropertyValue('--offset-bottom')).toBe(
      'calc(32px + var(--altura-barra-fixa, 0px))',
    )
    expect(toaster.style.getPropertyValue('--mobile-offset-bottom')).toBe(
      'calc(16px + var(--altura-barra-fixa, 0px))',
    )
    expect(toaster.style.getPropertyValue('--offset-left')).toBe('32px')
    expect(toaster.style.getPropertyValue('--mobile-offset-left')).toBe('16px')
  })

  test('sem estilo nem cores próprias do sonner', () => {
    render(<Toaster />)
    show(() => toast.error('Erro'))
    const item = screen.getByRole('alert').closest('[data-sonner-toast]')
    expect(item?.getAttribute('data-rich-colors')).not.toBe('true')
    expect(item?.getAttribute('data-styled')).toBe('false')
  })
})
