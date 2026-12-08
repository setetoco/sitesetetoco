import { randomBytes } from 'node:crypto'

import type { CollectionBeforeChangeHook, CollectionConfig } from 'payload'

import { idOf } from '@/lib/product/stock'

type Line = { product?: unknown; variant?: unknown; quantity?: number | null }

/**
 * O `beforeChange` do plugin (segredo do convidado e subtotal), com as leituras de preço na
 * transação do `req`. O do plugin lê sem o `req`, numa conexão a mais do banco: com a linha do
 * carrinho travada (`lockCartEdits.ts`) e as conexões ocupadas por quem espera a trava, quem
 * tem a trava nunca consegue a dela e a loja inteira para (achado F1 do Claude Security).
 * Preço vazio conta como 0, não como `NaN`: o pagamento recalcula tudo do banco (`cartCharge`).
 */
export const cartSubtotal: CollectionBeforeChangeHook = async ({ data, operation, req }) => {
  if (operation === 'create' && !data.customer && !data.secret) {
    const secret = randomBytes(20).toString('hex')
    data.secret = secret
    // A resposta da criação devolve o segredo uma vez (o `afterRead` do plugin).
    req.context.newCartSecret = secret
  }
  if (!Array.isArray(data.items)) {
    data.subtotal = 0
    return data
  }
  const field = `priceIn${data.currency}` as 'priceInBRL'
  let subtotal = 0
  for (const line of data.items as Line[]) {
    const variant = idOf(line.variant)
    const product = idOf(line.product)
    // Linha sem produto: a validação do campo recusa a gravação logo depois.
    if (!variant && !product) continue
    const doc = await req.payload.findByID({
      collection: variant ? 'variants' : 'products',
      id: (variant ?? product)!,
      depth: 0,
      select: { [field]: true },
      req,
    })
    subtotal +=
      ((doc as Record<typeof field, number | null | undefined>)[field] ?? 0) * (line.quantity ?? 0)
  }
  data.subtotal = subtotal
  return data
}

/**
 * Os `beforeChange` do carrinho com o do plugin trocado pelo `cartSubtotal`. Para na subida se
 * o plugin mudar a lista: um hook novo dele sairia sem ninguém ver.
 */
export function withCartSubtotal(
  hooks: NonNullable<CollectionConfig['hooks']>['beforeChange'],
): CollectionBeforeChangeHook[] {
  if (hooks?.length !== 1) {
    throw new Error(
      `O plugin de e-commerce mudou os beforeChange de carts (${hooks?.length ?? 0}, esperado 1).`,
    )
  }
  return [cartSubtotal]
}
