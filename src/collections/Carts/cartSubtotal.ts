import { randomBytes } from 'node:crypto'

import type { CollectionBeforeChangeHook, CollectionConfig, PayloadRequest } from 'payload'

import { idOf } from '@/lib/product/stock'

type Line = { product?: unknown; variant?: unknown; quantity?: number | null }

/**
 * O `beforeChange` do plugin (segredo do convidado e subtotal), com as leituras de preço na
 * transação do `req`. O do plugin lê sem o `req`, numa conexão a mais do banco: com a linha do
 * carrinho travada (`lockCartEdits.ts`) e as conexões ocupadas por quem espera a trava, quem
 * tem a trava nunca consegue a dela e a loja inteira para (achado F1 do Claude Security).
 * Preço vazio, ou de produto ou variação não publicados, conta como 0, não como `NaN` (P-1730): o
 * pagamento recalcula tudo do banco (`cartCharge`).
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
  data.subtotal = await linesSubtotal(req, data.items as Line[], data.currency)
  return data
}

/**
 * O subtotal de linhas de carrinho, com as leituras de preço na transação do `req`: a conta do
 * hook acima e a da sobra da compra (`moveLeftover`, em settle.ts), que grava o carrinho novo sem
 * passar por ele. Preço vazio, ou de produto ou variação não publicados, conta 0.
 */
export async function linesSubtotal(
  req: PayloadRequest,
  lines: readonly Line[],
  currency: string,
): Promise<number> {
  const field = `priceIn${currency}` as 'priceInBRL'
  // Uma leitura por coleção (P-2016): a linha com variação usa o preço dela; sem, o do produto.
  const prices = async (collection: 'products' | 'variants', ids: number[]) => {
    const unique = [...new Set(ids)]
    if (unique.length === 0) return new Map<number, number>()
    const { docs } = await req.payload.find({
      collection,
      // Só o publicado (P-1730): a Local API lê tudo, e o subtotal volta na resposta da API.
      where: { and: [{ id: { in: unique } }, { _status: { equals: 'published' } }] },
      depth: 0,
      limit: unique.length,
      pagination: false,
      select: { [field]: true },
      // O documento principal, fora da lixeira; o que falta (ou não está publicado) conta 0.
      // O subtotal é só exibição: o pagamento recalcula tudo e recusa o que saiu de venda.
      draft: false,
      overrideAccess: true,
      req,
    })
    const byId = new Map<number, number>()
    for (const doc of docs as unknown as ({ id: number } & Record<typeof field, unknown>)[]) {
      byId.set(doc.id, typeof doc[field] === 'number' ? doc[field] : 0)
    }
    return byId
  }
  const variantPrices = await prices(
    'variants',
    lines.flatMap((line) => idOf(line.variant) ?? []),
  )
  const productPrices = await prices(
    'products',
    lines.flatMap((line) => (idOf(line.variant) ? [] : (idOf(line.product) ?? []))),
  )
  let subtotal = 0
  for (const line of lines) {
    const variant = idOf(line.variant)
    const product = idOf(line.product)
    // Linha sem nada: não tem preço. A nova sem produto o cliente nem grava (`guardCartStock`).
    if (!variant && !product) continue
    const price = variant ? variantPrices.get(variant) : productPrices.get(product!)
    subtotal += (price ?? 0) * (line.quantity ?? 0)
  }
  return subtotal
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
