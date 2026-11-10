import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { PhotosSection } from '@/app/(app)/design-system/_sections/PhotosSection'

// `imageSizes` marcado: os usos da vitrine não têm teto de densidade, então o `sizes` da
// tabela e o calculado são iguais; a marca prova que a vitrine mostra o calculado.
vi.mock('@/lib/imageUsages', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/imageUsages')>()
  return { ...real, imageSizes: (usage: string) => `calculado:${usage}` }
})

afterEach(cleanup)

describe('/design-system, Fotos', () => {
  test('mostra o sizes que vai à foto (imageSizes), não o da tabela', () => {
    render(<PhotosSection />)
    for (const usage of ['productCard', 'category', 'blog']) {
      expect(screen.getByText(`sizes: calculado:${usage}`)).toBeTruthy()
    }
  })
})
