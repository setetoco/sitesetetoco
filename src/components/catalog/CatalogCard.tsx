'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'

import { ProductCard } from '@/components/store/ProductCard'
import type { StoreImageData } from '@/components/store/StoreImage'
import { toast } from '@/components/ui/sonner'

/** O que o card de um produto real precisa (vitrine da home e catálogo). */
export type CardProduct = {
  id: number
  slug: string
  title: string
  /** "A partir de" em centavos (`lowestPriceCents`). */
  cents: number
  /** 1ª categoria do produto. */
  category?: string
  image?: StoreImageData
  hasVariants: boolean
  inStock: boolean
}

/**
 * Card de produto real: `ProductCard` com o carrinho do plugin. Esgotado
 * bloqueia; com variação, a ação é "Ver opções" (a variação se escolhe na
 * página do produto); senão, adiciona direto.
 */
export function CatalogCard({ product, preload }: { product: CardProduct; preload?: boolean }) {
  const { addItem } = useCart()
  const availability = !product.inStock
    ? 'soldOut'
    : product.hasVariants
      ? 'hasOptions'
      : 'available'
  return (
    <ProductCard
      name={product.title}
      href={`/products/${product.slug}`}
      cents={product.cents}
      priceFrom={product.hasVariants}
      category={product.category}
      image={product.image}
      preload={preload}
      availability={availability}
      onAddToCart={async () => {
        await addItem({ product: product.id })
        toast.success('Item adicionado ao carrinho.')
      }}
    />
  )
}
