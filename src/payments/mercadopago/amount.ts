import type { PayloadRequest } from 'payload'

import {
  forSaleUnitCents,
  isValidQuantity,
  type StockKey,
  stockKeyOf,
  totalsByStockKey,
} from '@/lib/cart/rules'
import { installmentPlan, orderTotals } from '@/lib/payment'
import { idOf } from '@/lib/product/stock'
import { variantLabelOf } from '@/lib/product/variantLabel'

/**
 * Erro de pagamento com mensagem para o cliente (PT-BR) e o status HTTP da resposta.
 * `code` e `details` (opcionais) vão ao corpo para a tela reagir (ex.: frete que mudou);
 * nunca levam dado pessoal.
 */
export class PaymentError extends Error {
  readonly code?: string
  readonly details?: Record<string, unknown>

  constructor(
    message: string,
    readonly status = 400,
    extra: { code?: string; details?: Record<string, unknown> } = {},
  ) {
    super(message)
    this.name = 'PaymentError'
    this.code = extra.code
    this.details = extra.details
  }
}

/** Item como foi cobrado: preço unitário em centavos lido do banco. */
export type ChargeItem = {
  product: number
  variant?: number
  title: string
  /** O nome da variação na compra ("Cor: Branca"); sem variação, nenhum. */
  variantTitle?: string
  quantity: number
  unitCents: number
}

type CartLike = {
  id: number | string
  items?: { product?: unknown; variant?: unknown; quantity?: number | null }[] | null
}

const UNAVAILABLE = 'Um item do carrinho não está mais disponível.'
/**
 * A variação escolhida perdeu a opção de um tipo (apagada ou na lixeira do painel; `hasEveryOption`).
 * Texto do dono (24/12/2026). Só sai se nada mais no carrinho impede a venda, e leva os itens já
 * calculados: o Pix gerado antes segue valendo se o resto não mudou (`/checkout/pix-aberto`).
 */
export class OptionGoneError extends PaymentError {
  constructor(
    title: string,
    readonly items: ChargeItem[],
  ) {
    super(
      `A opção escolhida de "${title}" não está mais disponível. Volte ao carrinho e remova o item para continuar.`,
      409,
    )
  }
}
export const PURCHASED = 'Este carrinho já foi comprado.'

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
  // Estoque de cada item de estoque, lido junto com o preço de cada linha.
  const inventory = new Map<StockKey, number>()
  /** O 1º produto cuja variação perdeu uma opção. */
  let optionGone: string | undefined
  for (const item of items) {
    const quantity = item.quantity
    if (!isValidQuantity(quantity)) {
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
    const variant = variantID
      ? await req.payload.findByID({
          collection: 'variants',
          id: variantID,
          depth: 0,
          req,
          disableErrors: true,
        })
      : null
    const unitCents = product && forSaleUnitCents(product, { id: variantID, doc: variant })
    if (!product || unitCents === null) throw new PaymentError(UNAVAILABLE, 409)

    const stock = (variant ?? product).inventory ?? 0
    inventory.set(stockKeyOf({ product: productID, variant: variantID }), stock)
    const variantTitle = variant ? await variantLabelOf(req, product, variant) : null
    // Sem o nome no retrato, a liquidação não saberia que o item tinha variação (`takeStock`).
    if (variant && !variantTitle) {
      req.payload.logger.error({
        msg: 'Variação sem a opção de um tipo do produto: item não vendido',
        productID,
        variantID,
      })
      optionGone ??= product.title
    }
    charged.push({
      product: productID,
      ...(variantID ? { variant: variantID } : {}),
      title: product.title,
      ...(variantTitle ? { variantTitle } : {}),
      quantity,
      unitCents,
    })
  }

  // Unidades pedidas por item de estoque: o mesmo item em várias linhas soma.
  for (const [key, wanted] of totalsByStockKey(charged)) {
    if ((inventory.get(key) ?? 0) < wanted) {
      throw new PaymentError('Estoque insuficiente para um item do carrinho.', 409)
    }
  }
  if (optionGone !== undefined) throw new OptionGoneError(optionGone, charged)

  return {
    items: charged,
    totalCents: charged.reduce((sum, i) => sum + i.unitCents * i.quantity, 0),
  }
}

export const INSTALLMENTS_UNAVAILABLE = 'Número de parcelas indisponível para este valor.'

/**
 * Quanto cobrar e em quantas parcelas, só pelas regras de src/lib/payment.ts
 * (`orderTotals`): Pix com desconto só nos produtos, frete cheio; cartão pelo
 * total com frete, sem juros, até o plano permitido sobre esse total.
 */
export function chargeFor(
  method: 'pix' | 'card',
  productsCents: number,
  shippingCents: number,
  installments = 1,
): { amountCents: number; installments: number; maxInstallments: number } {
  const { totalCents, pixCents } = orderTotals(productsCents, shippingCents)
  if (method === 'pix') return { amountCents: pixCents, installments: 1, maxInstallments: 1 }
  const max = installmentPlan(totalCents)?.count ?? 1
  if (!Number.isInteger(installments) || installments < 1 || installments > max) {
    throw new PaymentError(INSTALLMENTS_UNAVAILABLE)
  }
  // O máximo sem juros vai também na order (`max_installments`, orderMapping.ts).
  return { amountCents: totalCents, installments, maxInstallments: max }
}
