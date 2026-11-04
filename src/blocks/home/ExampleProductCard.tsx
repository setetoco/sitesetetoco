'use client'

import { Badge } from '@/components/store/Badge'
import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Price } from '@/components/store/Price'
import { CARD_ACTION_CLASS } from '@/components/store/ProductCard'
import { StoreImage } from '@/components/store/StoreImage'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { toast } from '@/components/ui/sonner'
import { LOCALE } from '@/lib/locale'
import type { ProductShowcaseBlock } from '@/payload-types'

export type ExampleCard = NonNullable<ProductShowcaseBlock['exampleCards']>[number]

const ratingFormat = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

/** "-23%": quanto o preço caiu em relação ao antigo (arredondado). */
function discountLabel(cents: number, oldCents: number | null | undefined): string | null {
  if (!oldCents || oldCents <= cents) return null
  return `-${Math.round((1 - cents / oldCents) * 100)}%`
}

/**
 * Cartão do exemplo do protótipo (`.p-card` de home.html): nota, preço antigo,
 * desconto e aviso de estoque, que um produto real só terá com dados reais.
 * Só aparece no desenvolvimento, sempre com o selo EXEMPLO. O botão do protótipo
 * está lá, mas não vende: só avisa que é exemplo. Não leva a lugar nenhum (sem link).
 */
export function ExampleProductCard({ card }: { card: ExampleCard }) {
  const badge = card.badge || discountLabel(card.cents, card.oldCents)

  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-cartao border border-borda-padrao bg-superficie-cartao">
      <div className="relative">
        <StoreImage usage="productCard" fallbackLabel={card.name} />
        {badge || card.stockNote ? (
          <div className="absolute top-2.5 left-2.5 flex flex-col items-start gap-1">
            {badge ? (
              <Badge className="bg-superficie-inversa text-texto-inverso">{badge}</Badge>
            ) : null}
            {card.stockNote ? (
              <Badge className="border border-borda-padrao bg-superficie-base">
                {card.stockNote}
              </Badge>
            ) : null}
          </div>
        ) : null}
        <ExampleSeal show />
        <Button
          variant="primary"
          size="md"
          onClick={() => toast.success('Este é um cartão de exemplo.')}
          className={CARD_ACTION_CLASS}
        >
          Adicionar ao carrinho
        </Button>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3 md:p-4">
        {card.category ? (
          <span className="text-xs font-semiforte tracking-marcador text-texto-secundario uppercase">
            {card.category}
          </span>
        ) : null}
        <h3 className="min-h-[2lh] text-sm font-medio leading-compacta text-texto-primario md:text-base">
          <span className="line-clamp-2">{card.name}</span>
        </h3>
        {typeof card.rating === 'number' ? (
          <span className="flex items-center gap-1 text-xs text-texto-secundario">
            <Icon name="star" className="text-destaque-texto" />
            <span>{ratingFormat.format(card.rating)}</span>
            {typeof card.reviews === 'number' ? <span>({card.reviews})</span> : null}
          </span>
        ) : null}
        <div className="mt-auto flex items-baseline gap-2 pt-1">
          <Price cents={card.cents} className="text-base font-semiforte text-texto-primario" />
          {card.oldCents ? (
            <Price cents={card.oldCents} className="text-xs text-texto-secundario line-through" />
          ) : null}
        </div>
      </div>
    </article>
  )
}
