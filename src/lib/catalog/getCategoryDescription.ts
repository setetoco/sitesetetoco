import configPromise from '@payload-config'
import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'

/**
 * Frase da categoria (campo Descrição de `categories`): embaixo do `h1` e na
 * descrição do Google. Cacheada com a tag `categories` (o salvar da categoria
 * limpa). Fora do catálogo de propósito: a gaveta do celular recebe as listas
 * de filtro, e a frase não precisa ir junto.
 */
export const getCategoryDescription = unstable_cache(
  async (slug: string): Promise<string | null> => {
    const payload = await getPayload({ config: configPromise })
    const { docs } = await payload.find({
      collection: 'categories',
      where: { slug: { equals: slug } },
      limit: 1,
      pagination: false,
      depth: 0,
      select: { description: true },
    })
    return docs[0]?.description ?? null
  },
  ['category-description'],
  { tags: ['categories'] },
)
