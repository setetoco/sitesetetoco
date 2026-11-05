import type { BannerBlock as BannerBlockProps } from '@/payload-types'
import { cn } from '@/utilities/cn'
import React from 'react'
import { RichText } from '@/components/RichText'

/** Cada estilo é um par de feedback dos tokens (texto sobre fundo, medido pelo `pnpm contrast`). */
const STYLE_CLASSES: Record<BannerBlockProps['style'], string> = {
  info: 'bg-feedback-info-fundo text-feedback-info-texto',
  warning: 'bg-feedback-aviso-fundo text-feedback-aviso-texto',
  error: 'bg-feedback-erro-fundo text-feedback-erro-texto',
  success: 'bg-feedback-sucesso-fundo text-feedback-sucesso-texto',
}

export const BannerBlock: React.FC<
  BannerBlockProps & {
    id?: string | number
    className?: string
  }
> = ({ className, content, style }) => {
  return (
    <div className={cn('mx-auto my-8 w-full', className)}>
      <div
        data-slot="banner"
        className={cn('flex items-center rounded-cartao px-6 py-3', STYLE_CLASSES[style])}
      >
        <RichText data={content} enableGutter={false} enableProse={false} />
      </div>
    </div>
  )
}
