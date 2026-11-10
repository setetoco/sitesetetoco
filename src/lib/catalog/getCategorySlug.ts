import configPromise from '@payload-config'
import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'

/**
 * Id → slug de todas as categorias, numa entrada só de cache (tag
 * `categories`, o salvar da categoria limpa). O id vem da URL: uma entrada
 * por id deixaria um robô encher o cache (e o banco) com `?category=1…999999`.
 */
const getCategorySlugs = unstable_cache(
  async (): Promise<Record<number, string>> => {
    const payload = await getPayload({ config: configPromise })
    const { docs } = await payload.find({
      collection: 'categories',
      overrideAccess: false,
      pagination: false,
      depth: 0,
      select: { slug: true },
    })
    return Object.fromEntries(docs.flatMap((doc) => (doc.slug ? [[doc.id, doc.slug]] : [])))
  },
  ['category-slugs'],
  { tags: ['categories'] },
)

/**
 * Slug da categoria pelo id: só para o link antigo do exemplo,
 * `/shop?category=<id>`, que vai para `/categoria/<slug>`. Id inexistente →
 * `null`, sem consulta própria.
 */
export async function getCategorySlug(id: number): Promise<string | null> {
  return (await getCategorySlugs())[id] ?? null
}
