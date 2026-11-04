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
      context: { disableRevalidate: true },
    })
  }
}
