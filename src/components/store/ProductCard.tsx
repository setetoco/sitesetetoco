'use client'

import Link from 'next/link'
import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/sonner'
import { cn } from '@/utilities/cn'

import { Badge, type BadgeProps } from './Badge'
import { Price } from './Price'
import { ProductImage, type ProductImageData } from './ProductImage'

export type Availability = 'available' | 'onOrder' | 'soldOut'

type Props = {
  name: string
  href: string
  cents: number
  category?: string
  image?: ProductImageData
  /** Selo do produto ("Novo"…). Sob encomenda e esgotado ganham o selo próprio. */
  badge?: { label: string; tone?: BadgeProps['tone'] }
  availability?: Availability
  /** Sem esta função, o card não mostra o botão. Promessa → botão carregando. */
  onAddToCart?: () => void | Promise<void>
  className?: string
}

const STATUS = {
  onOrder: { badge: { label: 'Sob encomenda', tone: 'warning' }, action: 'Encomendar' },
  soldOut: { badge: { label: 'Esgotado', tone: 'error' }, action: 'Esgotado' },
  available: { badge: undefined, action: 'Adicionar ao carrinho' },
} as const

/**
 * Cartão da vitrine (`.p-card` de categoria.html): foto 1:1 com selo, categoria,
 * nome em até 2 linhas e preço na base. O nome é um link esticado sobre o card
 * inteiro; o botão fica por cima dele (z-index), nunca dentro (sem link em link).
 * Botão marrom: numa grade haveria vários, e dourado é 1 por tela.
 * Sem avaliação até existirem avaliações reais (docs/design.md, Identidade 9).
 */
export function ProductCard({
  name,
  href,
  cents,
  category,
  image,
  badge,
  availability = 'available',
  onAddToCart,
  className,
}: Props) {
  const [pending, setPending] = useState(false)
  const nameId = useId()
  const status = STATUS[availability]
  const shownBadge = status.badge ?? badge
  const soldOut = availability === 'soldOut'

  async function add() {
    if (!onAddToCart) return
    try {
      const result = onAddToCart()
      if (result instanceof Promise) {
        setPending(true)
        await result
      }
    } catch {
      toast.error('Não foi possível adicionar ao carrinho. Tente de novo.')
    } finally {
      setPending(false)
    }
  }

  return (
    <article
      className={cn(
        'group relative flex h-full flex-col overflow-hidden rounded-cartao border border-borda-padrao bg-superficie-cartao transicao-suave hover:shadow-sobreposto',
        className,
      )}
    >
      <div data-slot="card-media" className="relative">
        <ProductImage image={image} name={name} />
        {shownBadge ? (
          // Sem eventos: o clique no selo passa para o link do card.
          <Badge
            tone={shownBadge.tone}
            className="pointer-events-none absolute top-2.5 left-2.5 z-20"
          >
            {shownBadge.label}
          </Badge>
        ) : null}
        {onAddToCart ? (
          <Button
            variant="primary"
            size="md"
            disabled={soldOut}
            pending={pending}
            onClick={add}
            // Na grade, todos os botões têm o mesmo nome: a descrição diz qual produto.
            aria-describedby={nameId}
            // Celular estreito: só "Adicionar" visível; o nome segue completo (WCAG 2.5.3).
            aria-label={availability === 'available' && !pending ? status.action : undefined}
            className={cn(
              'absolute inset-x-2.5 bottom-2.5 z-20 text-sm',
              // Com mouse, aparece no hover ou no foco (como o protótipo); no toque, sempre.
              '[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100',
            )}
          >
            {availability === 'available' ? (
              <>
                <span className="sm:hidden">Adicionar</span>
                <span className="hidden sm:inline">{status.action}</span>
              </>
            ) : (
              status.action
            )}
          </Button>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3 md:p-4">
        {category ? (
          <span className="text-xs font-semiforte tracking-marcador text-texto-secundario uppercase">
            {category}
          </span>
        ) : null}
        <h3 className="line-clamp-2 min-h-[2lh] text-sm font-medio leading-compacta text-texto-primario md:text-base">
          <Link
            id={nameId}
            href={href}
            className="after:absolute after:inset-0 after:z-10 after:content-[''] hover:underline hover:underline-offset-4"
          >
            {name}
          </Link>
        </h3>
        <Price
          cents={cents}
          className="mt-auto pt-1 text-base font-semiforte text-texto-primario"
        />
      </div>
    </article>
  )
}
