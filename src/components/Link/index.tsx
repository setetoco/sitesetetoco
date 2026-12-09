import type { Page } from '@/payload-types'

import { Button, type ButtonProps } from '@/components/ui/button'
import Link from 'next/link'
import React from 'react'

import { NEW_TAB_NOTICE } from '@/lib/newTab'

type CMSLinkType = {
  appearance?: 'inline' | ButtonProps['variant']
  children?: React.ReactNode
  className?: string
  label?: string | null
  newTab?: boolean | null
  reference?: {
    relationTo: 'pages'
    value: Page | number
  } | null
  size?: ButtonProps['size'] | null
  type?: 'custom' | 'reference' | null
  url?: string | null
}

/**
 * Destino de um `link()` do painel, ou `null` quando não há para onde ir
 * (página de referência sem slug: despublicada ou apagada; URL vazia). Link de página nunca cai
 * no `url` guardado: escondido pela condição do painel, ele não passa pela validação.
 */
export function linkHref({
  type,
  reference,
  url,
}: Pick<CMSLinkType, 'type' | 'reference' | 'url'>): string | null {
  if (type !== 'reference') return url || null
  const slug = typeof reference?.value === 'object' ? reference.value.slug : null
  if (!slug) return null
  // A home mora na raiz; `/home` também abre, mas é cópia (308 em redirects.ts).
  return slug === 'home' ? '/' : `/${slug}`
}

export const CMSLink: React.FC<CMSLinkType> = (props) => {
  const {
    type,
    appearance = 'inline',
    children,
    className,
    label,
    newTab,
    reference,
    size: sizeFromProps,
    url,
  } = props

  const href = linkHref({ type, reference, url })

  if (!href) return null

  const size = appearance === 'link' ? 'clear' : sizeFromProps
  const newTabProps = newTab ? { rel: 'noopener noreferrer', target: '_blank' } : {}
  // O espaço fica fora do `sr-only`: dentro dele o nome acessível cola no rótulo.
  const newTabNotice = newTab ? (
    <>
      {' '}
      <span className="sr-only">{NEW_TAB_NOTICE}</span>
    </>
  ) : null

  // Link solto (no texto rico): sem o visual do botão.
  if (appearance === 'inline') {
    return (
      <Link className={className} href={href} {...newTabProps}>
        {label}
        {children}
        {newTabNotice}
      </Link>
    )
  }

  return (
    <Button asChild className={className} size={size} variant={appearance}>
      <Link href={href} {...newTabProps}>
        {label}
        {children}
        {newTabNotice}
      </Link>
    </Button>
  )
}
