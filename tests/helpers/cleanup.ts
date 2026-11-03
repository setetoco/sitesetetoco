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
    await payload.delete({
      collection,
      where: { createdAt: { greater_than_equal: since.toISOString() } },
    })
  }
}
