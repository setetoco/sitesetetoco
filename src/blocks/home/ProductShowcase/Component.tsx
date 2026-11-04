import { envOf, isVisible } from '@/lib/example'
import { type Showcase, SHOWCASE_ID, type ShowcaseMode } from '@/lib/showcase'
import type { ProductShowcaseBlock as ProductShowcaseData } from '@/payload-types'

import { type ShowcaseCards, ShowcaseGrid } from './Tabs.client'

type Props = Omit<ProductShowcaseData, 'id'> & {
  /** O que `getShowcase` devolveu; `null` se a busca falhou. */
  showcase: Showcase | null
  isProduction: boolean
}

type Content = { mode: ShowcaseMode; title: string; cards: ShowcaseCards }

/**
 * O que a vitrine mostra, ou `null` (nada a mostrar). Exemplo marcado, no
 * desenvolvimento: os cartões do protótipo com o título do painel. Senão, os
 * produtos reais: título do painel com vendas de verdade, "Destaques" no
 * sorteio (chamar sorteio de "mais vendidos" seria número inventado).
 * O `mode` vale também para o botão do hero.
 */
export function showcaseContent(
  block: Pick<ProductShowcaseData, 'title' | 'exampleCards' | 'isExample'>,
  showcase: Showcase | null,
  isProduction: boolean,
): Content | null {
  const title = block.title || 'Mais vendidos'
  const examples = block.exampleCards ?? []
  if (block.isExample && isVisible(block.isExample, envOf(isProduction)) && examples.length) {
    return { mode: 'bestSellers', title, cards: { kind: 'example', cards: examples } }
  }
  if (!showcase?.products.length) return null
  return {
    mode: showcase.mode,
    title: showcase.mode === 'bestSellers' ? title : 'Destaques',
    cards: { kind: 'real', products: showcase.products },
  }
}

/**
 * Vitrine "Mais vendidos" da home (`.bs` de home.html, L2068–2232). Âncora fixa
 * `#mais-vendidos` (o botão do hero aponta para ela). Sem nada a mostrar, não aparece.
 */
export function ProductShowcaseBlock({ showcase, isProduction, ...block }: Props) {
  const content = showcaseContent(block, showcase, isProduction)
  if (!content) return null
  const headingId = `${SHOWCASE_ID}-titulo`

  return (
    // mt-2 e mb-12: o `.bs { margin: 8px 0 48px }` do protótipo
    <section
      id={SHOWCASE_ID}
      aria-labelledby={headingId}
      className="mx-auto mt-2 mb-12 w-full max-w-loja px-5"
    >
      <ShowcaseGrid
        title={content.title}
        headingId={headingId}
        tabs={block.tabs === true}
        viewAllLabel={block.viewAllLabel}
        cards={content.cards}
      />
    </section>
  )
}
