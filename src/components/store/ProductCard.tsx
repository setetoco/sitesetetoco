'use client'

import Link from 'next/link'
import { type ReactNode, useId, useState } from 'react'

import { addButtonProps } from '@/components/Cart/itemAdded'
import { Button } from '@/components/ui/button'
import type { IconName } from '@/components/ui/icon'
import { toast } from '@/components/ui/sonner'
import type { ImageUsage, StoreImageData } from '@/lib/imageUsages'
import { cn } from '@/utilities/cn'

import { Badge } from './Badge'
import { Price } from './Price'
import { StoreImage } from './StoreImage'

type Availability = 'available' | 'onOrder' | 'soldOut' | 'hasOptions'

type Props = {
  name: string
  href: string
  cents: number
  /** Produto com variação: "a partir de" antes do preço (o menor preço, `lowestPriceCents`). */
  priceFrom?: boolean
  category?: string
  /** Linha (Orixá) do produto, ao lado da categoria: "Guias · Oxalá", como o card do protótipo. */
  line?: string
  /** Desenho da categoria: o substituto quando falta foto (sem ele, a caixa neutra). */
  categoryIcon?: IconName
  image?: StoreImageData
  /** Card da 1ª linha da grade (LCP): a foto baixa antes do resto (`StoreImage`). */
  preload?: boolean
  /** Uso da foto (o `sizes` segue a grade): vitrine da home (padrão) ou grade do catálogo. */
  imageUsage?: Extract<ImageUsage, 'productCard' | 'catalogCard'>
  /**
   * Disponibilidade: sob encomenda e esgotado ganham selo próprio; disponível não tem selo.
   * Com opções (variação a escolher): a ação vira o link "Ver opções" para o produto.
   */
  availability?: Availability
  /** Sem esta função, o card não mostra o botão (com opções, vale o link). Promessa → botão carregando. */
  onAddToCart?: () => void | Promise<void>
  /** Canto superior direito da foto (`.p-fav`), por cima do link esticado: o coração do favorito. */
  corner?: ReactNode
  className?: string
}

const STATUS = {
  onOrder: { badge: { label: 'Sob encomenda', tone: 'warning' }, action: 'Encomendar' },
  soldOut: { badge: { label: 'Esgotado', tone: 'error' }, action: 'Esgotado' },
  available: { badge: undefined, action: 'Adicionar ao carrinho' },
  hasOptions: { badge: undefined, action: 'Ver opções' },
} as const

/**
 * Grade do card: foto (linha 1), texto (linha 2, cresce) e ação (linha 3). A foto
 * fica na célula 1 × 1 de forma explícita, para a ação com mouse poder dividir a
 * mesma célula. O card tem `group` (hover e foco mostram a ação).
 */
// minmax(0, 1fr): a coluna nunca mede o conteúdo mínimo (um nome longo alargaria o card)
export const CARD_GRID_CLASS = 'grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr_auto]'
export const CARD_MEDIA_CLASS = 'relative col-start-1 row-start-1'

/**
 * Ação do card, acima do link esticado (z-index), depois do nome e do preço na
 * leitura. No toque, sempre visível na base do card, abaixo do preço (por cima
 * da foto, cobria um terço dela). Com mouse, por cima do rodapé da foto e só no
 * hover ou no foco, como o protótipo.
 */
export const CARD_ACTION_CLASS = cn(
  'relative z-sobre-link row-start-3 mx-3 mb-3 text-sm md:mx-4 md:mb-4',
  '[@media(hover:hover)]:col-start-1 [@media(hover:hover)]:row-start-1 [@media(hover:hover)]:m-2.5 [@media(hover:hover)]:self-end',
  '[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100',
)

/**
 * Cartão da vitrine (`.p-card` de categoria.html): foto 1:1 com selo, categoria,
 * nome inteiro (reserva 2 linhas e pode crescer) e preço na base. O nome é um link
 * esticado sobre o card inteiro; o botão fica por cima dele (z-index), nunca dentro (sem link em link).
 * Botão marrom: numa grade haveria vários, e dourado é 1 por tela.
 * Sem avaliação até existirem avaliações reais (docs/04-frontend/marca.md, Identidade 9).
 */
