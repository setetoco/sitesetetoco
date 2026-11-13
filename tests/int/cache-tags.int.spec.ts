import { revalidateTag } from 'next/cache'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { revalidateStoreTag } from '@/lib/cacheTags'

/** `revalidateTag` é o `vi.fn()` do `vitest.setup.ts`. */
describe('revalidateStoreTag: o perfil sai da tag', () => {
  afterEach(() => {
    vi.mocked(revalidateTag).mockClear()
  })

  test('catalog e home-showcase (preço, estoque, publicação) expiram na hora', () => {
    revalidateStoreTag('catalog')
    revalidateStoreTag('home-showcase')
    expect(vi.mocked(revalidateTag).mock.calls).toEqual([
      ['catalog', { expire: 0 }],
      ['home-showcase', { expire: 0 }],
    ])
  })

  test("conteúdo (categorias, cabeçalho, rodapé) segue com 'max'", () => {
    revalidateStoreTag('categories')
    revalidateStoreTag('global_header')
    revalidateStoreTag('global_footer')
    expect(vi.mocked(revalidateTag).mock.calls).toEqual([
      ['categories', 'max'],
      ['global_header', 'max'],
      ['global_footer', 'max'],
    ])
  })
})
