'use client'

import { Package } from 'lucide-react'
import Image from 'next/image'
import React, { useState } from 'react'

export type ProductImageData = { src: string; alt: string; width: number; height: number }

type Props = { image?: ProductImageData; name: string; priority?: boolean }

/**
 * Imagem 1:1. Ausente ou com falha: superfície elevada + ícone neutro + nome
 * (nunca ícone quebrado), com o mesmo nome acessível que a foto teria.
 */
export function ProductImage({ image, name, priority = false }: Props) {
  const [failed, setFailed] = useState(false)
  if (!image || failed) {
    return (
      <div
        role="img"
        aria-label={image?.alt || name}
        className="flex aspect-square w-full flex-col items-center justify-center gap-2 bg-superficie-elevada p-4 text-center text-texto-secundario"
      >
        <Package aria-hidden className="size-8" />
        <span aria-hidden className="text-sm">
          {name}
        </span>
      </div>
    )
  }
  return (
    <Image
      src={image.src}
      alt={image.alt}
      width={image.width}
      height={image.height}
      priority={priority}
      onError={() => setFailed(true)}
      className="aspect-square w-full bg-superficie-cartao object-contain"
      sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
    />
  )
}
