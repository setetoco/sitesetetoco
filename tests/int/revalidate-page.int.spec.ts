import { revalidatePath, revalidateTag } from 'next/cache'
import type { PayloadRequest } from 'payload'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { revalidateDelete, revalidatePage } from '@/collections/Pages/hooks/revalidatePage'
import type { Page } from '@/payload-types'

/**
 * Página do CMS publicada, alterada ou apagada: o Next refaz o endereço novo e o antigo. A home
 * (`home`) mora em `/`. O `next/cache` já é falso nos testes (vitest.setup.ts).
 */
const page = (slug: string, status: 'draft' | 'published') =>
  ({ slug, _status: status }) as unknown as Page
const req = (context = {}) =>
  ({ payload: { logger: { info: vi.fn() } }, context }) as unknown as PayloadRequest
const change = (doc: Page, previousDoc: Page | undefined, context = {}) =>
  revalidatePage({ doc, previousDoc, req: req(context) } as never)

afterEach(() => {
  vi.mocked(revalidatePath).mockClear()
  vi.mocked(revalidateTag).mockClear()
})

/** O menu e o rodapé guardam o slug das páginas publicadas que citam (`getCachedGlobal`). */
const MENUS = [
  ['global_header', 'max'],
  ['global_footer', 'max'],
]

describe('revalidatePage', () => {
  test('publicada: o endereço dela; a home é /', () => {
    change(page('contato', 'published'), undefined)
    change(page('home', 'published'), undefined)
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([['/contato'], ['/']])
  })

  test('publicada que trocou de slug: o novo e o antigo', () => {
    change(page('fale-conosco', 'published'), page('contato', 'published'))
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([['/fale-conosco'], ['/contato']])
  })

  test('despublicada: só o antigo', () => {
    change(page('contato', 'draft'), page('contato', 'published'))
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([['/contato']])
  })

  test('rascunho de página nunca publicada: nada; disableRevalidate: nada', () => {
    change(page('nova', 'draft'), page('nova', 'draft'))
    change(page('contato', 'published'), undefined, { disableRevalidate: true })
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})

describe('menu e rodapé', () => {
  test.each([
    ['publicou', page('contato', 'published'), page('contato', 'draft')],
    ['despublicou', page('contato', 'draft'), page('contato', 'published')],
    ['trocou de slug', page('fale-conosco', 'published'), page('contato', 'published')],
  ])('%s: limpa o cache do menu e do rodapé', (_, doc, previous) => {
    change(doc, previous)
    expect(vi.mocked(revalidateTag).mock.calls).toEqual(MENUS)
  })

  test('só o texto mudou (mesmo slug, publicada): o menu fica', () => {
    change(page('contato', 'published'), page('contato', 'published'))
    expect(revalidateTag).not.toHaveBeenCalled()
  })

  test('apagada publicada: limpa; disableRevalidate: nada', () => {
    revalidateDelete({ doc: page('contato', 'published'), req: req() } as never)
    revalidateDelete({
      doc: page('sobre', 'published'),
      req: req({ disableRevalidate: true }),
    } as never)
    expect(vi.mocked(revalidateTag).mock.calls).toEqual(MENUS)
  })
})

describe('revalidateDelete', () => {
  test('apagada: o endereço dela; disableRevalidate: nada', () => {
    revalidateDelete({ doc: page('contato', 'published'), req: req() } as never)
    revalidateDelete({
      doc: page('home', 'published'),
      req: req({ disableRevalidate: true }),
    } as never)
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([['/contato']])
  })
})
