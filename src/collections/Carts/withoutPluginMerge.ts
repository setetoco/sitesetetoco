import type { CollectionConfig } from 'payload'

/**
 * Tira o endpoint `POST /:id/merge` do plugin: a junção do carrinho de convidado no login é a
 * rota da loja (`/conta/carrinho`, src/lib/cart/mergeGuestCart.ts), numa transação, com os dois
 * carrinhos travados, estoque e recusas. A do plugin não era atômica, não conferia estoque e
 * juntava carrinho com pagamento. Para na subida se o plugin não tiver mais o endpoint (o nome
 * mudou: conferir se outro caminho de junção apareceu).
 */
export function withoutPluginMerge(
  endpoints: CollectionConfig['endpoints'],
): CollectionConfig['endpoints'] {
  const isMerge = (e: { path: string; method: string }) =>
    e.path === '/:id/merge' && e.method === 'post'
  if (!endpoints || !endpoints.some(isMerge)) {
    throw new Error('Endpoint POST /:id/merge do plugin de e-commerce não encontrado em carts.')
  }
  return endpoints.filter((e) => !isMerge(e))
}
