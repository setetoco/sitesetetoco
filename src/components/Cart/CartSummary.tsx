'use client'

import Link from 'next/link'
import { useId, useRef } from 'react'

import { Price } from '@/components/store/Price'
import { SkeletonText } from '@/components/store/Skeleton'
import { Button } from '@/components/ui/button'
import { useFixedBarSpace } from '@/components/ui/fixedBar'
import { Icon } from '@/components/ui/icon'
import { cn } from '@/utilities/cn'
import { usePrefersReducedMotion } from '@/utilities/usePrefersReducedMotion'

/**
 * As caixas do resumo (margem, respiro e letra de cada bloco). O resumo e o
 * esqueleto dele (`CartSummarySkeleton`) usam as mesmas: os dois têm a mesma
 * altura e nada muda de lugar quando o carrinho chega.
 */
const BOX = {
  frame: 'min-w-0 rounded-cartao border border-borda-padrao bg-superficie-cartao p-5',
  title: 'mb-3.5 font-display text-xl font-semiforte leading-titulo text-texto-primario',
  values: 'grid gap-2 border-t border-borda-padrao pt-3.5 text-sm',
  total: 'mt-1 flex items-baseline justify-between gap-3 border-t border-borda-padrao pt-3',
  totalLabel: 'text-base font-semiforte',
  totalValue: 'font-display text-2xl font-semiforte leading-titulo',
  checkout: 'mt-4 w-full max-lg:hidden',
  keepShopping: 'mt-2 w-full text-sm',
  trust: 'mt-3 flex items-center justify-center gap-1.5 text-xs text-texto-secundario',
} as const

/**
 * Por que "Finalizar compra" está travado (uma linha indisponível ou acima do
 * estoque: o pagamento recusaria o carrinho inteiro). O `id` liga o texto ao
 * botão (`reasonId` do `CheckoutButton`).
 */
export function CheckoutLockedReason({ id, className }: { id: string; className?: string }) {
  return (
    <p id={id} className={className}>
      Remova os itens indisponíveis ou ajuste a quantidade para continuar.
    </p>
  )
}

/**
 * "Finalizar compra": dourado no resumo e na barra da página, marrom
 * (`primary`) no mini-carrinho. Travado, é um botão com `aria-disabled`
 * (focável, anunciado; o `Button` barra clique e Enter) ligado ao motivo
 * (`CheckoutLockedReason`); livre, é o link para `/checkout`. `onLockedClick`
 * roda quando o travado é ativado (na captura: o `Button` não chama o `onClick`
 * de um botão travado).
 */
export function CheckoutButton({
  canCheckout,
  reasonId,
  variant,
  size,
  className,
  onLockedClick,
}: {
  canCheckout: boolean
  reasonId: string
  variant: 'highlight' | 'primary'
  size: 'md' | 'lg'
  className?: string
  onLockedClick?: () => void
}) {
  return canCheckout ? (
    <Button asChild variant={variant} size={size} className={className}>
      <Link href="/checkout">Finalizar compra</Link>
    </Button>
  ) : (
    <Button
      variant={variant}
      size={size}
      aria-disabled
      aria-describedby={reasonId}
      className={className}
      onClickCapture={onLockedClick}
    >
      Finalizar compra
    </Button>
  )
}

/**
 * Barra presa embaixo, abaixo de `lg` (docs/design.md Layout 5: resumo sempre
 * alcançável; camada `fixo`). A altura dela vira espaço no fim da página e sobe
 * o toast (`useFixedBarSpace`).
 *
 * O motivo da trava fica no resumo, que pode estar fora da tela: ativar o botão
 * travado rola a página até ele (sem animação com movimento reduzido). O foco
 * fica no botão; o leitor de tela já ouve o motivo pelo `aria-describedby`.
 */
