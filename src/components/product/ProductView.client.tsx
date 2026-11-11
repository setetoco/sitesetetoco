'use client'

import { useSearchParams } from 'next/navigation'

import { AddToCart } from '@/components/Cart/AddToCart'
import { ProductGallery } from '@/components/product/ProductGallery.client'
import { ProductSpecs } from '@/components/product/ProductSpecs'
import { VariantPicker } from '@/components/product/VariantPicker.client'
import { Badge } from '@/components/store/Badge'
import { Price } from '@/components/store/Price'
import { SectionTitle } from '@/components/store/SectionTitle'
import { SecurityNotice } from '@/components/store/SecurityNotice'
import { formatMeasure } from '@/lib/locale'
import { productHref } from '@/lib/product/href'
import { isBuyable, VARIANT_PARAM, variantFromParam, variantValue } from '@/lib/product/selection'
import { specRows } from '@/lib/product/specs'
import { hasStock } from '@/lib/product/stock'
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
 * Os dois invólucros levam `min-w-0`: sem isso a coluna da grade cresce até a
 * largura mínima das miniaturas e a página rola de lado em 320 px.
 * A variação escolhida é a do endereço (`?variacao`), sem estado próprio: a
 * troca empilha o endereço no histórico (`pushState`, que o Next sincroniza com
 * `useSearchParams` sem ir ao servidor), e voltar/avançar restaura a anterior.
 * Sem parâmetro (ou desconhecido), vale a escolha que a página fez no servidor.
 * A página é dinâmica, então `useSearchParams` já vem preenchido no HTML inicial.
 */
export function ProductView({ data, initialVariantId }: Props) {
  // O mesmo formato do `searchParams` do servidor: um valor = o texto, repetido = a lista
  // (que `variantFromParam` recusa). Com `get` o navegador abriria o 1º valor e o servidor a padrão.
  const values = useSearchParams().getAll(VARIANT_PARAM)
  const variant: PageVariant | null =
    variantFromParam(data, values.length === 1 ? values[0] : values) ??
    data.variants.find((item) => item.id === initialVariantId) ??
    null

  const select = (next: PageVariant) => {
    window.history.pushState(null, '', productHref(data.slug, variantValue(data.groups, next)))
  }

  // Variações ligadas sem nenhuma à venda: o "a partir de" do produto, esgotado.
  // Variação escolhida (por `?variacao`) sem preço: nenhum preço, nem o de outra.
  const cents = data.hasVariants && variant ? variant.cents : data.cents
  // Rascunho sem preço vendável (pré-visualização do painel): `cents` é 0, sem preço na tela.
  const priceCents = cents !== null && !(data.isDraft && cents === 0) ? cents : null
  const available =
    priceCents !== null &&
    (data.hasVariants ? variant !== null && isBuyable(variant) : hasStock(data.inventory))
  const priceTone = available ? 'text-texto-primario' : 'text-texto-secundario'

  return (
    <article className="mb-secao grid items-start gap-6 lg:grid-cols-[1.05fr_0.95fr] lg:gap-10">
      <div className="min-w-0 lg:sticky lg:top-[calc(var(--spacing-altura-cabecalho)+var(--spacing-altura-menu-categorias)+--spacing(4))]">
        <ProductGallery
          photos={data.gallery}
          activeOptionIds={variant?.optionIds ?? []}
          productName={data.title}
        />
      </div>

      <section aria-label="Informações de compra" className="flex min-w-0 flex-col gap-4.5">
        <SectionTitle as="h1" eyebrow={data.category?.title} className="text-balance">
          {data.title}
        </SectionTitle>

        <div>
          <Badge tone={available ? 'success' : 'error'} size="lg">
            {available ? 'Disponível' : 'Esgotado'}
          </Badge>
        </div>

        {priceCents !== null ? (
          <div className="flex flex-col gap-1">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <Price
                cents={priceCents}
                className={cn('text-2xl font-forte lg:text-3xl', priceTone)}
              />
              {/* "700 g" nunca quebra entre o número e a unidade */}
              {data.weightGrams !== null ? (
                <span className="text-sm text-texto-secundario">
                  unidade · {formatMeasure(data.weightGrams)}&nbsp;g
                </span>
              ) : null}
            </p>
            <Price
              as="p"
              variant="pix"
              cents={priceCents}
              className="text-sm text-texto-secundario"
            />
            <Price
              as="p"
              variant="installments"
              cents={priceCents}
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

        <div className="flex flex-col gap-2.5">
          <AddToCart
            productId={data.id}
            variantId={variant?.id}
            inventory={data.hasVariants ? (variant?.inventory ?? 0) : data.inventory}
            soldOut={!available}
          />
          <p className="text-center text-xs text-texto-secundario">Compra segura · Mercado Pago</p>
        </div>

        <ProductSpecs rows={specRows(data, variant?.sku ?? null)} />
      </section>
    </article>
  )
}
