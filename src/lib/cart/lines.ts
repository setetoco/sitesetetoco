import type { PopulateType } from 'payload'

import type { StoreImageData } from '@/components/store/StoreImage'
import { slugifyPt } from '@/fields/slug'
import { productHref } from '@/lib/product/href'
import { variantValue } from '@/lib/product/selection'
import { hasStock, idOf } from '@/lib/product/stock'
import type { VariantGroup } from '@/lib/product/types'
import type { Cart, Product, Variant, VariantOption, VariantType } from '@/payload-types'

import { forSaleUnitCents, stockKeyOf, totalsByStockKey, type StockSnapshot } from './rules'

/**
 * O que o provider do plugin pede ao ler o carrinho (`cartsFetchQuery`):
 * profundidade 2 (as opções da variação chegam com `value`/`label` e o tipo só
 * como id; o rótulo e a ordem dos tipos vêm do `variantTypes` do produto, na
 * mesma profundidade) e só os campos que as linhas leem. Preço e estoque daqui
 * são só exibição: o servidor recalcula tudo.
 */
export const cartFetchQuery = {
  depth: 2,
  populate: {
    products: {
      slug: true,
      title: true,
      gallery: true,
      // a 1ª categoria aparece na linha
      categories: true,
      inventory: true,
      enableVariants: true,
      variantTypes: true,
      priceInBRLEnabled: true,
      priceInBRL: true,
      _status: true,
      deletedAt: true,
    },
    variants: {
      // o mini-carrinho ainda mostra o título da variação (até a tarefa 10)
      title: true,
      product: true,
      // a linha da variação, o `?variacao=` e a foto da opção na galeria
      options: true,
      inventory: true,
      priceInBRLEnabled: true,
      priceInBRL: true,
      _status: true,
      deletedAt: true,
    },
  },
} satisfies { depth: number; populate: PopulateType }

/**
 * `unavailable` = fora de venda (sem preço vendável ou sem estoque);
 * `unreadable` = o produto ou a variação veio só como id (despublicado, na
 * lixeira) ou o produto foi apagado de vez.
 */
export type CartLineStatus = 'ok' | 'overStock' | 'unavailable' | 'unreadable'

/** Uma linha do carrinho como a loja mostra. Dinheiro em centavos. */
export type CartLineData = {
  id: string
  status: CartLineStatus
  /** `null` só com o produto apagado de vez (o banco deixa a relação vazia). */
  productId: number | null
  variantId?: number
  title: string | null
  /** Nome da 1ª categoria do produto. */
  category: string | null
  /** "Cor: Branca · Tamanho: Grande", na ordem dos tipos do produto. */
  variantLabel: string | null
  href: string | null
  photo: StoreImageData | null
  unitCents: number | null
  quantity: number
  /** Estoque do item (o da rota de estoque, se veio; senão o populado). */
  max: number
  lineCents: number | null
}

type CartItem = NonNullable<Cart['items']>[number]

const objectOf = <T extends object>(value: number | T | null | undefined): T | null =>
  typeof value === 'object' ? value : null

/** Foto da variação (item da galeria ligado a uma opção dela); senão, a primeira. */
function photoOf(product: Product, variant: Variant | null): StoreImageData | null {
  const optionIds = new Set((variant?.options ?? []).flatMap((option) => idOf(option) ?? []))
  const gallery = product.gallery ?? []
  const entry =
    gallery.find((row) => {
      const optionId = idOf(row.variantOption)
      return optionId !== undefined && optionIds.has(optionId)
    }) ?? gallery[0]
  const media = objectOf(entry?.image)
  return media?.cloudinaryPublicId ? { publicId: media.cloudinaryPublicId, alt: media.alt } : null
}

/**
 * Rótulo e valor do `?variacao=` da variação, pelos tipos do produto e na
 * ordem deles. Opção sem tipo no produto: o rótulo mostra o que dá para ler e o
 * link vai sem `?variacao=` (a página abre na escolha padrão).
 */
