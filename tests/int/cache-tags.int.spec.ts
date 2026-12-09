import { revalidateTag } from 'next/cache'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { Categories } from '@/collections/Categories'
import { Materials } from '@/collections/Materials'
import { Media } from '@/collections/Media'
import { Orixas } from '@/collections/Orixas'
import { Catalog } from '@/globals/Catalog'
import { Footer } from '@/globals/Footer'
import { revalidateStoreTag, revalidateTags } from '@/lib/cacheTags'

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

/** Hook do Payload que limpa as tags: o mesmo para salvar (coleção e global) e apagar. */
describe('revalidateTags', () => {
  afterEach(() => {
    vi.mocked(revalidateTag).mockClear()
  })

  const run = (hook: ReturnType<typeof revalidateTags>, context: Record<string, unknown>) =>
    hook({ doc: { id: 1 }, req: { context } } as unknown as Parameters<typeof hook>[0])

  test('limpa cada tag com o perfil dela e devolve o doc', () => {
    expect(run(revalidateTags('catalog', 'categories'), {})).toEqual({ id: 1 })
    expect(vi.mocked(revalidateTag).mock.calls).toEqual([
      ['catalog', { expire: 0 }],
      ['categories', 'max'],
    ])
  })

  test('respeita disableRevalidate (seed e testes fora do Next)', () => {
    expect(run(revalidateTags('catalog'), { disableRevalidate: true })).toEqual({ id: 1 })
    expect(revalidateTag).not.toHaveBeenCalled()
  })

  test('coleções e globais usam o mesmo hook', () => {
    const tagsOf = (hooks: unknown[] | undefined) => {
      vi.mocked(revalidateTag).mockClear()
      for (const hook of hooks ?? []) {
        if ((hook as { tags?: unknown }).tags) {
          run(hook as ReturnType<typeof revalidateTags>, {})
        }
      }
      return vi.mocked(revalidateTag).mock.calls.map(([tag]) => tag)
    }
    // a vitrine da home guarda o nome e o desenho da categoria e o nome do Orixá do card
    expect(tagsOf(Categories.hooks?.afterChange)).toEqual([
      'catalog',
      'categories',
      'home-showcase',
    ])
    expect(tagsOf(Categories.hooks?.afterDelete)).toEqual([
      'catalog',
      'categories',
      'home-showcase',
    ])
    expect(tagsOf(Orixas.hooks?.afterChange)).toEqual(['catalog', 'home-showcase'])
    expect(tagsOf(Orixas.hooks?.afterDelete)).toEqual(['catalog', 'home-showcase'])
    expect(tagsOf(Materials.hooks?.afterChange)).toEqual(['catalog'])
    expect(tagsOf(Materials.hooks?.afterDelete)).toEqual(['catalog'])
    expect(tagsOf(Media.hooks?.afterDelete)).toEqual(['catalog', 'home-showcase'])
    expect(tagsOf(Catalog.hooks?.afterChange)).toEqual(['catalog'])
    expect(tagsOf(Footer.hooks?.afterChange)).toEqual(['global_footer'])
  })
})
