import { BlockBoundary } from '@/blocks/BlockBoundary'
import { ContentBlock } from '@/blocks/Content/Component'
import { FormBlockServer } from '@/blocks/Form/Server'
import { BlogTeaserBlock } from '@/blocks/home/BlogTeaser/Component'
import { CategoryIconsBlock } from '@/blocks/home/CategoryIcons/Component'
import { EditorialStoryBlock } from '@/blocks/home/EditorialStory/Component'
import { FeatureCardsBlock } from '@/blocks/home/FeatureCards/Component'
import { HeroOrixasBlock } from '@/blocks/home/HeroOrixas/Component'
import { NewsletterBlock } from '@/blocks/home/Newsletter/Component'
import {
  ProductShowcaseBlock,
  type ShowcaseContent,
  showcaseContent,
} from '@/blocks/home/ProductShowcase/Component'
import { PurposeCardsBlock } from '@/blocks/home/PurposeCards/Component'
import { SocialProofBlock } from '@/blocks/home/SocialProof/Component'
import { WeeklyOffersBlock } from '@/blocks/home/WeeklyOffers/Component'
import { safely } from '@/lib/safely'
import { getShowcase, SHOWCASE_ID, type ShowcaseMode } from '@/lib/showcase'
import { toKebabCase } from '@/utilities/toKebabCase'
import { Fragment, type ReactNode } from 'react'

import type { Page } from '../payload-types'

type LayoutBlock = NonNullable<Page['layout']>[number]

type HomeContext = {
  isProduction: boolean
  /** Conteúdo de cada bloco `productShowcase`, na posição dele em `blocks` (os outros: `null`). */
  showcases: (ShowcaseContent | null)[]
  /** Ordem de cada vitrine entre as vitrines da página (1, 2…), na posição dela em `blocks`. */
  showcaseOrder: (number | null)[]
  hasShowcase: boolean
  showcaseMode: ShowcaseMode
}

const isShowcase = (
  block: LayoutBlock,
): block is Extract<LayoutBlock, { blockType: 'productShowcase' }> =>
  block.blockType === 'productShowcase'

/**
 * Blocos da home (src/blocks/home): cada um cuida do próprio container, carrega
 * o espaço do protótipo até o bloco seguinte (margem própria, sem vão uniforme
 * aqui) e some sem dados.
 */
function homeBlock(
  block: LayoutBlock,
  index: number,
  id: string | undefined,
  ctx: HomeContext,
): ReactNode {
  switch (block.blockType) {
    case 'categoryIcons':
      return <CategoryIconsBlock {...block} id={id} />
    case 'heroOrixas':
      return (
        <HeroOrixasBlock
          {...block}
          id={id}
          hasShowcase={ctx.hasShowcase}
          showcaseMode={ctx.showcaseMode}
        />
      )
    case 'featureCards':
      return <FeatureCardsBlock {...block} id={id} isProduction={ctx.isProduction} />
    case 'productShowcase': {
      // âncora fixa (#mais-vendidos) na 1ª vitrine, não o nome do bloco: o botão do hero
      // aponta para ela; as seguintes, -2, -3… (id único na página)
      const order = ctx.showcaseOrder[index] ?? 1
      return (
        <ProductShowcaseBlock
          {...block}
          content={ctx.showcases[index] ?? null}
          anchorId={order === 1 ? SHOWCASE_ID : `${SHOWCASE_ID}-${order}`}
        />
      )
    }
    case 'purposeCards':
      return <PurposeCardsBlock {...block} id={id} />
    case 'editorialStory':
      return <EditorialStoryBlock {...block} id={id} isProduction={ctx.isProduction} />
    // só de exemplo: âncoras fixas (#ofertas, #prova-social, #blog, #newsletter), não o
    // nome do bloco, para o teste de produção conferir que somem
    case 'weeklyOffers':
      return <WeeklyOffersBlock {...block} isProduction={ctx.isProduction} />
    case 'socialProof':
      return <SocialProofBlock {...block} isProduction={ctx.isProduction} />
    case 'blogTeaser':
      return <BlogTeaserBlock {...block} isProduction={ctx.isProduction} />
    case 'newsletter':
      return <NewsletterBlock {...block} isProduction={ctx.isProduction} />
    default:
      return undefined
  }
}

export async function RenderBlocks(props: { blocks: LayoutBlock[] | null | undefined }) {
  const { blocks } = props

  const hasBlocks = blocks && Array.isArray(blocks) && blocks.length > 0

  if (hasBlocks) {
    // ambiente decidido no servidor (nenhum bloco lê NODE_ENV sozinho)
    const isProduction = process.env.NODE_ENV === 'production'
    // vendas e produtos uma vez só, e só quando a página tem a vitrine; se a busca
    // falhar, a página segue sem ela. O conteúdo de cada vitrine é decidido aqui.
    const showcase = blocks.some(isShowcase) ? await safely('vitrine da home', getShowcase) : null
    const showcases = blocks.map((block) =>
      isShowcase(block) ? showcaseContent(block, showcase, isProduction) : null,
    )
    // o botão do hero só existe se a vitrine aparece, e acompanha o modo dela;
    // com mais de uma vitrine na página, ele segue a primeira
    const first = showcases[blocks.findIndex(isShowcase)] ?? null
    let seen = 0
    const showcaseOrder = blocks.map((block) => (isShowcase(block) ? ++seen : null))
    const ctx: HomeContext = {
      isProduction,
      showcases,
      showcaseOrder,
      hasShowcase: first !== null,
      showcaseMode: first?.mode ?? 'picked',
    }

    return (
      // sem wrapper: os blocos de conteúdo seguem com `my-16` (margens colapsam no fluxo)
      <Fragment>
        {blocks.map((block, index) => {
          const { blockName, blockType } = block

          const home = homeBlock(block, index, blockName ? toKebabCase(blockName) : undefined, ctx)
          if (home !== undefined) {
            return (
              <BlockBoundary key={block.id ?? index} name={blockType}>
                {home}
              </BlockBoundary>
            )
          }

          // Blocos de conteúdo (texto e formulário): cuidam do próprio container, com a margem
          // de seção e a âncora (o nome do bloco no painel) em volta.
          const content =
            block.blockType === 'content' ? (
              <ContentBlock {...block} />
            ) : block.blockType === 'formBlock' ? (
              <FormBlockServer {...block} />
            ) : null
          if (content) {
            return (
              <BlockBoundary key={block.id ?? index} name={blockType}>
                <div id={blockName ? toKebabCase(blockName) : undefined} className="my-16">
                  {content}
                </div>
              </BlockBoundary>
            )
          }
          return null
        })}
      </Fragment>
    )
  }

  return null
}
