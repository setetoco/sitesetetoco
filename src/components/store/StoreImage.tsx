'use client'

import Image from 'next/image'
import { CldImage } from 'next-cloudinary'
import { useCallback, useState } from 'react'

import { Icon } from '@/components/ui/icon'
import { IMAGE_USAGES, imageSizes, type ImageUsage } from '@/lib/imageUsages'
import { cn } from '@/utilities/cn'

/**
 * Foto da loja, um componente só (docs/04-frontend/imagens.md, Fotos). Proporção, `sizes`,
 * caber × preencher e ícone do substituto vêm do uso: src/lib/imageUsages.ts.
 */

/** Foto cadastrada: `publicId` do Cloudinary (padrão) ou `src` local. Alt do cadastro; se vier vazio, a foto usa o `fallbackLabel`. */
export type StoreImageData = { alt: string } & (
  { publicId: string; src?: never } | { src: string; publicId?: never }
)

type Props = {
  usage: ImageUsage
  image?: StoreImageData
  /** Texto do substituto (ex.: nome do produto) e nome acessível quando não há foto. */
  fallbackLabel: string
  /** Só a foto principal acima da dobra (LCP): baixa antes do resto. */
  preload?: boolean
  /** Só a foto que é o LCP da página: o navegador a busca antes das fontes e do JS. */
  fetchPriority?: 'high'
  className?: string
}

// Sem o parâmetro de analytics na URL.
const cloudinaryConfig = () => ({
  cloud: { cloudName: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME },
  url: { analytics: false },
})

export function StoreImage({
  usage,
  image,
  fallbackLabel,
  preload = false,
  fetchPriority,
  className,
}: Props) {
  const spec = IMAGE_USAGES[usage]
  // A falha vale só para a foto que falhou: trocar de foto (galeria) tenta de novo.
  const sourceKey = image?.src ?? image?.publicId ?? null
  const [failedKey, setFailedKey] = useState<string | null>(null)
  const failed = sourceKey !== null && failedKey === sourceKey
  // A foto pode falhar antes da hidratação (o onError do React ainda não existia):
  // ao montar, pedido já feito (currentSrc), terminado e sem pixels = falha.
  // Foto lazy que ainda não foi pedida não tem currentSrc e fica como está.
  const checkLoaded = useCallback(
    (img: HTMLImageElement | null) => {
      if (img?.currentSrc && img.complete && img.naturalWidth === 0) setFailedKey(sourceKey)
    },
    [sourceKey],
  )

  const shared = {
    fill: true,
    sizes: imageSizes(usage),
    preload,
    fetchPriority,
    ref: checkLoaded,
    onError: () => setFailedKey(sourceKey),
    className: cn(
      spec.fit === 'contain' ? 'object-contain' : 'object-cover',
      spec.fit === 'contain' && 'bg-superficie-cartao',
    ),
  }

  return (
    <div
      data-slot="store-image"
      className={cn('relative w-full overflow-hidden', spec.aspect, className)}
    >
      {!image || failed ? (
        // Nunca ícone quebrado: superfície elevada + ícone neutro + rótulo,
        // com o mesmo nome acessível que a foto teria.
        <div
          role="img"
          aria-label={image?.alt || fallbackLabel}
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-superficie-elevada p-4 text-center text-texto-secundario"
        >
          <Icon name={spec.icon} size="lg" />
          <span aria-hidden className="line-clamp-2 text-sm">
            {fallbackLabel}
          </span>
        </div>
      ) : image.src !== undefined ? (
        <Image {...shared} alt={image.alt || fallbackLabel} src={image.src} />
      ) : (
        <CldImage
          {...shared}
          alt={image.alt || fallbackLabel}
          src={image.publicId}
          config={cloudinaryConfig()}
          // cover: corta na proporção, no ponto de interesse. contain (produto): nunca
          // corta; completa até a proporção com a cor da borda da foto (b_auto), então
          // foto não quadrada fica sem faixa (com fundo liso: docs/guia-fotos.md).
          // O next-cloudinary não põe `ar_` no modo pad e separa o `b_`, o que o
          // Cloudinary recusa (400): vai como transformação própria, antes da largura.
          {...(spec.fit === 'cover'
            ? { crop: 'fill', aspectRatio: spec.ratio ?? undefined, gravity: 'auto' }
            : { rawTransformations: [`b_auto,c_pad,ar_${spec.ratio}`] })}
        />
      )}
    </div>
  )
}
