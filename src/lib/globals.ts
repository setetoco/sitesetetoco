import type { Config } from '@/payload-types'

import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { unstable_cache } from 'next/cache'

type Global = keyof Config['globals']

async function getGlobal<T extends Global>(slug: T, depth = 0) {
  const payload = await getPayload({ config: configPromise })

  // Como o visitante: com o acesso total (padrão da Local API), o `depth` preencheria a
  // página em rascunho com o slug, e o menu e o rodapé mostrariam um link para um 404.
  return payload.findGlobal({ slug, depth, overrideAccess: false })
}

/**
 * Leitor cacheado de um global (cabeçalho, rodapé…), com a tag `global_<slug>`
 * que os hooks do global limpam (`revalidateTags` em src/lib/cacheTags.ts). A
 * profundidade entra na chave: outro `depth` é outro resultado.
 */
export const getCachedGlobal = <T extends Global>(slug: T, depth = 0) =>
  unstable_cache(async () => getGlobal<T>(slug, depth), [slug, `depth:${depth}`], {
    tags: [`global_${slug}`],
  })
