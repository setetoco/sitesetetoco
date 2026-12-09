'use client'

import { Badge } from '@/components/store/Badge'
import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Price } from '@/components/store/Price'
import {
  CARD_ACTION_CLASS,
  CARD_GRID_CLASS,
  CARD_MEDIA_CLASS,
} from '@/components/store/ProductCard'
import { Button } from '@/components/ui/button'
import { Icon, type IconName } from '@/components/ui/icon'
import { Illustration } from '@/components/ui/illustration'
import { toast } from '@/components/ui/sonner'
import { CATEGORY_ICONS, DEFAULT_CATEGORY_ICON } from '@/lib/categoryIcons'
import { LOCALE } from '@/lib/locale'
import type { ProductShowcaseBlock } from '@/payload-types'
import { cn } from '@/utilities/cn'

export type ExampleCard = NonNullable<ProductShowcaseBlock['exampleCards']>[number]

/** O desenho da categoria do cartão (texto livre no painel); fora da lista, o heptagrama da marca. */
function categoryGlyph(category: string | null | undefined): IconName {
  // `Object.hasOwn`, não `in`: "constructor" ou "toString" não são categorias
  return category && Object.hasOwn(CATEGORY_ICONS, category)
    ? CATEGORY_ICONS[category as keyof typeof CATEGORY_ICONS]
    : DEFAULT_CATEGORY_ICON
}

const ratingFormat = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

/** "-23%": quanto o preço caiu em relação ao antigo (arredondado). */
function discountLabel(cents: number, oldCents: number | null | undefined): string | null {
  if (!oldCents || oldCents <= cents) return null
  return `-${Math.round((1 - cents / oldCents) * 100)}%`
}

/** Vendidos de um lote (`.sold` das ofertas de home.html): barra + "32 de 40 vendidos". */
type SoldCount = { sold: number; total: number }

/**
 * Barra de vendidos: desenho (fora do leitor de tela); o número vai no texto.
 * Vendidos nunca passam do total, na barra nem no texto ("30 de 30", nunca
 * "35 de 30"). Medidas do protótipo: bloco a 7 px, trilho de 5 px, texto a 5 px;
 * preenchimento no gradiente dourado dele (gold-500 → gold-300, pelos tokens).
 */
function SoldBar({ sold, total }: SoldCount) {
  const shown = Math.min(Math.max(0, sold), total)
  const percent = Math.round((shown / total) * 100)
  return (
    <div className="mt-1.75">
      <span aria-hidden className="block h-1.25 overflow-hidden rounded-pill bg-superficie-elevada">
        <span
          data-slot="sold-fill"
          className="block h-full rounded-pill bg-linear-to-r from-acao-destaque-forte to-borda-destaque"
          style={{ width: `${percent}%` }}
        />
      </span>
      <span className="mt-1.25 block text-xs text-texto-secundario">
        {shown} de {total} vendidos
      </span>
    </div>
  )
}

/**
 * Cartão do exemplo do protótipo (`.p-card` de home.html): nota, preço antigo,
 * desconto e aviso de estoque, que um produto real só terá com dados reais.
 * Nas ofertas da semana, também a barra de vendidos do lote.
 * Só aparece no desenvolvimento, sempre com o selo EXEMPLO. O botão do protótipo
 * está lá, mas não vende: só avisa que é exemplo. Não leva a lugar nenhum (sem link).
 */
export function ExampleProductCard({
  card,
  soldCount,
}: {
  card: ExampleCard
  /** Só nas ofertas da semana. */
  soldCount?: SoldCount | null
}) {
  const badge = card.badge || discountLabel(card.cents, card.oldCents)

  return (
    <article
      className={cn(
        'group relative h-full overflow-hidden rounded-cartao border border-borda-padrao bg-superficie-cartao',
        CARD_GRID_CLASS,
      )}
    >
      <div className={CARD_MEDIA_CLASS}>
        {/* `.p-media` do protótipo: o desenho da categoria no lugar da foto (que o exemplo nunca
            tem): gradiente creme-50 → creme-100 e traço marrom 700 (o mesmo da fileira de categorias) */}
        <div
          data-slot="example-art"
          className="grid aspect-produto w-full place-items-center bg-radial-[75%_75%_at_50%_38%] from-superficie-base to-superficie-elevada text-acao-primaria"
        >
          <Illustration name={categoryGlyph(card.category)} size="card" />
        </div>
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
      </div>
      <div className="row-start-2 flex flex-col gap-1 p-3 md:p-4">
        {card.category ? (
          <span className="text-xs font-semiforte tracking-marcador text-texto-secundario uppercase">
            {card.category}
          </span>
        ) : null}
        {/* Nome inteiro, como no ProductCard (WCAG 1.4.12): sem corte, quebra e reserva 2 linhas. */}
        <h3 className="min-h-[2lh] text-sm font-medio leading-compacta text-balance break-words text-texto-primario md:text-base">
          {card.name}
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
        {soldCount ? <SoldBar {...soldCount} /> : null}
      </div>
      <Button
        variant="primary"
        size="md"
        onClick={() => toast.success('Este é um cartão de exemplo.')}
        // Celular estreito: só "Adicionar" visível; o nome segue completo (como o ProductCard).
        aria-label="Adicionar ao carrinho"
        className={CARD_ACTION_CLASS}
      >
        <span className="sm:hidden">Adicionar</span>
        <span className="hidden sm:inline">Adicionar ao carrinho</span>
      </Button>
    </article>
  )
}