export function ProductCard({
  name,
  href,
  cents,
  priceFrom = false,
  category,
  line,
  categoryIcon,
  image,
  preload = false,
  imageUsage = 'productCard',
  availability = 'available',
  onAddToCart,
  corner,
  className,
}: Props) {
  const [pending, setPending] = useState(false)
  const nameId = useId()
  const status = STATUS[availability]
  const shownBadge = status.badge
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
        'group relative h-full overflow-hidden rounded-cartao border border-borda-padrao bg-superficie-cartao transicao-suave hover:shadow-sobreposto',
        CARD_GRID_CLASS,
        className,
      )}
    >
      <div data-slot="card-media" className={CARD_MEDIA_CLASS}>
        <StoreImage
          usage={imageUsage}
          image={image}
          fallbackLabel={name}
          fallbackIcon={categoryIcon}
          preload={preload}
        />
        {shownBadge ? (
          // Sem eventos: o clique no selo passa para o link do card.
          <Badge
            tone={shownBadge.tone}
            className="pointer-events-none absolute top-2.5 left-2.5 z-sobre-link"
          >
            {shownBadge.label}
          </Badge>
        ) : null}
        {corner}
      </div>
      <div className="row-start-2 flex flex-col gap-1 p-3 md:p-4">
        {category || line ? (
          <span className="text-xs font-semiforte tracking-marcador text-texto-secundario uppercase">
            {[category, line].filter(Boolean).join(' · ')}
          </span>
        ) : null}
        {/* Nome inteiro, sem corte (WCAG 1.4.12: com espaçamento de texto maior, um corte
            esconderia parte dele). Reserva 2 linhas para alinhar os cards e pode crescer.
            break-words: palavra mais larga que o card quebra, em vez de sumir sob o
            overflow-hidden do article. */}
        <h3 className="min-h-[2lh] text-sm font-medio leading-compacta text-pretty break-words text-texto-primario md:text-base">
          <Link
            id={nameId}
            href={href}
            className="block after:absolute after:inset-0 after:z-link-esticado after:content-[''] hover:underline hover:underline-offset-4"
          >
            {name}
          </Link>
        </h3>
        {/* Esgotado: o preço segue visível, em texto-secundario (como produto.html). */}
        <div className="mt-auto flex flex-col pt-1">
          {/* "a partir de" e o preço no mesmo parágrafo: o leitor de tela lê junto. */}
          <p>
            {priceFrom ? <span className="text-xs text-texto-secundario">a partir de </span> : null}
            <Price
              cents={cents}
              className={cn(
                'text-base font-semiforte',
                soldOut ? 'text-texto-secundario' : 'text-texto-primario',
              )}
            />
          </p>
          {/* Com variação, o Pix também é "a partir de": senão pareceria preço fixo. */}
          <p className="text-xs text-texto-secundario">
            {priceFrom ? 'a partir de ' : null}
            <Price cents={cents} variant="pixShort" className="text-xs" />
          </p>
        </div>
      </div>
      {availability === 'hasOptions' ? (
        // A variação se escolhe na página do produto: o card só leva até lá.
        <Button asChild variant="primary" size="md" className={CARD_ACTION_CLASS}>
          <Link href={href} aria-describedby={nameId}>
            {status.action}
          </Link>
        </Button>
      ) : onAddToCart ? (
        <Button
          variant="primary"
          size="md"
          disabled={soldOut}
          pending={pending}
          onClick={add}
          {...addButtonProps(!soldOut)}
          // Na grade, todos os botões têm o mesmo nome: a descrição diz qual produto.
          aria-describedby={nameId}
          // Celular estreito: só "Adicionar" visível; o nome segue completo (WCAG 2.5.3).
          aria-label={availability === 'available' && !pending ? status.action : undefined}
          // Sem JavaScript o botão não faria nada: some (o card segue levando ao
          // produto). "Esgotado" fica: é o estado, não uma ação.
          className={cn(CARD_ACTION_CLASS, !soldOut && 'noscript:hidden')}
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
    </article>
  )
}
