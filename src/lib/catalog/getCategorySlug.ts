import configPromise from '@payload-config'
import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'

/**
 * Slug da categoria pelo id: só para o link antigo do exemplo,
 * `/shop?category=<id>`, que vai para `/categoria/<slug>`. Id inexistente →
 * `null`. Cacheado com a tag `categories` (o salvar da categoria limpa).
 */
export const getCategorySlug = unstable_cache(
  async (id: number): Promise<string | null> => {
    const payload = await getPayload({ config: configPromise })
    const { docs } = await payload.find({
      collection: 'categories',
      overrideAccess: false,
      where: { id: { equals: id } },
      limit: 1,
      pagination: false,
      depth: 0,
      select: { slug: true },
    })
    return docs[0]?.slug ?? null
  },
  ['category-slug'],
  { tags: ['categories'] },
)
