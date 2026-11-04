import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { toast } from '@payloadcms/ui'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { SeedButton } from '@/components/BeforeDashboard/SeedButton'

vi.mock('@payloadcms/ui', () => ({
  toast: {
    info: vi.fn(),
    error: vi.fn(),
    promise: vi.fn((promise: Promise<unknown>) => {
      // O toast real observa a rejeição para mostrar a mensagem de erro.
      void promise.catch(() => {})
    }),
  },
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('botão de dados de exemplo', () => {
  test.each(['http', 'rede'] as const)('falha de %s permite tentar novamente', async (failure) => {
    const fetchMock = vi.fn<typeof fetch>()
    if (failure === 'http') fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }))
    else fetchMock.mockRejectedValueOnce(new Error('detalhe interno que não deve aparecer na tela'))
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    render(<SeedButton />)
    const button = screen.getByRole('button', { name: 'Carregar dados de exemplo' })
    fireEvent.click(button)

    await waitFor(() => expect(screen.queryByText(/carregando…/i)).toBeNull())
    expect(screen.getByText(/tente de novo/i)).toBeTruthy()
    expect(screen.queryByText(/detalhe interno/)).toBeNull()
    expect((button as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(button)
    await screen.findByText(/pronto/)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenLastCalledWith('/next/seed', {
      method: 'POST',
      credentials: 'include',
    })
    expect(screen.queryByText(/tente de novo/i)).toBeNull()
  })

  test('durante a solicitação, bloqueia cliques e indica carregamento', async () => {
    let resolve!: (response: Response) => void
    const pending = new Promise<Response>((done) => {
      resolve = done
    })
    const fetchMock = vi.fn<typeof fetch>().mockReturnValue(pending)
    vi.stubGlobal('fetch', fetchMock)

    render(<SeedButton />)
    const button = screen.getByRole('button', { name: 'Carregar dados de exemplo' })
    fireEvent.click(button)
    expect((button as HTMLButtonElement).disabled).toBe(true)
    expect(button.getAttribute('aria-busy')).toBe('true')
    fireEvent.click(button)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolve(new Response(null, { status: 200 }))
    })
    expect((button as HTMLButtonElement).disabled).toBe(false)
    expect(button.getAttribute('aria-busy')).toBe('false')
    expect(screen.queryByText(/carregando…/i)).toBeNull()
  })

  test('após sucesso, não carrega os dados de novo', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    render(<SeedButton />)
    const button = screen.getByRole('button', { name: 'Carregar dados de exemplo' })
    fireEvent.click(button)
    await screen.findByText(/pronto/)
    fireEvent.click(button)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(toast.info).toHaveBeenCalledWith('Os dados de exemplo já foram carregados.')
  })
})
