import type { PayloadRequest } from 'payload'
import { revalidateTag } from 'next/cache'

/** Tags dos caches da loja (`unstable_cache` e `getCachedGlobal`). */
export type StoreTag =
  'catalog' | 'home-showcase' | 'categories' | 'global_header' | 'global_footer'

/**
 * `catalog` e `home-showcase` guardam preço, estoque e o que está publicado: expiram na
 * hora (`{ expire: 0 }`), e a 1ª visita depois da mudança já busca o dado novo. As
 * outras (conteúdo) usam `'max'`: a 1ª visita ainda recebe a página guardada.
 *
 * Toda limpeza passa por aqui porque um `'max'` na mesma tag logo depois de um
 * `{ expire: 0 }` regrava a expiração para daqui a 1 ano e a cancela (ex.: mudar o
 * preço e logo salvar uma foto). Os hooks do Payload não podem usar `updateTag` (só
 * Server Action): a documentação do Next manda `{ expire: 0 }` nesse caso.
 */
const IMMEDIATE: ReadonlySet<StoreTag> = new Set(['catalog', 'home-showcase'])

export function revalidateStoreTag(tag: StoreTag): void {
  revalidateTag(tag, IMMEDIATE.has(tag) ? { expire: 0 } : 'max')
}

/**
 * Hook do Payload que limpa estas tags depois de gravar: serve de `afterChange` de coleção e
 * de global e de `afterDelete`. Pula com `context.disableRevalidate` (seed e scripts fora do
 * Next, onde revalidar lança erro). As tags ficam em `.tags`, para os testes acharem o hook.
 */
export function revalidateTags(...tags: StoreTag[]) {
  const hook = <T>({ doc, req: { context } }: { doc: T; req: PayloadRequest }): T => {
    if (!context.disableRevalidate) tags.forEach(revalidateStoreTag)
    return doc
  }
  return Object.assign(hook, { tags })
}
