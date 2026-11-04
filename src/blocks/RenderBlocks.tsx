import { ArchiveBlock } from '@/blocks/ArchiveBlock/Component'
import { BannerBlock } from '@/blocks/Banner/Component'
import { BlockBoundary } from '@/blocks/BlockBoundary'
import { CallToActionBlock } from '@/blocks/CallToAction/Component'
import { CarouselBlock } from '@/blocks/Carousel/Component'
import { ContentBlock } from '@/blocks/Content/Component'
import { FormBlock } from '@/blocks/Form/Component'
import { CategoryIconsBlock } from '@/blocks/home/CategoryIcons/Component'
import { FeatureCardsBlock } from '@/blocks/home/FeatureCards/Component'
import { HeroOrixasBlock, type ShowcaseMode } from '@/blocks/home/HeroOrixas/Component'
import { MediaBlock } from '@/blocks/MediaBlock/Component'
import { ThreeItemGridBlock } from '@/blocks/ThreeItemGrid/Component'
import { toKebabCase } from '@/utilities/toKebabCase'
import React, { Fragment, type ReactNode } from 'react'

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

type HomeContext = { isProduction: boolean; hasShowcase: boolean; showcaseMode: ShowcaseMode }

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
    default:
      return undefined
  }
}

export const RenderBlocks: React.FC<{
  blocks: LayoutBlock[] | null | undefined
}> = (props) => {
  const { blocks } = props

  const hasBlocks = blocks && Array.isArray(blocks) && blocks.length > 0

  if (hasBlocks) {
    const ctx: HomeContext = {
      // ambiente decidido no servidor (nenhum bloco lê NODE_ENV sozinho)
      isProduction: process.env.NODE_ENV === 'production',
      // o bloco de produtos chega na tarefa 10 (até lá, o tipo ainda não existe)
      hasShowcase: blocks.some((block) => (block.blockType as string) === 'productShowcase'),
      showcaseMode: 'picked',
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
