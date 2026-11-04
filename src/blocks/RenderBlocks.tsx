import { ArchiveBlock } from '@/blocks/ArchiveBlock/Component'
import { BannerBlock } from '@/blocks/Banner/Component'
import { BlockBoundary } from '@/blocks/BlockBoundary'
import { CallToActionBlock } from '@/blocks/CallToAction/Component'
import { CarouselBlock } from '@/blocks/Carousel/Component'
import { ContentBlock } from '@/blocks/Content/Component'
import { FormBlock } from '@/blocks/Form/Component'
import { CategoryIconsBlock } from '@/blocks/home/CategoryIcons/Component'
import { FeatureCardsBlock } from '@/blocks/home/FeatureCards/Component'
import { HeroOrixasBlock } from '@/blocks/home/HeroOrixas/Component'
import { ProductShowcaseBlock, showcaseContent } from '@/blocks/home/ProductShowcase/Component'
import { MediaBlock } from '@/blocks/MediaBlock/Component'
import { ThreeItemGridBlock } from '@/blocks/ThreeItemGrid/Component'
import { safely } from '@/lib/safely'
import { getShowcase, type Showcase, type ShowcaseMode } from '@/lib/showcase'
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
  formBlock: FormBlock,
  mediaBlock: MediaBlock,
  threeItemGrid: ThreeItemGridBlock,
}

type HomeContext = {
  isProduction: boolean
  showcase: Showcase | null
  hasShowcase: boolean
  showcaseMode: ShowcaseMode
}

/**
 * Blocos da home (src/blocks/home): cada um cuida do próprio container, carrega
 * o espaço do protótipo até o bloco seguinte (margem própria, sem vão uniforme
 * aqui) e some sem dados.
 */
function homeBlock(block: LayoutBlock, id: string | undefined, ctx: HomeContext): ReactNode {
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
      return (
        <ProductShowcaseBlock {...block} showcase={ctx.showcase} isProduction={ctx.isProduction} />
      )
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
    const showcaseBlock = blocks.find((block) => block.blockType === 'productShowcase')
    // vendas e produtos só quando a página tem a vitrine; se a busca falhar, a página segue sem ela
    const showcase = showcaseBlock ? await safely('vitrine da home', getShowcase) : null
    const content = showcaseBlock ? showcaseContent(showcaseBlock, showcase, isProduction) : null
    const ctx: HomeContext = {
      isProduction,
      showcase,
      // o botão do hero só existe se a vitrine aparece, e acompanha o modo dela
      hasShowcase: content !== null,
      showcaseMode: content?.mode ?? 'picked',
    }

    return (
      // sem wrapper: os blocos do template seguem com `my-16` (margens colapsam no fluxo)
      <Fragment>
        {blocks.map((block, index) => {
          const { blockName, blockType } = block

          const home = homeBlock(block, blockName ? toKebabCase(blockName) : undefined, ctx)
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
