import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { Media } from '@/components/Media'
import type { Media as MediaDoc } from '@/payload-types'

// Lido quando o módulo carrega.
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = 'nuvem-teste'
})

afterEach(cleanup)

const photo = {
  id: 1,
  alt: 'Vela branca',
  cloudinaryPublicId: 'loja/vela',
  width: 1600,
  height: 1200,
  url: 'https://res.cloudinary.com/loja/image/upload/loja/vela',
} as MediaDoc

/** Foto das molduras do template (heros, blocos): o arquivo certo para a largura da tela. */
describe('Media', () => {
  test('sem `size`: a tela inteira, nunca o maior arquivo para o celular', () => {
    const { container } = render(<Media resource={photo} />)
    expect(container.querySelector('img')?.getAttribute('sizes')).toBe('100vw')
  })

  test('o texto alternativo de quem usa vale sobre o da mídia', () => {
    const { container } = render(<Media resource={photo} alt="Capa da loja" />)
    expect(container.querySelector('img')?.getAttribute('alt')).toBe('Capa da loja')
  })
})
