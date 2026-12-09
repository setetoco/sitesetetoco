'use client'

import { useState } from 'react'

import { StoreImage } from '@/components/store/StoreImage'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Icon, type IconName } from '@/components/ui/icon'
import type { GalleryPhoto } from '@/lib/product/types'
import { cn } from '@/utilities/cn'

type Props = {
  photos: GalleryPhoto[]
  /** Opções da variação escolhida: a principal vai para a 1ª foto delas, se houver. */
  activeOptionIds: number[]
  /** Substituto sem foto, nome do zoom e alt de foto sem alt no cadastro. */
  productName: string
  /** Desenho da categoria no substituto (sem foto); sem ele, a caixa neutra. */
  fallbackIcon?: IconName
}

/** 1ª foto da variação; `-1` = ela não tem foto própria. */
const variantPhotoIndex = (photos: GalleryPhoto[], optionIds: number[]) =>
  photos.findIndex((photo) => photo.optionId !== null && optionIds.includes(photo.optionId))

/** Ao abrir: a foto da variação; sem ela, a 1ª geral (nunca a de outra variação, se houver geral). */
function initialIndex(photos: GalleryPhoto[], optionIds: number[]) {
  const variant = variantPhotoIndex(photos, optionIds)
  if (variant !== -1) return variant
  return Math.max(
    photos.findIndex((photo) => photo.optionId === null),
    0,
  )
}

/**
 * Galeria da página do produto, como a `.galeria` de produto.html: foto
 * principal 1:1 (o LCP: `preload` + `fetchPriority`, caixa reservada, foto inteira), botão de
 * zoom no canto, miniaturas de 72 px que rolam na horizontal no celular.
 * Trocar para uma variação com foto leva a principal à 1ª foto dela; sem foto
 * própria, fica a atual (a que o cliente escolheu, inclusive).
 */
export function ProductGallery({ photos, activeOptionIds, productName, fallbackIcon }: Props) {
  const [current, setCurrent] = useState(() => initialIndex(photos, activeOptionIds))
  // Ajuste durante a renderização (sem efeito): só quando a variação muda de fato.
  const variantKey = activeOptionIds.join(',')
  const [shownFor, setShownFor] = useState(variantKey)
  if (shownFor !== variantKey) {
    setShownFor(variantKey)
    const match = variantPhotoIndex(photos, activeOptionIds)
    if (match !== -1) setCurrent(match)
  }

  const photo = photos[current] ?? photos[0]

  return (
    <section aria-label="Fotos do produto">
      <div className="relative">
        <StoreImage
          usage="productMain"
          image={photo?.image}
          fallbackLabel={productName}
          fallbackIcon={fallbackIcon}
          preload
          fetchPriority="high"
          className="rounded-cartao border border-borda-padrao"
        />
        {photo ? (
          <Dialog>
            <DialogTrigger
              aria-label="Ampliar foto"
              className="absolute right-3 bottom-3 grid size-11 place-items-center rounded-pill border border-borda-padrao bg-superficie-cartao text-texto-secundario shadow-elevado transicao-suave hover:border-borda-enfase hover:text-destaque-texto"
            >
              <Icon name="zoomIn" size="md" />
            </DialogTrigger>
            {/* Sem descrição: o nome do produto e a foto (com alt) bastam. */}
            <DialogContent aria-describedby={undefined} className="sm:max-w-3xl">
              <DialogTitle className="pr-10 text-balance">{productName}</DialogTitle>
              {/* A foto inteira cabe na altura da tela (90dvh menos título e respiros). */}
              <div className="mx-auto w-full max-w-[calc(90dvh-7rem)]">
                <StoreImage
                  usage="productZoom"
                  image={photo.image}
                  fallbackLabel={productName}
                  fallbackIcon={fallbackIcon}
                  className="rounded-cartao"
                />
              </div>
            </DialogContent>
          </Dialog>
        ) : null}
      </div>

      {photos.length > 1 ? (
        // `p-1 -m-1`: o anel de foco cabe dentro da rolagem (que corta o que passa da borda).
        // Barra fina com mouse (sem ela as últimas fotos ficam fora de alcance); no toque, o dedo rola.
        <ul className="-mx-1 mt-2 flex gap-2.5 overflow-x-auto p-1 [scrollbar-width:thin] [@media(hover:none)]:[scrollbar-width:none]">
          {photos.map((item, index) => (
            <li key={index} className="flex-none">
              <button
                type="button"
                aria-label={`Foto ${index + 1} de ${photos.length}`}
                aria-current={index === current ? 'true' : undefined}
                onClick={() => setCurrent(index)}
                className={cn(
                  'block size-18 overflow-hidden rounded-miudo border-2 bg-superficie-elevada transicao-suave',
                  index === current
                    ? 'border-acao-primaria bg-superficie-cartao'
                    : 'border-borda-padrao hover:border-borda-enfase',
                )}
              >
                <StoreImage
                  usage="productThumb"
                  image={item.image}
                  fallbackLabel={productName}
                  fallbackIcon={fallbackIcon}
                />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
