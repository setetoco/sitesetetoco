import Link from 'next/link'
import React from 'react'

import { cn } from '@/utilities/cn'

import { Badge, type BadgeProps } from './Badge'
import { Price } from './Price'
import { ProductImage, type ProductImageData } from './ProductImage'

type Props = {
  name: string
  href: string
  cents: number
  image?: ProductImageData
  badge?: { label: string; tone?: BadgeProps['tone'] }
  className?: string
}

/** Cartão da vitrine. Sem avaliação nem número inventado (docs/design.md, Identidade 8). */
export function ProductCard({ name, href, cents, image, badge, className }: Props) {
  return (
    <article
      className={cn(
        'group relative flex h-full flex-col overflow-hidden rounded-cartao bg-superficie-cartao shadow-elevado',
        className,
      )}
    >
      <ProductImage image={image} name={name} />
      <div className="flex flex-1 flex-col gap-2 p-3">
        {badge ? (
          <Badge tone={badge.tone} className="self-start">
            {badge.label}
          </Badge>
        ) : null}
        <h3 className="text-sm font-medio leading-compacta text-texto-primario md:text-base">
          <Link
            href={href}
            className="after:absolute after:inset-0 after:content-[''] hover:underline hover:underline-offset-4"
          >
            {name}
          </Link>
        </h3>
        <Price cents={cents} className="mt-auto text-base font-semiforte text-texto-primario" />
      </div>
    </article>
  )
}
