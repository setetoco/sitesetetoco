'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

import { AddToCart } from '@/components/Cart/AddToCart'
import { VariantPicker } from '@/components/product/VariantPicker.client'
import { Badge } from '@/components/store/Badge'
import { Price } from '@/components/store/Price'
import { SectionTitle } from '@/components/store/SectionTitle'
import { SecurityNotice } from '@/components/store/SecurityNotice'
import { formatMeasure } from '@/lib/locale'
import { productHref } from '@/lib/product/href'
import { isBuyable, variantValue } from '@/lib/product/selection'
import type { PageVariant, ProductPageData } from '@/lib/product/types'
import { cn } from '@/utilities/cn'

type Props = {
  /** Só o que a compra mostra: os textos longos (descrição, uso) e o SEO ficam no servidor. */
  data: Omit<ProductPageData, 'description' | 'usageCare' | 'meta'>
  /** Variação aberta pela página (`?variacao` ou a padrão); `null` = sem variação ou nenhuma à venda. */
  initialVariantId: number | null
}

/**
 * Galeria × compra, como o `.pdp` de produto.html: lado a lado a partir de
 * `lg` (galeria presa ao rolar, abaixo do cabeçalho preso), uma coluna abaixo.
 * A variação escolhida mora aqui: troca preço, selo e o que vai ao carrinho e
 * atualiza o endereço sem recarregar nem rolar.
 */
export function ProductView({ data, initialVariantId }: Props) {
  const router = useRouter()
  const findVariant = (id: number | null) => data.variants.find((item) => item.id === id) ?? null
  const [variant, setVariant] = useState<PageVariant | null>(() => findVariant(initialVariantId))
  // O servidor mandou outra variação (link, voltar do navegador): a tela segue o endereço.
  const [shownInitial, setShownInitial] = useState(initialVariantId)
  if (initialVariantId !== shownInitial) {
    setShownInitial(initialVariantId)
    setVariant(findVariant(initialVariantId))
  }

  const select = (next: PageVariant) => {
    setVariant(next)
    router.replace(productHref(data.slug, variantValue(data.groups, next)), { scroll: false })
  }

  // Variações ligadas sem nenhuma à venda: o "a partir de" do produto, esgotado.
  const cents = data.hasVariants ? (variant?.cents ?? data.cents) : data.cents
  // Rascunho sem preço vendável (pré-visualização do painel): `cents` é 0, sem preço na tela.
  const showPrice = !(data.isDraft && cents === 0)
  const available =
    showPrice && (data.hasVariants ? variant !== null && isBuyable(variant) : data.inventory > 0)
  const priceTone = available ? 'text-texto-primario' : 'text-texto-secundario'

  return (
    <article className="mb-secao grid items-start gap-6 lg:grid-cols-[1.05fr_0.95fr] lg:gap-10">
      {/* Tarefa 10: <ProductGallery photos={data.gallery} activeOptionIds={variant?.optionIds ?? []} productName={data.title} /> */}
      <div className="lg:sticky lg:top-[calc(var(--spacing-altura-cabecalho)+var(--spacing-altura-menu-categorias)+--spacing(4))]" />

      <section aria-label="Informações de compra" className="flex flex-col gap-4.5">
        <SectionTitle as="h1" eyebrow={data.category?.title} className="text-balance">
          {data.title}
        </SectionTitle>

        <div>
          <Badge tone={available ? 'success' : 'error'}>
            {available ? 'Disponível' : 'Esgotado'}
          </Badge>
        </div>

        {showPrice ? (
          <div className="flex flex-col gap-1">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <Price cents={cents} className={cn('text-2xl font-forte lg:text-3xl', priceTone)} />
              {/* "700 g" nunca quebra entre o número e a unidade */}
              {data.weightGrams !== null ? (
                <span className="text-sm text-texto-secundario">
                  unidade · {formatMeasure(data.weightGrams)}&nbsp;g
                </span>
              ) : null}
            </p>
            <Price as="p" variant="pix" cents={cents} className="text-sm text-texto-secundario" />
            <Price
              as="p"
              variant="installments"
              cents={cents}
              className="text-sm text-texto-secundario"
            />
          </div>
        ) : null}

        {data.hasVariants && variant ? (
          <VariantPicker
            groups={data.groups}
            variants={data.variants}
            selected={variant}
            action={productHref(data.slug)}
            onSelect={select}
          />
        ) : null}

        {data.safetyNotice ? <SecurityNotice>{data.safetyNotice}</SecurityNotice> : null}

        <div className="flex flex-col gap-2">
          <AddToCart productId={data.id} variantId={variant?.id} soldOut={!available} />
          <p className="text-center text-xs text-texto-secundario">Compra segura · Mercado Pago</p>
        </div>

        {/* Tarefa 11: <ProductSpecs rows={specRows(data, variant?.sku ?? data.sku)} /> */}
      </section>
    </article>
  )
}
