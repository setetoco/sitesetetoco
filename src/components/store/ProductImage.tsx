'use client'

import { Package } from 'lucide-react'
import Image from 'next/image'
import React, { useCallback, useState } from 'react'

export type ProductImageData = { src: string; alt: string; width: number; height: number }

type Props = { image?: ProductImageData; name: string; priority?: boolean }

/**
 * Imagem 1:1. Ausente ou com falha: superfície elevada + ícone neutro + nome
 * (nunca ícone quebrado), com o mesmo nome acessível que a foto teria.
 */
export function ProductImage({ image, name, priority = false }: Props) {
  const [failed, setFailed] = useState(false)
  // A foto pode falhar antes da hidratação (o onError do React ainda não existia):
  // ao montar, pedido já feito (currentSrc), terminado e sem pixels = falha.
  // Foto lazy que ainda não foi pedida não tem currentSrc e fica como está.
  const checkLoaded = useCallback((img: HTMLImageElement | null) => {
    if (img?.currentSrc && img.complete && img.naturalWidth === 0) setFailed(true)
  }, [])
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
      ref={checkLoaded}
      onError={() => setFailed(true)}
      className="aspect-square w-full bg-superficie-cartao object-contain"
      sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
    />
  )
}
