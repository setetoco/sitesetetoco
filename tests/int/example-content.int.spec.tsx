import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { ExampleSeal } from '@/components/store/ExampleSeal'
import { envOf, isExampleOnlyVisible, isVisible } from '@/lib/example'

describe('conteúdo de exemplo', () => {
  it('esconde o exemplo em produção e mostra no desenvolvimento', () => {
    expect(isVisible(true, 'production')).toBe(false)
    expect(isVisible(true, 'development')).toBe(true)
  })

  it('conteúdo real aparece em qualquer ambiente', () => {
    expect(isVisible(false, 'production')).toBe(true)
    expect(isVisible(undefined, 'production')).toBe(true)
    expect(isVisible(null, 'production')).toBe(true)
  })

  it('bloco só de exemplo nunca aparece em produção', () => {
    expect(isExampleOnlyVisible('production')).toBe(false)
    expect(isExampleOnlyVisible('development')).toBe(true)
  })

  it('envOf converte o booleano de produção', () => {
    expect(envOf(true)).toBe('production')
    expect(envOf(false)).toBe('development')
  })

  it('selo mostra EXEMPLO só quando pedido', () => {
    const { rerender } = render(<ExampleSeal show />)
    const seal = screen.getByText('EXEMPLO')
    // camada "sobre link": fica por cima dos links esticados dos cartões do bloco
    expect(seal.className).toContain('z-sobre-link')
    rerender(<ExampleSeal show={false} />)
    expect(screen.queryByText('EXEMPLO')).toBeNull()
  })
})