function MobileBar({
  totalCents,
  canCheckout,
  reasonId,
}: {
  totalCents: number
  canCheckout: boolean
  reasonId: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  useFixedBarSpace(ref)
  const reduceMotion = usePrefersReducedMotion()
  const showReason = () =>
    document
      .getElementById(reasonId)
      ?.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' })
  return (
    <div
      ref={ref}
      data-slot="cart-mobile-bar"
      className="fixed inset-x-0 bottom-0 z-fixo flex items-center justify-between gap-3.5 border-t border-borda-padrao bg-superficie-cartao px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:hidden"
    >
      <p className="flex flex-col">
        <span className="text-xs text-texto-secundario">Total</span>
        <Price
          cents={totalCents}
          className="font-display text-xl font-semiforte leading-titulo text-texto-primario"
        />
      </p>
      <CheckoutButton
        canCheckout={canCheckout}
        reasonId={reasonId}
        variant="highlight"
        size="md"
        className="max-w-55 flex-1"
        onLockedClick={showReason}
      />
    </div>
  )
}

/**
 * Resumo do pedido (spec "A página `/carrinho`" 5–6): Subtotal, entrega (até a
 * etapa 10) e Total = subtotal, com Pix e parcelas pelo `Price`. Uma linha
 * indisponível ou acima do estoque trava "Finalizar compra" (`canCheckout`; o
 * pagamento recusaria o carrinho inteiro) e o resumo diz o motivo.
 *
 * Um dourado visível por vez: abaixo de `lg` o da barra presa é o único (o do
 * resumo some); a partir de `lg` a barra some e fica o do resumo. A barra fica
 * na grade da página, fora do fluxo (`fixed`): não ocupa célula.
 */
export function CartSummary({
  subtotalCents,
  canCheckout,
}: {
  subtotalCents: number
  canCheckout: boolean
}) {
  const headingId = useId()
  const reasonId = useId()
  // Total = subtotal até o frete (etapa 10).
  const totalCents = subtotalCents
  return (
    <>
      <aside aria-labelledby={headingId} className={BOX.frame}>
        <h2 id={headingId} className={BOX.title}>
          Resumo do pedido
        </h2>

        <div className={BOX.values}>
          <p className="flex justify-between gap-3">
            <span className="text-texto-secundario">Subtotal</span>
            <Price cents={subtotalCents} />
          </p>
          <p className="text-texto-secundario">Entrega: calculada na próxima etapa</p>
          <p className={BOX.total}>
            <span className={BOX.totalLabel}>Total</span>
            <Price cents={totalCents} className={BOX.totalValue} />
          </p>
          <Price
            as="p"
            variant="pix"
            cents={totalCents}
            className="text-right text-texto-secundario"
          />
          <Price
            as="p"
            variant="installments"
            cents={totalCents}
            className="text-right text-texto-secundario"
          />
        </div>

        {canCheckout ? null : (
          <CheckoutLockedReason id={reasonId} className="mt-4 text-sm text-texto-primario" />
        )}
        <CheckoutButton
          canCheckout={canCheckout}
          reasonId={reasonId}
          variant="highlight"
          size="lg"
          className={BOX.checkout}
        />
        <Button asChild variant="link" size="md" className={BOX.keepShopping}>
          <Link href="/shop">Continuar comprando</Link>
        </Button>

        <p className={BOX.trust}>
          <Icon name="shieldCheck" />
          Pagamento 100% seguro · Pix ou cartão
        </p>
      </aside>
      {/* Fora do bloco: a barra repete o Total e o botão, e o leitor não ouve o resumo duas vezes. */}
      <MobileBar totalCents={totalCents} canCheckout={canCheckout} reasonId={reasonId} />
    </>
  )
}

/**
 * O resumo enquanto o carrinho chega: os blocos do `CartSummary` destravado
 * (título, as 5 linhas de valor, "Finalizar compra" só a partir de `lg`,
 * "Continuar comprando" e a linha de confiança), cada um na caixa real (`BOX`)
 * e com a altura de uma linha da letra dela (`SkeletonText`). As alturas mínimas
 * são as do `Button` (`lg` 48 px, `md` 44 px). Decorativo para o leitor.
 */
export function CartSummarySkeleton() {
  return (
    <div aria-hidden className={BOX.frame}>
      <div className={BOX.title}>
        <SkeletonText bar="h-4 w-40" />
      </div>
      <div className={BOX.values}>
        <SkeletonText bar="h-3 w-full" />
        <SkeletonText bar="h-3 w-3/5" />
        <div className={BOX.total}>
          <SkeletonText className={BOX.totalLabel} bar="h-3.5 w-12" />
          <SkeletonText className={BOX.totalValue} bar="h-5 w-24" />
        </div>
        <SkeletonText className="justify-end" bar="h-3 w-3/5" />
        <SkeletonText className="justify-end" bar="h-3 w-1/2" />
      </div>
      <div className={cn('esqueleto min-h-12 rounded-controle', BOX.checkout)} />
      <div className={cn('flex min-h-11 items-center justify-center', BOX.keepShopping)}>
        <span className="esqueleto h-3 w-36 rounded-miudo" />
      </div>
      <div className={BOX.trust}>
        <SkeletonText bar="h-2.5 w-48" />
      </div>
    </div>
  )
}
