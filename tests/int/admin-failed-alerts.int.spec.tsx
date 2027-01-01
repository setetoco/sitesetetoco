import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type React from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { FailedAlerts } from '@/components/BeforeDashboard/FailedAlerts'
import type { FailedAlert } from '@/lib/failedAlert'

/** O aviso do painel com os e-mails que não saíram (A1 do item 7): a lista, o "Já resolvi" e o foco. */
vi.mock('@payloadcms/ui', () => ({
  Banner: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  // Como o do painel: desligado, só tira o clique; os atributos a mais vencem.
  Button: ({
    children,
    disabled,
    onClick,
    extraButtonProps,
  }: {
    children: React.ReactNode
    disabled?: boolean
    onClick?: () => void
    extraButtonProps?: object
  }) => (
    <button
      aria-disabled={disabled}
      disabled={disabled}
      onClick={disabled ? undefined : onClick}
      {...extraButtonProps}
    >
      {children}
    </button>
  ),
}))

const alert = (id: number, subject: string): FailedAlert => ({
  id,
  subject,
  when: '01/01/2027 às 01:12',
  links: [{ label: `Pedido nº ${id}`, url: `/admin/collections/orders/${id}` }],
  payment: null,
})
const ALERTS = [alert(3, 'Terceiro'), alert(2, 'Segundo'), alert(1, 'Primeiro')]

const show = (alerts: FailedAlert[]) =>
  render(
    <>
      <FailedAlerts alerts={alerts} endpoint="/api/avisos-por-email" afterId="titulo" />
      <h4 id="titulo" tabIndex={-1}>
        Bem-vindo
      </h4>
    </>,
  )
const buttons = () => screen.queryAllByRole('button', { name: 'Já resolvi' })
const press = async (index: number) => {
  buttons()[index]!.focus()
  await act(async () => {
    fireEvent.click(buttons()[index]!)
  })
}

let answer: () => Promise<Response>
beforeEach(() => {
  answer = async () => Response.json({ ok: true })
  vi.spyOn(globalThis, 'fetch').mockImplementation(() => answer())
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('os avisos que não saíram', () => {
  test('sem nenhum: nada no painel', () => {
    show([])
    expect(screen.queryByText(/Há avisos/)).toBeNull()
  })

  test('a frase do dono, e em cada linha o assunto, a data, o link e o botão descrito por ela', () => {
    show(ALERTS)
    expect(
      screen.getByText(
        'Há avisos por e-mail que não saíram. Confira cada um e, se for uma desistência, confirme à cliente por e-mail.',
      ),
    ).toBeTruthy()
    expect(buttons()).toHaveLength(3)
    const described = document.getElementById(buttons()[0]!.getAttribute('aria-describedby')!)
    expect(described?.textContent).toBe('Terceiro, 01/01/2027 às 01:12 · Pedido nº 3')
    expect(screen.getByRole('link', { name: 'Pedido nº 3' }).getAttribute('href')).toBe(
      '/admin/collections/orders/3',
    )
  })

  test('"Já resolvi": a linha some, e o foco vai ao botão seguinte, ao anterior e, no último, ao título', async () => {
    show(ALERTS)
    await press(1)
    expect(vi.mocked(fetch).mock.calls[0]![0]).toBe('/api/avisos-por-email/2/resolvido')
    expect(screen.queryByText('Segundo')).toBeNull()
    expect(document.activeElement).toBe(buttons()[1])
    expect(document.activeElement?.getAttribute('aria-describedby')).toMatch(/-1$/)
    await press(1)
    expect(document.activeElement).toBe(buttons()[0])
    await press(0)
    expect(buttons()).toHaveLength(0)
    expect(document.activeElement).toBe(screen.getByText('Bem-vindo'))
  })

  test.each([
    ['a loja recusou', async () => Response.json({ error: 'x' }, { status: 503 })],
    ['sem rede', () => Promise.reject(new TypeError('fetch failed'))],
  ])('%s: a linha e o foco ficam, com o erro dito; tentar de novo limpa', async (_name, fails) => {
    answer = fails as typeof answer
    show([ALERTS[0]!])
    await press(0)
    expect(screen.getByText('Terceiro')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe(
      'Não foi possível concluir agora. Tente de novo em instantes.',
    )
    expect(document.activeElement).toBe(buttons()[0])
    answer = async () => Response.json({ ok: true })
    await press(0)
    expect(screen.queryByText('Terceiro')).toBeNull()
  })

  test('o erro aparece na linha do botão apertado, não nas outras', async () => {
    answer = async () => Response.json({ error: 'x' }, { status: 503 })
    show(ALERTS)
    await press(1)
    const said = screen.getAllByRole('alert').map((region) => region.textContent)
    expect(said).toEqual(['', 'Não foi possível concluir agora. Tente de novo em instantes.', ''])
  })

  test('durante o envio: o leitor ouve "Enviando…", e o foco que o dono levou a outro lugar fica lá', async () => {
    let reply = (_response: Response) => {}
    answer = () => new Promise((resolve) => (reply = resolve))
    show(ALERTS)
    expect(screen.getByRole('status').textContent).toBe('')
    await press(0)
    expect(screen.getByRole('status').textContent).toBe('Enviando…')
    const other = screen.getByRole('link', { name: 'Pedido nº 1' })
    other.focus()
    await act(async () => reply(Response.json({ ok: true })))
    expect(screen.queryByText('Terceiro')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('')
    expect(document.activeElement).toBe(other)
  })

  test('durante o envio, outro clique não manda de novo, e o botão não perde o foco; sem resposta, solta', async () => {
    vi.useFakeTimers()
    vi.mocked(fetch).mockImplementation(
      (_url, init) =>
        new Promise((_, reject) =>
          init!.signal!.addEventListener('abort', () =>
            reject(new DOMException('x', 'AbortError')),
          ),
        ),
    )
    show(ALERTS)
    await press(0)
    await press(1)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect((buttons()[0] as HTMLButtonElement).disabled).toBe(false)
    await act(() => vi.advanceTimersByTimeAsync(15_000))
    expect(screen.getAllByRole('alert')[0]!.textContent).toMatch(/Não foi possível/)
    expect(buttons()[0]!.getAttribute('aria-disabled')).toBe('false')
  })
})
