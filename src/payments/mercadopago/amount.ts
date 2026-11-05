import type { PayloadRequest } from 'payload'

import { installmentPlan, pixPrice } from '@/lib/payment'

/** Erro de pagamento com mensagem para o cliente (PT-BR) e o status HTTP da resposta. */
export class PaymentError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message)
    this.name = 'PaymentError'
  }
}

/** Item como foi cobrado: preço unitário em centavos lido do banco. */
export type ChargeItem = {
  product: number
  variant?: number
  title: string
  quantity: number
  unitCents: number
}

type CartLike = {
  id: number | string
  items?: { product?: unknown; variant?: unknown; quantity?: number | null }[] | null
}

type Priced = {
  _status?: 'draft' | 'published' | null
  deletedAt?: string | null
  inventory?: number | null
  priceInBRLEnabled?: boolean | null
  priceInBRL?: number | null
}

const UNAVAILABLE = 'Um item do carrinho não está mais disponível.'
export const PURCHASED = 'Este carrinho já foi comprado.'

/** Id numérico de uma relação do Payload (número, string numérica ou documento), ou undefined. */
export const idOf = (value: unknown): number | undefined => {
  const raw = typeof value === 'object' && value !== null ? (value as { id?: unknown }).id : value
  const id = typeof raw === 'string' && raw.trim() ? Number(raw) : raw
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : undefined
}

/** Preço vendável (centavos inteiros > 0) de um documento publicado, ou erro. */
function priceOf(doc: Priced | null): number {
  const price = doc?.priceInBRL
  if (!doc || doc._status !== 'published' || doc.deletedAt || !doc.priceInBRLEnabled) {
    throw new PaymentError(UNAVAILABLE, 409)
  }
  if (typeof price !== 'number' || !Number.isInteger(price) || price <= 0) {
    throw new PaymentError(UNAVAILABLE, 409)
  }
  return price
}

/**
 * Valor da compra a partir do banco: preço e estoque de cada produto ou variante,
 * nunca o `subtotal` do carrinho que veio do navegador. Estoque vazio conta como
 * zero (a loja só vende estoque físico).
 */
export async function cartCharge(
  req: PayloadRequest,
  cart: CartLike,
): Promise<{ items: ChargeItem[]; totalCents: number }> {
  // O carrinho que chega do plugin vem sem `purchasedAt` (ele busca só id, moeda,
  // e-mail, itens e subtotal): a verdade está no banco.
  const stored = await req.payload.findByID({
    collection: 'carts',
    id: cart.id,
    depth: 0,
    req,
    disableErrors: true,
  })
  if (!stored) throw new PaymentError('Carrinho não encontrado.', 404)
  if (stored.purchasedAt) throw new PaymentError(PURCHASED, 409)
  const items = cart.items ?? []
  if (items.length === 0) throw new PaymentError('O carrinho está vazio.')

  const charged: ChargeItem[] = []
  // Unidades pedidas por unidade de estoque: o mesmo item em várias linhas soma.
  const reserved = new Map<string, number>()
  for (const item of items) {
    const quantity = item.quantity
    if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1) {
      throw new PaymentError('Quantidade inválida no carrinho.')
    }
    const productID = idOf(item.product)
    if (!productID) throw new PaymentError(UNAVAILABLE, 409)
    const product = await req.payload.findByID({
      collection: 'products',
      id: productID,
      depth: 0,
      req,
      disableErrors: true,
    })
    const variantID = idOf(item.variant)
    if (product?.enableVariants && !variantID) {
      throw new PaymentError('Escolha a variação de um item do carrinho.')
    }

    let source: Priced | null = product
    if (variantID) {
      if (!product?.enableVariants) throw new PaymentError(UNAVAILABLE, 409)
      const variant = await req.payload.findByID({
        collection: 'variants',
        id: variantID,
        depth: 0,
        req,
        disableErrors: true,
      })
      if (!product || idOf(variant?.product) !== productID) throw new PaymentError(UNAVAILABLE, 409)
      priceOf(product) // o produto também precisa estar à venda
      source = variant
    }

    const unitCents = priceOf(source)
    const stockKey = variantID ? `variants:${variantID}` : `products:${productID}`
    const wanted = (reserved.get(stockKey) ?? 0) + quantity
    reserved.set(stockKey, wanted)
    if ((source?.inventory ?? 0) < wanted) {
      throw new PaymentError('Estoque insuficiente para um item do carrinho.', 409)
    }
    charged.push({
      product: productID,
      ...(variantID ? { variant: variantID } : {}),
      title: product!.title,
      quantity,
      unitCents,
    })
  }

  return {
    items: charged,
    totalCents: charged.reduce((sum, i) => sum + i.unitCents * i.quantity, 0),
  }
}

export const INSTALLMENTS_UNAVAILABLE = 'Número de parcelas indisponível para este valor.'

/**
 * Quanto cobrar e em quantas parcelas, só pelas regras de src/lib/payment.ts:
 * Pix com desconto à vista; cartão pelo total, sem juros, até o plano permitido.
 */
export function chargeFor(
  method: 'pix' | 'card',
  totalCents: number,
  installments = 1,
): { amountCents: number; installments: number } {
  if (method === 'pix') return { amountCents: pixPrice(totalCents), installments: 1 }
  const max = installmentPlan(totalCents)?.count ?? 1
  if (!Number.isInteger(installments) || installments < 1 || installments > max) {
    throw new PaymentError(INSTALLMENTS_UNAVAILABLE)
  }
  return { amountCents: totalCents, installments }
}
