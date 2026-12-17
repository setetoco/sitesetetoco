import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import ErrorPage from '@/app/(app)/error'
import NotFound from '@/app/(app)/not-found'

import { findEnglishUiText } from '../../scripts/launch/english'

/**
 * Etapa 6, tarefa 13: 404 e erro da loja com `EmptyState` (sempre com o
 * próximo passo, docs/04-frontend/imagens.md Estados 1). O bloco Banner do
 * template saiu na camada 5 (decisão do dono, 09/12/2026).
 */

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('página não encontrada', () => {
  test('título único da página e caminho de volta para a página inicial', () => {
    render(<NotFound />)
    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings.map((h) => h.textContent)).toEqual(['Página não encontrada'])
    expect(
      screen.getByRole('link', { name: 'Voltar para a página inicial' }).getAttribute('href'),
    ).toBe('/')
  })

  test('ícone de busca (não a caixa aberta do estado vazio), decorativo', () => {
    const { container } = render(<NotFound />)
    expect(container.querySelector('svg.lucide-search[aria-hidden="true"]')).not.toBeNull()
    expect(container.querySelector('svg.lucide-package-open')).toBeNull()
  })
})

describe('página de erro', () => {
  const error = Object.assign(new Error('falhou'), { digest: 'x' })

  test('título único da página, e "Tentar de novo" busca os dados de novo (retry)', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const retry = vi.fn()
    const reset = vi.fn()
    render(<ErrorPage error={error} retry={retry} reset={reset} />)
    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings.map((h) => h.textContent)).toEqual(['Algo deu errado'])
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(retry).toHaveBeenCalledTimes(1)
    expect(reset).not.toHaveBeenCalled()
  })

  test('registra o erro no console (docs do Next), uma vez por erro', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { rerender } = render(<ErrorPage error={error} retry={vi.fn()} reset={vi.fn()} />)
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith(error)
    rerender(<ErrorPage error={error} retry={vi.fn()} reset={vi.fn()} />)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  test('segundo caminho: link para a página inicial (nunca beco sem saída)', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<ErrorPage error={error} retry={vi.fn()} reset={vi.fn()} />)
    expect(
      screen.getByRole('link', { name: 'Voltar para a página inicial' }).getAttribute('href'),
    ).toBe('/')
  })

  test('ícone de alerta, decorativo', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { container } = render(<ErrorPage error={error} retry={vi.fn()} reset={vi.fn()} />)
    expect(container.querySelector('svg.lucide-circle-alert[aria-hidden="true"]')).not.toBeNull()
    expect(container.querySelector('svg.lucide-package-open')).toBeNull()
  })
})

// P-1192: o 404 de um endereço sem rota dentro da zona rígida (`/checkout/xyz`) era estático, sem
// o nonce da CSP: os scripts dele seriam bloqueados. Renderizado a cada pedido, o Next põe o nonce.
describe('404 global', () => {
  test('é renderizado a cada pedido (`connection`), para levar o nonce da CSP', async () => {
    vi.resetModules()
    const connection = vi.fn(async () => undefined)
    vi.doMock('next/server', async (importOriginal) => ({
      ...(await importOriginal<typeof import('next/server')>()),
      connection,
    }))
    vi.doMock('next/font/local', () => ({ default: () => ({ variable: 'fonte' }) }))
    try {
      const { default: GlobalNotFound } = await import('@/app/global-not-found')
      const page = await GlobalNotFound()
      expect(connection).toHaveBeenCalledTimes(1)
      render(page)
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Página não encontrada')
    } finally {
      vi.doUnmock('next/server')
      vi.doUnmock('next/font/local')
    }
  })
})

describe('textos sem inglês (check:launch)', () => {
  test.each([
    'src/app/(app)/error.tsx',
    'src/app/(app)/not-found.tsx',
    'src/app/global-not-found.tsx',
    'src/app/not-found.tsx',
  ])('%s', (file) => {
    expect(findEnglishUiText(readFileSync(file, 'utf8'), file)).toEqual([])
  })
})
