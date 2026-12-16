'use client'

import type { StaticImageData } from 'next/image'

import { cn } from '@/utilities/cn'
import NextImage from 'next/image'
import { CldImage } from 'next-cloudinary'
import React from 'react'

import type { Props as MediaProps } from '../types'

// Sem o parâmetro de estatística de uso nas URLs das fotos.
const cloudinaryConfig = {
  cloud: { cloudName: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME },
  url: { analytics: false },
}

export const MediaImage: React.FC<MediaProps> = (props) => {
  const {
    alt: altFromProps,
    fill,
    height: heightFromProps,
    imgClassName,
    onClick,
    onLoad: onLoadFromProps,
    preload,
    resource,
    size: sizeFromProps,
    src: srcFromProps,
    width: widthFromProps,
  } = props

  let width: number | undefined | null
  let height: number | undefined | null
  let alt = altFromProps
  let src: StaticImageData | string = srcFromProps || ''
  let cloudinaryPublicId: string | null | undefined

  if (!src && resource && typeof resource === 'object') {
    cloudinaryPublicId = resource.cloudinaryPublicId
    const { alt: altFromResource, height: fullHeight, url, width: fullWidth } = resource

    width = widthFromProps ?? fullWidth
    height = heightFromProps ?? fullHeight
    alt = altFromProps ?? altFromResource

    // O Payload devolve um caminho relativo (/api/media/file/...), liberado em `images.localPatterns`
    // só fora de produção (imagesConfig.ts, P-1724).
    // Com o endereço do servidor na frente, o Next 16 o barra como IP local (proteção SSRF) no dev.
    src = url ?? ''
  }

  // Largura que a foto ocupa, para o navegador escolher o arquivo; sem ela, a tela inteira
  // (nunca baixa uma foto menor que a caixa).
  const sizes = sizeFromProps ?? '100vw'

  if (cloudinaryPublicId) {
    // Pelo CDN do Cloudinary, com formato e qualidade automáticos (padrão do CldImage).
    return (
      <CldImage
        alt={alt || ''}
        className={cn(imgClassName)}
        config={cloudinaryConfig}
        fill={fill}
        height={!fill ? height || heightFromProps || undefined : undefined}
        onClick={onClick}
        onLoad={onLoadFromProps}
        preload={preload}
        sizes={sizes}
        src={cloudinaryPublicId}
        width={!fill ? width || widthFromProps || undefined : undefined}
      />
    )
  }

  return (
    <NextImage
      alt={alt || ''}
      className={cn(imgClassName)}
      fill={fill}
      height={!fill ? height || heightFromProps : undefined}
      onClick={onClick}
      onLoad={onLoadFromProps}
      preload={preload}
      quality={90}
      sizes={sizes}
      src={src}
      width={!fill ? width || widthFromProps : undefined}
    />
  )
}
