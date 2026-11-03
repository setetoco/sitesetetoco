'use client'

import type { StaticImageData } from 'next/image'

import { cn } from '@/utilities/cn'
import NextImage from 'next/image'
import { CldImage } from 'next-cloudinary'
import React from 'react'

import type { Props as MediaProps } from '../types'

import { cssVariables } from '@/cssVariables'

const { breakpoints } = cssVariables

// No usage-analytics parameter in image URLs.
const cloudinaryConfig = {
  cloud: { cloudName: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME },
  url: { analytics: false },
}

export const Image: React.FC<MediaProps> = (props) => {
  const {
    alt: altFromProps,
    fill,
    height: heightFromProps,
    imgClassName,
    onClick,
    onLoad: onLoadFromProps,
    priority,
    resource,
    size: sizeFromProps,
    src: srcFromProps,
    width: widthFromProps,
  } = props

  const [isLoading, setIsLoading] = React.useState(true)

  let width: number | undefined | null
  let height: number | undefined | null
  let alt = altFromProps
  let src: StaticImageData | string = srcFromProps || ''
  let cloudinaryPublicId: string | null | undefined

  if (!src && resource && typeof resource === 'object') {
    cloudinaryPublicId = resource.cloudinaryPublicId
    const {
      alt: altFromResource,
      filename: fullFilename,
      height: fullHeight,
      url,
      width: fullWidth,
    } = resource

    width = widthFromProps ?? fullWidth
    height = heightFromProps ?? fullHeight
    alt = altFromResource

    const filename = fullFilename

    // Payload returns a relative URL (/api/media/file/...), allowed by `images.localPatterns`.
    // Prefixing the server URL makes Next 16 block it as a local IP (SSRF protection) in dev.
    src = url ?? ''
  }

  // NOTE: this is used by the browser to determine which image to download at different screen sizes
  const sizes = sizeFromProps
    ? sizeFromProps
    : Object.entries(breakpoints)
        .map(([, value]) => `(max-width: ${value}px) ${value}px`)
        .join(', ')

  const handleLoad = () => {
    setIsLoading(false)
    if (typeof onLoadFromProps === 'function') {
      onLoadFromProps()
    }
  }

  if (cloudinaryPublicId) {
    // Served by Cloudinary's CDN with automatic format and quality (CldImage defaults).
    return (
      <CldImage
        alt={alt || ''}
        className={cn(imgClassName)}
        config={cloudinaryConfig}
        fill={fill}
        height={!fill ? height || heightFromProps || undefined : undefined}
        onClick={onClick}
        onLoad={handleLoad}
        priority={priority}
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
      onLoad={handleLoad}
      priority={priority}
      quality={90}
      sizes={sizes}
      src={src}
      width={!fill ? width || widthFromProps : undefined}
    />
  )
}
