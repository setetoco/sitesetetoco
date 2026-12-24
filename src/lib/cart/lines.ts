import type { PopulateType, SelectType } from 'payload'

import type { IconName } from '@/components/ui/icon'
import { categoryIcon } from '@/lib/categoryIcons'
import type { StoreImageData } from '@/lib/imageUsages'
import { slugifyPt } from '@/lib/slug'
import { formatCount } from '@/lib/locale'
import { productHref } from '@/lib/product/href'
import { selectableChoices, variantValue } from '@/lib/product/selection'
import { hasStock, idOf } from '@/lib/product/stock'
import type { VariantGroup } from '@/lib/product/types'
import { hasEveryOption } from '@/lib/product/variantLabel'
import type { Cart, Product, Variant, VariantOption, VariantType } from '@/payload-types'

import {
  forSaleUnitCents,
  isValidQuantity,
  stockKeyOf,
  totalsByStockKey,
  type StockSnapshot,
} from './rules'

/**
 * O que o provider do plugin pede ao ler o carrinho (`cartsFetchQuery`):
 * profundidade 2 (as opções da variação chegam com `value`/`label` e o tipo só
 * como id; o rótulo e a ordem dos tipos vêm do `variantTypes` do produto, na
 * mesma profundidade) e só os campos que as linhas leem. Preço e estoque daqui
 * são só exibição: o servidor recalcula tudo.
 *
 * Do carrinho, as linhas e o `purchasedAt` (o provider junta o `subtotal` dele): é
 * por ele que o navegador sabe que o carrinho já foi comprado e o esquece
 * (`src/components/Cart/PurchasedCartWatch.tsx`).
 */
export const cartFetchQuery: { depth: number; select: SelectType; populate: PopulateType } = {
  depth: 2,
  select: { items: true, purchasedAt: true },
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
}

/**
 * `unavailable` = fora de venda (sem preço vendável, sem estoque ou variação sem uma das opções) ou com
 * quantidade que não vale (não inteira ou abaixo de 1: só sai removendo a linha);
 * `unreadable` = o produto ou a variação veio só como id (despublicado, na
 * lixeira) ou o produto foi apagado de vez.
 */
type CartLineStatus = 'ok' | 'overStock' | 'unavailable' | 'unreadable'

/**
 * O nome que a loja mostra na linha que o navegador não consegue ler (`title`
 * `null`: produto despublicado ou na lixeira), no carrinho e no resumo do checkout.
 */
export const UNREADABLE_NAME = 'Produto indisponível'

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
  /** Desenho da 1ª categoria: o substituto da miniatura sem foto (sem categoria, a caixa neutra). */
  categoryIcon: IconName | null
  /** "Cor: Branca · Tamanho: Grande", na ordem dos tipos do produto. */
  variantLabel: string | null
  href: string | null
  photo: StoreImageData | null
  unitCents: number | null
  quantity: number
  /**
   * Até quanto esta linha pode ir: o estoque do item (o da rota de estoque, se
   * veio; senão o populado) menos o que as outras linhas do mesmo item já levam;
   * nunca abaixo de 0.
   */
  max: number
  /**
   * O estoque inteiro do item (o da rota de estoque, se veio; senão o populado),
   * sem descontar as outras linhas: é o número que a linha acima do estoque diz
   * ao cliente ("Só 5 disponíveis").
   */
  itemStock: number
  lineCents: number | null
}

type CartItem = NonNullable<Cart['items']>[number]

const objectOf = <T extends object>(value: number | T | null | undefined): T | null =>
  typeof value === 'object' ? value : null

/**
 * Foto da variação (item da galeria ligado a uma opção dela); senão, a primeira. Também a do item
 * na tela do pedido (`src/lib/order/read.ts`).
 */
