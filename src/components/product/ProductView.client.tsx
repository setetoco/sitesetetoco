'use client'

import { Price } from '@/components/store/Price'
import { SectionTitle } from '@/components/store/SectionTitle'
import type { ProductPageData } from '@/lib/product/types'

type Props = {
  data: ProductPageData
  /** Variação aberta pela página (`?variacao` ou a padrão); `null` = sem variação ou nenhuma à venda. */
  initialVariantId: number | null
}

/** Compra do produto: nome e preço da variação escolhida (a galeria, o seletor e o botão vêm nas tarefas 8–11). */
export function ProductView({ data, initialVariantId }: Props) {
  const variant = data.variants.find((item) => item.id === initialVariantId) ?? null
  const cents = data.hasVariants ? (variant?.cents ?? null) : data.cents
  // Rascunho sem preço vendável (pré-visualização do painel): `cents` é 0, sem preço na tela.
  const showPrice = cents !== null && !(data.isDraft && cents === 0)

  return (
    <div className="flex flex-col gap-3">
      <SectionTitle as="h1">{data.title}</SectionTitle>
      {showPrice ? <Price as="p" cents={cents} className="text-xl font-semiforte" /> : null}
    </div>
  )
}
