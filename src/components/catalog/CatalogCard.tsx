'use client'

import { useCartAdd } from '@/components/Cart/CartAddProvider'
import { ExampleSeal } from '@/components/store/ExampleSeal'
import { ProductCard } from '@/components/store/ProductCard'
import type { StoreImageData } from '@/lib/imageUsages'
import { Button } from '@/components/ui/button'
import { Icon, type IconName } from '@/components/ui/icon'
import { toast } from '@/components/ui/sonner'
import { EXAMPLE_ITEM_TOAST } from '@/lib/example'
import type { ImageUsage } from '@/lib/imageUsages'
import { productHref } from '@/lib/product/href'

/** O que o card de um produto real precisa (vitrine da home e catálogo). */
export type CardProduct = {
  id: number
  slug: string
  title: string
  /** "A partir de" em centavos (`lowestPriceCents`). */
  cents: number
  /** 1ª categoria do produto. */
  category?: string
  /** Desenho da 1ª categoria (o substituto quando falta foto). */
  categoryIcon?: IconName
  /** 1ª linha (Orixá) do produto. */
  line?: string
  image?: StoreImageData
  hasVariants: boolean
  inStock: boolean
}

/**
 * Coração do favorito (`.p-fav` de categoria.html), só exemplo: os favoritos
 * ainda não existem, então o botão só avisa (sem `aria-pressed`: não liga
 * nada). Alvo de 44 px com o círculo de 34 px do protótipo dentro; o selo vem
 * logo abaixo. A coluna não pega clique (passa ao link do card), só o botão.
 * Com mouse, a coluna inteira (botão e selo juntos, nunca um selo solto)
 * aparece no hover ou no foco (como a ação do card); no toque, sempre.
 */
function ExampleFavorite({ name }: { name: string }) {
  return (
    <div className="pointer-events-none absolute top-0 right-0 z-sobre-link flex flex-col items-end [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100">
      <Button
        variant="link"
        size="clear"
        aria-label={`Adicionar ${name} aos favoritos`}
        onClick={() => toast.success(EXAMPLE_ITEM_TOAST)}
        className="pointer-events-auto size-11 no-underline"
      >
        <span className="grid size-8.5 place-items-center rounded-pill border border-borda-padrao bg-superficie-cartao text-texto-secundario transicao-suave hover:text-texto-primario">
          <Icon name="heart" />
        </span>
      </Button>
      <ExampleSeal show className="static mr-1 px-1.5 py-0 leading-compacta" />
    </div>
  )
}

/**
 * Card de produto real: `ProductCard` com o carrinho. Esgotado bloqueia; com
 * variação, a ação é "Ver opções" (a variação se escolhe na página do produto);
 * senão, adiciona direto pelas ações da lista (`CartAddProvider` em volta da
 * grade), que conferem se o item entrou e dão o aviso de sucesso ou de erro.
 */
export function CatalogCard({
  product,
  preload,
  imageUsage,
  showExamples = false,
}: {
  product: CardProduct
  preload?: boolean
  /** Grade do catálogo passa `catalogCard`; a vitrine da home fica no padrão. */
  imageUsage?: Extract<ImageUsage, 'productCard' | 'catalogCard'>
  /** Coração de exemplo (só no desenvolvimento); em produção nem é renderizado. */
  showExamples?: boolean
}) {
  const add = useCartAdd()
  const availability = !product.inStock
    ? 'soldOut'
    : product.hasVariants
      ? 'hasOptions'
      : 'available'
  return (
    <ProductCard
      name={product.title}
      href={productHref(product.slug)}
      cents={product.cents}
      priceFrom={product.hasVariants}
      category={product.category}
      line={product.line}
      categoryIcon={product.categoryIcon}
      image={product.image}
      preload={preload}
      imageUsage={imageUsage}
      availability={availability}
      corner={showExamples ? <ExampleFavorite name={product.title} /> : undefined}
      onAddToCart={async () => {
        await add({ product: product.id })
      }}
    />
  )
}
