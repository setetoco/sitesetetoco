import type { CollectionSlug } from 'payload'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'

// Dependents first, so relationships are removed before the documents they point to.
const collections: CollectionSlug[] = [
  'transactions',
  'orders',
  'carts',
  'addresses',
  'variants',
  'products',
  'variantOptions',
  'variantTypes',
  'pages',
  'form-submissions',
  'forms',
  'categories',
  'orixas',
  'purposes',
  'materials',
  'media',
  'users',
]

/**
 * Deletes every document the test run created in the test database (created at or after `since`).
 */
export async function deleteDocsCreatedSince(since: Date): Promise<void> {
  const payload = await getPayload({ config })
  const context = { disableRevalidate: true }

  // Os submenus do cabeçalho apontam para categorias (relação obrigatória): os
  // das categorias criadas no teste saem antes delas, senão o banco recusa apagar.
  const header = await payload.findGlobal({ slug: 'header', depth: 1 })
  const menus = header.megaMenus ?? []
  const kept = menus.filter(
    ({ category }) => typeof category === 'object' && category.createdAt < since.toISOString(),
  )
  if (kept.length !== menus.length) {
    await payload.updateGlobal({
      slug: 'header',
      data: {
        megaMenus: kept.map((menu) => ({
          ...menu,
          category: typeof menu.category === 'object' ? menu.category.id : menu.category,
        })),
      },
      context,
    })
  }

  for (const collection of collections) {
    if (collection === 'media') {
      // Linha de mídia de teste sem arquivo (tests/helpers/media.ts): não existe no
      // Cloudinary, então sai direto do banco, sem o hook que apaga o arquivo.
      await payload.db.deleteMany({
        collection,
        where: {
          and: [
            { createdAt: { greater_than_equal: since.toISOString() } },
            { cloudinaryPublicId: { exists: false } },
          ],
        },
      })
    }
    await payload.delete({
      collection,
      where: { createdAt: { greater_than_equal: since.toISOString() } },
      // roda fora do Next (Playwright, Vitest): revalidar a home lançaria erro
      context,
    })
  }
}
