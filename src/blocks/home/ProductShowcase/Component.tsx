import { envOf, isVisible } from '@/lib/example'
import { type Showcase, SHOWCASE_ID, type ShowcaseMode } from '@/lib/showcase'
import type { ProductShowcaseBlock as ProductShowcaseData } from '@/payload-types'

import { type ShowcaseCards, ShowcaseGrid } from './Tabs.client'

/** O que a vitrine mostra: decidido uma vez no RenderBlocks (o hero segue o `mode`). */
export type ShowcaseContent = { mode: ShowcaseMode; title: string; cards: ShowcaseCards }

type Props = Omit<ProductShowcaseData, 'id'> & {
  /** `null`: nada a mostrar (sem produto, busca falhou), o bloco some. */
  content: ShowcaseContent | null
  /** Âncora da seção: `#mais-vendidos` na 1ª vitrine (o hero aponta para ela), depois `-2`, `-3`… */
  anchorId?: string
}

/**
 * O que a vitrine mostra, ou `null` (nada a mostrar). Exemplo marcado, no
 * desenvolvimento: os cartões do protótipo com o título do painel. Senão, os
 * produtos reais: título do painel com vendas de verdade, "Destaques" no
 * sorteio (chamar sorteio de "mais vendidos" seria número inventado).
 */
export function showcaseContent(
  block: Pick<ProductShowcaseData, 'title' | 'exampleCards' | 'isExample'>,
  showcase: Showcase | null,
  isProduction: boolean,
): ShowcaseContent | null {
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
 * `#mais-vendidos` na primeira (o botão do hero aponta para ela); outra vitrine na
 * mesma página ganha `-2`, `-3`…, sem id repetido. Sem nada a mostrar, não aparece.
 */
export function ProductShowcaseBlock({ content, anchorId = SHOWCASE_ID, ...block }: Props) {
  if (!content) return null
  const headingId = `${anchorId}-titulo`

  return (
    // mt-2 e mb-12: o `.bs { margin: 8px 0 48px }` do protótipo
    <section
      id={anchorId}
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
