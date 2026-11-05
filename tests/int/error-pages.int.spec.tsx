import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import ErrorPage from '@/app/(app)/error'
import NotFound from '@/app/(app)/not-found'
import { BannerBlock } from '@/blocks/Banner/Component'
import type { BannerBlock as BannerBlockProps } from '@/payload-types'

import { findEnglishUiText } from '../../scripts/launch/english'

// O RichText real puxa o editor do painel (scss da UI do Payload), que o jsdom não carrega:
// aqui ele só mostra o texto, e o teste olha a caixa do Banner em volta.
vi.mock('@/components/RichText', () => ({
  RichText: ({ data }: { data: { root: { children: { children: { text: string }[] }[] } } }) => (
    <p>{data.root.children[0]?.children[0]?.text}</p>
  ),
}))

/**
 * Etapa 6, tarefa 13: 404 e erro da loja com `EmptyState` (sempre com o
 * próximo passo, docs/design.md Estados 1) e o bloco Banner nos pares de
 * feedback dos tokens. A cor solta do Banner é vigiada pelo guarda de cor
 * (tests/helpers/guarded.ts).
 */

afterEach(cleanup)

describe('página não encontrada', () => {
  test('título único da página e caminho de volta para a página inicial', () => {
    render(<NotFound />)
    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings.map((h) => h.textContent)).toEqual(['Página não encontrada'])
    expect(
      screen.getByRole('link', { name: 'Voltar para a página inicial' }).getAttribute('href'),
    ).toBe('/')
  })
})

describe('página de erro', () => {
  test('título único da página, e "Tentar de novo" busca os dados de novo (retry)', () => {
    const retry = vi.fn()
    const reset = vi.fn()
    render(
      <ErrorPage
        error={Object.assign(new Error('falhou'), { digest: 'x' })}
        retry={retry}
        reset={reset}
      />,
    )
    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings.map((h) => h.textContent)).toEqual(['Algo deu errado'])
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(retry).toHaveBeenCalledTimes(1)
    expect(reset).not.toHaveBeenCalled()
  })
})

describe('textos sem inglês (check:launch)', () => {
  test.each([
    'src/app/(app)/error.tsx',
    'src/app/(app)/not-found.tsx',
    'src/blocks/Banner/Component.tsx',
  ])('%s', (file) => {
    expect(findEnglishUiText(readFileSync(file, 'utf8'), file)).toEqual([])
  })
})

const content: BannerBlockProps['content'] = {
  root: {
    type: 'root',
    children: [
      {
        type: 'paragraph',
        children: [{ type: 'text', text: 'Entregas em todo o Brasil.', version: 1 }],
        version: 1,
      },
    ],
    direction: null,
    format: '',
    indent: 0,
    version: 1,
  },
}

describe('bloco Banner', () => {
  test.each([
    ['info', 'info'],
    ['warning', 'aviso'],
    ['error', 'erro'],
    ['success', 'sucesso'],
  ] as const)('estilo %s usa o par de feedback %s (texto sobre fundo)', (style, tone) => {
    render(<BannerBlock blockType="banner" style={style} content={content} />)
    const box = screen.getByText('Entregas em todo o Brasil.').closest('[data-slot="banner"]')
    expect(box?.className).toContain(`bg-feedback-${tone}-fundo`)
    expect(box?.className).toContain(`text-feedback-${tone}-texto`)
  })
})
