import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'

import { ChipDemo } from '@/app/(app)/design-system/_sections/Demos'
import { CATEGORIES } from '@/lib/categories'

afterEach(cleanup)

describe('categorias reais da loja', () => {
  test('as 8 categorias, na ordem do cadastro', () => {
    expect(CATEGORIES).toEqual([
      'Firmas',
      'Pingentes',
      'Aromaterapia',
      'Pedrarias',
      'Naturais',
      'Chaveiros',
      'Velas',
      'Guias',
    ])
  })

  test('os chips do /design-system usam só as categorias reais', () => {
    render(<ChipDemo />)
    const labels = screen.getAllByRole('button').map((b) => b.textContent)
    expect(labels).toEqual([...CATEGORIES])
  })
})
