import type { BannerBlock as BannerBlockProps } from '@/payload-types'
import { cn } from '@/utilities/cn'
import React from 'react'
import { RichText } from '@/components/RichText'
import { Icon, type IconName } from '@/components/ui/icon'

/**
 * Cada estilo é um par de feedback dos tokens (texto sobre fundo, medido pelo
 * `pnpm contrast`), um ícone decorativo e um rótulo visível antes do texto:
 * o estado nunca é só pela cor, sempre com texto (docs/04-frontend/acessibilidade.md, Acessibilidade 7).
 */
const STYLES: Record<
  BannerBlockProps['style'],
  { classes: string; icon: IconName; label: string }
> = {
  info: {
    classes: 'bg-feedback-info-fundo text-feedback-info-texto',
    icon: 'info',
    label: 'Informação:',
  },
  warning: {
    classes: 'bg-feedback-aviso-fundo text-feedback-aviso-texto',
    icon: 'warning',
    label: 'Aviso:',
  },
  error: {
    classes: 'bg-feedback-erro-fundo text-feedback-erro-texto',
    icon: 'alert',
    label: 'Erro:',
  },
  success: {
    classes: 'bg-feedback-sucesso-fundo text-feedback-sucesso-texto',
    icon: 'check',
    label: 'Sucesso:',
  },
}

export const BannerBlock: React.FC<
  BannerBlockProps & {
    id?: string | number
    className?: string
  }
> = ({ className, content, style }) => {
  const { classes, icon, label } = STYLES[style]
  return (
    <div className={cn('mx-auto my-8 w-full', className)}>
      <div
        data-slot="banner"
        className={cn('flex items-center gap-3 rounded-cartao px-6 py-3', classes)}
      >
        <Icon name={icon} size="md" />
        <span className="shrink-0 font-semiforte">{label}</span>
        <RichText data={content} enableGutter={false} enableProse={false} />
      </div>
    </div>
  )
}
