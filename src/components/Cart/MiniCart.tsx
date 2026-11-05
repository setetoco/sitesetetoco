'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import Link from 'next/link'
import * as React from 'react'

import { actionButton } from '@/components/Header/styles'
import { EmptyState } from '@/components/store/EmptyState'
import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Price } from '@/components/store/Price'
import { StoreImage, type StoreImageData } from '@/components/store/StoreImage'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { toast } from '@/components/ui/sonner'
import { EXAMPLE_ITEM_TOAST, envOf, isExampleOnlyVisible } from '@/lib/example'
import type { Cart } from '@/payload-types'
import { cn } from '@/utilities/cn'

type CartItem = NonNullable<Cart['items']>[number]

/** Relação do Payload: id solto ou documento populado. */
const idOf = (rel: number | { id: number }) => (typeof rel === 'object' ? rel.id : rel)

/** Frete grátis de exemplo (o R$ 199 do protótipo). Frete real é da etapa 10. */
const EXAMPLE_FREE_SHIPPING_CENTS = 19_900

/** Atraso para fechar ao tirar o mouse (hover intent do protótipo). */
const HOVER_CLOSE_MS = 220

type Line = {
  id: string
  name: string
  detail: string | null
  quantity: number
  cents: number | null
  image?: StoreImageData
}

/** Linha do carrinho do plugin → o que o mini-carrinho mostra. */
function toLine(item: CartItem): Line | null {
  const product = item.product
  if (!item.id || !product || typeof product !== 'object') return null
  const variant = item.variant && typeof item.variant === 'object' ? item.variant : null
  // Mesma regra do subtotal do plugin (carts/beforeChange): com variação, o
  // preço é o dela, sem cair no do produto; sem variação, o do produto. Assim
  // as linhas somam o subtotal. (O plugin também não olha `priceInBRLEnabled`.)
  const unit = variant ? variant.priceInBRL : product.priceInBRL
  // Foto da variação (item da galeria ligado a uma opção dela); senão, a primeira.
  const optionIds = new Set((variant?.options ?? []).map(idOf))
  const gallery = product.gallery ?? []
  const media = (
    gallery.find(
      (entry) => entry.variantOption != null && optionIds.has(idOf(entry.variantOption)),
    ) ?? gallery[0]
  )?.image
  const image =
    media && typeof media === 'object' && media.cloudinaryPublicId
      ? { publicId: media.cloudinaryPublicId, alt: media.alt }
      : undefined
  return {
    id: item.id,
    name: product.title,
    detail: variant?.title ?? null,
    quantity: item.quantity,
    cents: typeof unit === 'number' ? unit * item.quantity : null,
    image,
  }
}

/** Barra "faltam R$ X para o frete grátis" (`.ship-progress`): só exemplo, só no desenvolvimento. */
function ShippingProgress({ subtotal }: { subtotal: number }) {
  const missing = EXAMPLE_FREE_SHIPPING_CENTS - subtotal
  const percent = Math.min(100, Math.round((subtotal / EXAMPLE_FREE_SHIPPING_CENTS) * 100))
  return (
    <div className="relative mt-3 mb-3.5">
      <p className="mb-1.5 pr-22 text-xs text-texto-secundario">
        {missing > 0 ? (
          <>
            Faltam{' '}
            <strong className="font-semiforte text-feedback-sucesso-texto">
              <Price cents={missing} />
            </strong>{' '}
            para o frete grátis
          </>
        ) : (
          <strong className="font-semiforte text-feedback-sucesso-texto">
            Você ganhou frete grátis!
          </strong>
        )}
      </p>
      <div aria-hidden className="h-1.5 overflow-hidden rounded-pill bg-superficie-elevada">
        <div
          className="h-full rounded-pill bg-linear-to-r from-acao-destaque-forte to-destaque-texto-inverso"
          style={{ width: `${percent}%` }}
        />
      </div>
      <ExampleSeal show />
    </div>
  )
}

/**
 * Carrinho do cabeçalho (`#cartWrap` e `.minicart` de home.html): botão
 * "Carrinho, N itens" com a contagem real e um painel com os itens do plugin.
 * Abre no clique (e no toque) e, com mouse, ao passar por cima; fecha com Esc
 * (o foco volta ao botão), clique fora ou foco saindo. Barra de frete grátis e
 * "Ver carrinho completo" são exemplo (só no desenvolvimento). O título fica
 * dentro do painel, que só existe aberto (fora da ordem de títulos da página).
 */