function variantDetails(
  product: Product,
  variant: Variant,
): { label: string | null; value: string | undefined } {
  const options = variant.options.flatMap((option) => objectOf<VariantOption>(option) ?? [])
  const chosen = (product.variantTypes ?? []).flatMap((rel) => {
    const type = objectOf<VariantType>(rel)
    const option = type && options.find((candidate) => idOf(candidate.variantType) === type.id)
    return type && option ? [{ type, option }] : []
  })
  const groups: VariantGroup[] = chosen.map(({ type, option }) => ({
    typeId: type.id,
    label: type.label,
    options: [{ id: option.id, label: option.label, slug: slugifyPt(option.value) }],
  }))
  const complete = chosen.length > 0 && chosen.length === variant.options.length
  return {
    label: chosen.map(({ type, option }) => `${type.label}: ${option.label}`).join(' · ') || null,
    value: complete ? variantValue(groups, { optionIds: options.map(({ id }) => id) }) : undefined,
  }
}

function toCartLine(
  item: CartItem & { id: string },
  totals: ReturnType<typeof totalsByStockKey>,
  stock: StockSnapshot | undefined,
): CartLineData {
  const productId = idOf(item.product) ?? null
  const variantId = idOf(item.variant)
  const product = objectOf(item.product)
  const variant = objectOf(item.variant)
  const fromRoute = variantId
    ? stock?.variacoes[variantId]
    : productId
      ? stock?.produtos[productId]
      : undefined
  const populated = variantId ? variant?.inventory : product?.inventory
  const max = fromRoute ?? populated ?? 0
  const base = { id: item.id, productId, variantId, quantity: item.quantity, max }

  if (!product || (variantId && !variant)) {
    return {
      ...base,
      status: 'unreadable',
      title: null,
      category: null,
      variantLabel: null,
      href: null,
      photo: null,
      unitCents: null,
      lineCents: null,
    }
  }

  const unitCents = forSaleUnitCents(product, { id: variantId, doc: variant })
  // Linhas do mesmo item somam no estoque, como no pagamento.
  const requested = totals.get(stockKeyOf({ product: product.id, variant: variantId })) ?? 0
  const details = variant ? variantDetails(product, variant) : null
  return {
    ...base,
    status:
      unitCents === null || !hasStock(max) ? 'unavailable' : requested > max ? 'overStock' : 'ok',
    title: product.title,
    category: objectOf(product.categories?.[0])?.title ?? null,
    variantLabel: details?.label ?? null,
    href: productHref(product.slug, details?.value),
    photo: photoOf(product, variant),
    unitCents,
    lineCents: unitCents === null ? null : unitCents * item.quantity,
  }
}

/**
 * Linhas do carrinho do plugin, na ordem dele, pela regra única de preço e
 * estoque (`src/lib/cart/rules.ts`). O estoque da rota (`GET /carrinho/estoque`)
 * vence o populado; id fora dele (ainda não buscado) fica com o populado.
 */
export function toCartLines(cart: Cart | undefined, stock?: StockSnapshot): CartLineData[] {
  // O Payload dá id a toda linha que grava; sem id não há o que remover.
  const items = (cart?.items ?? []).flatMap((item) => (item.id ? [{ ...item, id: item.id }] : []))
  const totals = totalsByStockKey(items)
  return items.map((item) => toCartLine(item, totals, stock))
}

/**
 * Resumo do carrinho: `count` soma todas as linhas (é o que está no carrinho);
 * o subtotal soma as `ok` e as `overStock` pela quantidade atual (o cliente vê
 * o item no total enquanto ajusta); só finaliza com linhas e todas `ok` (o
 * pagamento recusa o carrinho inteiro por uma linha fora de venda ou acima do
 * estoque).
 */
export function cartSummary(lines: CartLineData[]): {
  count: number
  subtotalCents: number
  canCheckout: boolean
} {
  return {
    count: lines.reduce((total, line) => total + line.quantity, 0),
    subtotalCents: lines.reduce(
      (total, line) =>
        line.status === 'ok' || line.status === 'overStock' ? total + (line.lineCents ?? 0) : total,
      0,
    ),
    canCheckout: lines.length > 0 && lines.every((line) => line.status === 'ok'),
  }
}
