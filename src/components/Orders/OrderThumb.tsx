import { StoreImage } from '@/components/store/StoreImage'
import type { IconName } from '@/components/ui/icon'
import type { StoreImageData } from '@/lib/imageUsages'
import { cn } from '@/utilities/cn'

type Props = {
  photo: StoreImageData | null | undefined
  /** O desenho da categoria do produto, para o substituto da foto. */
  icon: IconName | null | undefined
  className?: string
}

/**
 * A miniatura de um item do pedido (tela do pedido, Meus pedidos e a Confirmação): decorativa
 * para o leitor de tela, porque o nome do produto está ao lado. Sem foto, só o desenho da
 * categoria, sem o nome dentro dela: em 2 linhas de uma caixa de 48 a 68 px, ele cortaria palavras
 * ("Guia de" no lugar de "Guia de miçangas"). O rótulo só some aqui; a peça da loja (`StoreImage`) segue
 * como é nas outras telas.
 */
export function OrderThumb({ photo, icon, className }: Props) {
  return (
    <div
      data-slot="order-thumb"
      aria-hidden
      className={cn('overflow-hidden rounded-controle [&_[role=img]>span]:hidden', className)}
    >
      <StoreImage
        usage="cartThumb"
        image={photo ?? undefined}
        fallbackLabel=""
        fallbackIcon={icon ?? undefined}
      />
    </div>
  )
}
