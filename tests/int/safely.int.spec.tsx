import { render, screen } from '@testing-library/react'
import { notFound } from 'next/navigation'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { BlockBoundary } from '@/blocks/BlockBoundary'
import { safely } from '@/lib/safely'

describe('safely', () => {
  it('devolve o valor quando resolve', async () => {
    const log = vi.fn()
    expect(await safely('x', async () => 42, log)).toBe(42)
    expect(log).not.toHaveBeenCalled()
  })

  it('devolve null e registra uma vez com o rótulo quando lança', async () => {
    const log = vi.fn()
    const result = await safely(
      'banners',
      async () => {
        throw new Error('falhou')
      },
      log,
    )
    expect(result).toBeNull()
    expect(log).toHaveBeenCalledTimes(1)
    expect(log.mock.calls[0]![0]).toContain('banners')
  })
})

function Boom(): never {
  throw new Error('quebrou')
}

describe('BlockBoundary', () => {
  afterEach(() => vi.restoreAllMocks())

  it('esconde o filho que lança e mantém o irmão', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <>
        <BlockBoundary name="quebrado">
          <Boom />
        </BlockBoundary>
        <p>irmão</p>
      </>,
    )
    expect(screen.getByText('irmão')).toBeTruthy()
    expect(spy.mock.calls.some((c) => String(c[0]).includes('quebrado'))).toBe(true)
  })

  it('mostra o filho quando não há erro', () => {
    render(
      <BlockBoundary name="ok">
        <p>conteúdo</p>
      </BlockBoundary>,
    )
    expect(screen.getByText('conteúdo')).toBeTruthy()
  })

  // notFound()/redirect() do Next são erros especiais do roteador: o bloco não pode engoli-los,
  // senão a página 404 nunca aparece. Devem subir até o boundary do Next.
  it('relança notFound() em vez de esconder', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const NotFound = (): never => notFound()
    expect(() =>
      render(
        <BlockBoundary name="rota">
          <NotFound />
        </BlockBoundary>,
      ),
    ).toThrow(
      expect.objectContaining({ digest: expect.stringContaining('NEXT_HTTP_ERROR_FALLBACK') }),
    )
  })
})