export function MiniCart({ isProduction }: { isProduction: boolean }) {
  const { cart, removeItem, isLoading } = useCart()
  const [open, setOpen] = React.useState(false)
  const openedByHover = React.useRef(false)
  const closeTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const wrapRef = React.useRef<HTMLDivElement>(null)
  const buttonRef = React.useRef<HTMLButtonElement>(null)
  const panelId = React.useId()
  const titleId = React.useId()

  const lines = (cart?.items ?? []).map(toLine).filter((line) => line !== null)
  // A contagem sai das mesmas linhas do painel: o botão nunca anuncia item que não aparece.
  const count = lines.reduce((total, line) => total + line.quantity, 0)
  const subtotal = typeof cart?.subtotal === 'number' ? cart.subtotal : null
  const showExample = isExampleOnlyVisible(envOf(isProduction))

  // Pulso do contador (`.cart-badge.pulse` do protótipo) só quando a pessoa
  // adiciona: a quantidade sobe depois de uma operação do plugin (`isLoading`).
  // O carrinho salvo que chega depois da carga da página (0 → N) vem sem
  // `isLoading` e não pulsa.
  const [pulse, setPulse] = React.useState(false)
  const [prevCount, setPrevCount] = React.useState(count)
  const [operated, setOperated] = React.useState(false)
  if (isLoading && !operated) setOperated(true)
  if (count !== prevCount) {
    setPrevCount(count)
    if (count > prevCount && (operated || isLoading)) setPulse(true)
    setOperated(isLoading)
  }

  const close = React.useCallback(() => {
    clearTimeout(closeTimer.current)
    openedByHover.current = false
    setOpen(false)
  }, [])

  React.useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const focusInside = wrapRef.current?.contains(document.activeElement)
      close()
      if (focusInside) buttonRef.current?.focus()
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) close()
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [open, close])

  React.useEffect(() => () => clearTimeout(closeTimer.current), [])

  return (
    <div
      ref={wrapRef}
      className="relative flex"
      onPointerEnter={(event) => {
        if (event.pointerType !== 'mouse') return
        clearTimeout(closeTimer.current)
        if (!open) {
          openedByHover.current = true
          setOpen(true)
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== 'mouse' || !openedByHover.current) return
        closeTimer.current = setTimeout(close, HOVER_CLOSE_MS)
      }}
      onBlur={(event) => {
        // Foco saiu do carrinho (Tab adiante): o painel não fica cobrindo a página.
        const next = event.relatedTarget
        if (next && !event.currentTarget.contains(next)) close()
      }}
    >
      <Button
        ref={buttonRef}
        variant="link"
        size="clear"
        aria-label={`Carrinho, ${count} ${count === 1 ? 'item' : 'itens'}`}
        aria-expanded={open}
        aria-controls={panelId}
        className={actionButton}
        onClick={() => {
          // Aberto pelo mouse, o clique fixa o painel; aberto pelo clique, fecha.
          if (open && !openedByHover.current) return close()
          openedByHover.current = false
          setOpen(true)
        }}
      >
        <Icon name="cart" size="md" />
        {count > 0 ? (
          <span
            aria-hidden
            onAnimationEnd={() => setPulse(false)}
            className={cn(
              'absolute top-0.75 right-1.25 grid h-4.5 min-w-4.5 place-items-center rounded-pill bg-destaque-marca px-1.25 text-xs font-semiforte leading-compacta text-texto-sobre-destaque',
              pulse && 'pulso-contador',
            )}
          >
            {count}
          </span>
        ) : null}
      </Button>

      <div
        id={panelId}
        role="dialog"
        aria-labelledby={titleId}
        hidden={!open}
        // Ilha clara dentro do cabeçalho escuro: anel de foco `foco` (foco-claro).
        className="foco-claro absolute top-[calc(100%+0.625rem)] -right-2 z-gaveta w-[min(92vw,21.25rem)] rounded-cartao border border-borda-padrao bg-superficie-cartao p-4.5 text-left whitespace-normal text-texto-primario shadow-sobreposto lg:right-0 lg:w-85"
      >
        <h2 id={titleId} className="mb-3 font-display text-base font-semiforte">
          Seu carrinho
        </h2>

        {lines.length === 0 ? (
          <EmptyState
            as="h3"
            title="Seu carrinho está vazio"
            className="px-4 py-6"
            action={
              <Button asChild variant="primary" size="md">
                <Link href="/shop" onClick={close}>
                  Ver produtos
                </Link>
              </Button>
            }
          >
            Os produtos que você adicionar aparecem aqui.
          </EmptyState>
        ) : (
          <>
            {showExample && subtotal !== null ? <ShippingProgress subtotal={subtotal} /> : null}
            <ul>
              {lines.map((line) => (
                <li
                  key={line.id}
                  className="flex items-center gap-3 border-t border-borda-padrao py-2.5"
                >
                  <div className="w-13 shrink-0 overflow-hidden rounded-miudo">
                    <StoreImage usage="cartThumb" image={line.image} fallbackLabel={line.name} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medio">{line.name}</p>
                    <p className="text-xs text-texto-secundario">
                      {line.detail ? `${line.detail} · ` : null}
                      {line.quantity} un.
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {line.cents !== null ? (
                      <Price
                        as="p"
                        cents={line.cents}
                        className="text-sm font-semiforte whitespace-nowrap"
                      />
                    ) : null}
                    <Button
                      variant="link"
                      size="clear"
                      aria-label={`Remover ${line.name}`}
                      disabled={isLoading}
                      onClick={() => removeItem(line.id)}
                      // Texto de 15 px, alvo de 47 px pelo `::after`.
                      className="relative text-xs font-regular after:absolute after:inset-x-0 after:-inset-y-4"
                    >
                      Remover
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            {subtotal !== null ? (
              <div className="flex justify-between border-t border-borda-padrao py-3 text-sm font-semiforte">
                <span>Subtotal</span>
                <Price cents={subtotal} />
              </div>
            ) : null}
            <Button asChild variant="primary" size="md" className="w-full">
              <Link href="/checkout" onClick={close}>
                Finalizar compra
              </Link>
            </Button>
            {showExample ? (
              <div className="relative mt-1">
                {/* exemplo sem página (o carrinho completo é da etapa 9): botão que avisa, nunca link para "#" */}
                <Button
                  variant="link"
                  size="clear"
                  onClick={() => toast.success(EXAMPLE_ITEM_TOAST)}
                  className="flex min-h-11 w-full items-center justify-center text-sm font-regular text-texto-secundario hover:text-texto-primario"
                >
                  Ver carrinho completo
                </Button>
                <ExampleSeal show />
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}
