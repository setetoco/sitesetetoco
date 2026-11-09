import configPromise from '@payload-config'
import { getPayload } from 'payload'

/** Nota de todo achado: com notas iguais, a ordem é a do catálogo (mais novo primeiro). */
const SAME_SCORE = 1

/**
 * Busca provisória da `/shop?q=` (a rodada 7B troca esta função pela busca de
 * verdade, com índice, sinônimos e relevância). Produtos publicados cujo nome
 * contém cada palavra de `q` (`like` do Payload: sem diferença de maiúscula),
 * todos com a mesma nota: o resultado vai como `relevance` para
 * `runCatalogQuery`. A descrição fica de fora: é richText (jsonb) e o `like`
 * nela quebra no Postgres; a 7B também não a indexa.
 */
export async function searchProducts(q: string): Promise<Map<number, number>> {
  const payload = await getPayload({ config: configPromise })
  const { docs } = await payload.find({
    collection: 'products',
    draft: false,
    overrideAccess: false,
    pagination: false,
    depth: 0,
    select: {},
    where: {
      and: [{ _status: { equals: 'published' } }, { title: { like: q } }],
    },
  })
  return new Map(docs.map(({ id }) => [id, SAME_SCORE]))
}
