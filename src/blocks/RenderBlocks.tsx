import { ArchiveBlock } from '@/blocks/ArchiveBlock/Component'
import { BannerBlock } from '@/blocks/Banner/Component'
import { BlockBoundary } from '@/blocks/BlockBoundary'
import { CallToActionBlock } from '@/blocks/CallToAction/Component'
import { CarouselBlock } from '@/blocks/Carousel/Component'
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
import { MediaBlock } from '@/blocks/MediaBlock/Component'
import { ThreeItemGridBlock } from '@/blocks/ThreeItemGrid/Component'
import { safely } from '@/lib/safely'
import { getShowcase, type ShowcaseMode } from '@/lib/showcase'
import { toKebabCase } from '@/utilities/toKebabCase'
import { Fragment, type ReactNode } from 'react'

import type { Page } from '../payload-types'

type LayoutBlock = NonNullable<Page['layout']>[number]

const blockComponents = {
  archive: ArchiveBlock,
  banner: BannerBlock,
  carousel: CarouselBlock,
  content: ContentBlock,
  cta: CallToActionBlock,
  formBlock: FormBlockServer,
  mediaBlock: MediaBlock,
  threeItemGrid: ThreeItemGridBlock,
}

type HomeContext = {
  isProduction: boolean
  /** Conteúdo de cada bloco `productShowcase`, na posição dele em `blocks` (os outros: `null`). */
  showcases: (ShowcaseContent | null)[]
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
    case 'productShowcase':
      // âncora fixa (#mais-vendidos), não o nome do bloco: o botão do hero aponta para ela
      return <ProductShowcaseBlock {...block} content={ctx.showcases[index] ?? null} />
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
    const ctx: HomeContext = {
      isProduction,
      showcases,
      hasShowcase: first !== null,
      showcaseMode: first?.mode ?? 'picked',
    }

    return (
      // sem wrapper: os blocos do template seguem com `my-16` (margens colapsam no fluxo)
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

          if (blockType && blockType in blockComponents) {
            const Block = blockComponents[blockType as keyof typeof blockComponents]

            if (Block) {
              return (
                <div className="my-16" key={index}>
                  {/* eslint-disable-next-line @typescript-eslint/ban-ts-comment */}
                  {/* @ts-ignore - weird type mismatch here */}
                  <Block id={toKebabCase(blockName!)} {...block} />
                </div>
              )
            }
          }
          return null
        })}
      </Fragment>
    )
  }

  return null
}