export function photoOf(product: Product, variant: Variant | null): StoreImageData | null {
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

/** As opções da variação que a cliente lê: a opção ou o tipo na lixeira chegam só como id. */
function readableOptions(product: Product, variant: Variant): VariantOption[] {
  const types = new Set((product.variantTypes ?? []).map((type) => objectOf<VariantType>(type)?.id))
  return variant.options.flatMap((option) => {
    const read = objectOf<VariantOption>(option)
    return read && types.has(idOf(read.variantType)) ? [read] : []
  })
}

/**
 * Rótulo e valor do `?variacao=` da variação, pelos tipos do produto e na
 * ordem deles. O valor só sai com a variação que a página aceita
 * (`selectableChoices` de `selection.ts`, a mesma regra: uma opção em cada
 * tipo do produto e nenhuma fora deles). Senão, o rótulo mostra o que dá para
 * ler e o link vai sem `?variacao=` (a página abre na escolha padrão).
 */
export function variantDetails(
  product: Product,
  variant: Variant,
): { label: string | null; value: string | undefined } {
  const options = variant.options.flatMap((option) => objectOf<VariantOption>(option) ?? [])
  // Os grupos como a página os monta, cada um com as opções desta variação nele.
  const groups: VariantGroup[] = (product.variantTypes ?? []).map((rel) => {
    const type = objectOf<VariantType>(rel)
    return {
      typeId: idOf(rel) ?? 0,
      label: type?.label ?? '',
      options: type
        ? options
            .filter((option) => idOf(option.variantType) === type.id)
            .map((option) => ({
              id: option.id,
              label: option.label,
              slug: slugifyPt(option.value),
            }))
        : [],
    }
  })
  const chosen = { optionIds: variant.options.flatMap((option) => idOf(option) ?? []) }
  return {
    label:
      groups
        .flatMap((group) => (group.options[0] ? `${group.label}: ${group.options[0].label}` : []))
        .join(' · ') || null,
    value: selectableChoices(groups, chosen) ? variantValue(groups, chosen) : undefined,
  }
}

function toCartLine(
  item: CartItem & { id: string },
  totals: ReturnType<typeof totalsByStockKey>,
  snapshot: StockSnapshot | undefined,
  pixOpen: boolean,
): CartLineData {
  const productId = idOf(item.product) ?? null
  const variantId = idOf(item.variant)
  const product = objectOf(item.product)
  const variant = objectOf(item.variant)
  const fromRoute = variantId
    ? snapshot?.variacoes[variantId]
    : productId
      ? snapshot?.produtos[productId]
      : undefined
  const populated = variantId ? variant?.inventory : product?.inventory
  const stock = fromRoute ?? populated ?? 0
  // Linhas do mesmo item somam no estoque, como no pagamento.
  const stockKey = productId ? stockKeyOf({ product: productId, variant: variantId }) : undefined
  const requested = (stockKey && totals.get(stockKey)) ?? item.quantity
  const max = Math.max(0, stock - (requested - item.quantity))
  const base = {
    id: item.id,
    productId,
    variantId,
    quantity: item.quantity,
    max,
    itemStock: stock,
  }

  if (!product || (variantId && !variant)) {
    return {
      ...base,
      status: 'unreadable',
      title: null,
      category: null,
      categoryIcon: null,
      variantLabel: null,
      href: null,
      photo: null,
      unitCents: null,
      lineCents: null,
    }
  }

  const unitCents = forSaleUnitCents(product, { id: variantId, doc: variant })
  const firstCategory = objectOf(product.categories?.[0])
  const details = variant ? variantDetails(product, variant) : null
  const incomplete =
    !pixOpen && !!variant && !hasEveryOption(product, readableOptions(product, variant))
  return {
    ...base,
    status:
      unitCents === null || incomplete || !hasStock(stock) || !isValidQuantity(item.quantity)
        ? 'unavailable'
        : requested > stock
          ? 'overStock'
          : 'ok',
    title: product.title,
    category: firstCategory?.title ?? null,
    categoryIcon: firstCategory ? categoryIcon(firstCategory.icon) : null,
    variantLabel: details?.label ?? null,
    href: productHref(product.slug, details?.value),
    photo: photoOf(product, variant),
    unitCents,
    lineCents: unitCents === null ? null : unitCents * item.quantity,
  }
}

/**
 * As linhas do carrinho que viram linha na tela: o Payload dá id a toda linha
 * que grava; sem id não há o que remover.
 */
const itemsWithId = (cart: Cart | undefined) =>
  (cart?.items ?? []).flatMap((item) => (item.id ? [{ ...item, id: item.id }] : []))

/** Soma das quantidades: a contagem do carrinho (todas as linhas, indisponíveis inclusive). */
const sumQuantities = (rows: { quantity: number }[]) =>
  rows.reduce((total, row) => total + row.quantity, 0)

/**
 * Linhas do carrinho do plugin, na ordem dele, pela regra única de preço e
 * estoque (`src/lib/cart/rules.ts`). O estoque da rota (`GET /carrinho/estoque`)
 * vence o populado; id fora dele (não pedido à rota: ela responde todo id
 * pedido, com 0 o que saiu de venda) fica com o populado.
 *
 * `pixOpen`: o Pagamento acompanha um Pix já gerado, que não muda por uma opção que sumiu do painel
 * (decisão do dono, 24/12/2026): a situação e o preço da linha ficam. Cobrança nova, o servidor recusa.
 */
export function toCartLines(
  cart: Cart | undefined,
  stock?: StockSnapshot,
  { pixOpen = false }: { pixOpen?: boolean } = {},
): CartLineData[] {
  const items = itemsWithId(cart)
  const totals = totalsByStockKey(items)
  return items.map((item) => toCartLine(item, totals, stock, pixOpen))
}

/**
 * A contagem do `cartSummary` direto do carrinho, sem montar as linhas (preço,
 * estoque, foto): o ícone do cabeçalho (`MiniCart`) só precisa dela.
 */
export const cartCount = (cart: Cart | undefined): number => sumQuantities(itemsWithId(cart))

/**
 * Resumo do carrinho: `count` soma todas as linhas (é o que está no carrinho);
 * o subtotal soma só as `ok`, o que dá para comprar agora, como a cotação do
 * frete (`useShippingQuoteFor`): a `overStock` fica fora até a quantidade caber
 * no estoque, como a `unavailable` (decisão do dono, 03/12/2026); só finaliza
 * com linhas e todas `ok` (o pagamento recusa o carrinho inteiro por uma linha
 * fora de venda ou acima do estoque).
 */
export function cartSummary(lines: CartLineData[]): {
  count: number
  subtotalCents: number
  canCheckout: boolean
} {
  return {
    count: sumQuantities(lines),
    subtotalCents: lines.reduce(
      (total, line) => (line.status === 'ok' ? total + (line.lineCents ?? 0) : total),
      0,
    ),
    canCheckout: lines.length > 0 && lines.every((line) => line.status === 'ok'),
  }
}

/**
 * A contagem do carrinho em texto: "1 item", "3 itens", "1.234 itens"
 * (`formatCount`). A mesma ao lado do título de `/carrinho` e no nome do
 * botão e do link do carrinho do cabeçalho.
 */
export const itemsLabel = (count: number) =>
  `${formatCount(count)} ${count === 1 ? 'item' : 'itens'}`
