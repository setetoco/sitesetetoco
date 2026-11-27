'use client'

import { useReducer, useState, type ComponentProps, type ReactNode } from 'react'

import { CartLoadError } from '@/components/Cart/CartLoadError'
import { LoadingAnnouncer, SkeletonText } from '@/components/store/Skeleton'
import { cn } from '@/utilities/cn'

import { CheckoutSteps } from './CheckoutSteps'
import { CheckoutSummary } from './CheckoutSummary'
import { DeliveryForm } from './DeliveryForm'
import { useCheckoutGuard } from './useCheckoutGuard'

type Shipping = ComponentProps<typeof CheckoutSummary>['shipping']

/**
 * O `main#conteudo` de checkout-entrega.html (1080 px; 10/14/56 px no celular,
 * 14/20/72 px a partir de `sm`): o `<main>` é o da moldura (`StoreChrome`).
 */
const CONTAINER = 'mx-auto w-full max-w-estreito px-3.5 pt-2.5 pb-14 sm:px-5 sm:pt-3.5 sm:pb-18'

/**
 * A `.ck-grid`: 1 coluna abaixo de `lg`, com o resumo acima do formulário (o
 * `.m-summary` do protótipo, 16 px antes do 1º cartão); a partir de `lg`, a
 * tarefa e o resumo lado a lado (`grid-cols-tarefa-resumo`, como o carrinho),
 * o resumo na 2ª coluna pela posição na grade. O resumo vem antes no DOM
 * também no computador: o Tab passa por ele (curto) e depois pelo formulário.
 * A célula do resumo estica até a altura da linha: é nela que o cartão fica
 * preso ao rolar (`sticky` do `CheckoutSummary`).
 */
const GRID = 'grid items-start gap-4 lg:grid-cols-tarefa-resumo lg:gap-8'
const SUMMARY_CELL = 'min-w-0 lg:col-start-2 lg:row-start-1 lg:self-stretch'
const FORM_CELL = 'min-w-0 lg:col-start-1 lg:row-start-1'

/** A caixa dos cartões do formulário (o `Card` do `DeliveryForm`). */
const CARD =
  'rounded-cartao border border-borda-padrao bg-superficie-cartao p-5 shadow-cartao sm:p-6.5'

/** Um campo falso: o rótulo (1 linha de `text-sm`), a dica (se houver) e o controle de 44 px. */
function SkeletonField({
  className,
  hint = false,
  control = 'h-11',
}: {
  className?: string
  hint?: boolean
  control?: string
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <SkeletonText className="text-sm" bar="h-3 w-24" />
      {hint ? <SkeletonText className="text-sm" bar="h-3 w-3/4" /> : null}
      <span className={cn('esqueleto rounded-controle', control)} />
    </div>
  )
}

/** Um cartão falso: o número, o título, a introdução e o conteúdo. */
function SkeletonCard({ children }: { children: ReactNode }) {
  return (
    <div className={CARD}>
      <div className="flex items-center gap-3">
        <span className="esqueleto size-7.5 shrink-0 rounded-controle" />
        <SkeletonText className="font-display text-xl leading-titulo" bar="h-5 w-44" />
      </div>
      <SkeletonText className="mt-1.5 mb-4.5 text-sm sm:ml-10.5" bar="h-3 w-3/4" />
      {children}
    </div>
  )
}

/**
 * O resumo falso com as caixas do `CheckoutSummary`: abaixo de `lg`, a linha do
 * botão que abre o painel; a partir dele, o cartão com o título, uma linha do
 * pedido, os valores, o Total e a reserva das notas. Preso como o resumo, mas
 * corta em vez de rolar (uma área de rolagem sem controle vira parada do Tab).
 */
function SummarySkeleton() {
  return (
    <div className="min-w-0 rounded-cartao border border-borda-padrao bg-superficie-cartao lg:sticky lg:top-5 lg:overflow-hidden lg:p-5.5 lg:shadow-cartao">
      <div className="flex min-h-11 items-center justify-between gap-3 px-4 py-3.5 text-sm lg:hidden">
        <SkeletonText bar="h-3 w-44" />
        <SkeletonText className="font-display text-lg leading-titulo" bar="h-4 w-20" />
      </div>
      <div className="max-lg:hidden">
        <SkeletonText className="mb-3.5 font-display text-lg leading-titulo" bar="h-4 w-40" />
        <div className="flex gap-3 py-2.5">
          <span className="esqueleto size-12 shrink-0 rounded-controle" />
          <div className="flex flex-1 flex-col text-sm leading-compacta">
            <SkeletonText bar="h-3 w-3/4" />
            <SkeletonText className="text-xs" bar="h-2.5 w-1/2" />
          </div>
        </div>
        <div className="mt-2 grid gap-2 border-t border-borda-padrao pt-3 text-sm">
          <SkeletonText bar="h-3 w-full" />
          <SkeletonText bar="h-3 w-full" />
          <SkeletonText
            className="mt-0.5 border-t border-borda-padrao pt-3 font-display text-2xl leading-titulo"
            bar="h-5 w-full"
          />
          <div className="min-h-[calc(3lh+--spacing(2))]" />
        </div>
      </div>
    </div>
  )
}

/**
 * Esqueleto enquanto a guarda confere o carrinho e o estado do checkout (spec
 * "Carregando"; docs/design.md Componentes 13): a mesma grade, o resumo e os 3
 * cartões com a altura de chegada (o endereço nasce só com o CEP). Anuncia
 * "Carregando…" uma vez; os blocos ficam ocultos do leitor.
 */
function DeliverySkeleton() {
  return (
    <div data-slot="delivery-skeleton">
      <LoadingAnnouncer />
      <div aria-hidden className={GRID}>
        <div className={SUMMARY_CELL}>
          <SummarySkeleton />
        </div>
        <div className={cn(FORM_CELL, 'flex flex-col gap-4.5')}>
          <SkeletonCard>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <SkeletonField className="sm:col-span-2" />
              <SkeletonField className="sm:col-span-2" />
              <SkeletonField hint />
              <SkeletonField hint />
            </div>
          </SkeletonCard>
          <SkeletonCard>
            {/* o CEP grande, a dica e "Não sei meu CEP" (alvo de 44 px) */}
            <div className="mb-4.5 flex max-w-80 flex-col gap-1 text-xs">
              <SkeletonField control="h-13" />
              <SkeletonText bar="h-2.5 w-48" />
              <SkeletonText className="min-h-11" bar="h-2.5 w-24" />
            </div>
          </SkeletonCard>
          <SkeletonCard>
            <SkeletonText className="py-1 text-sm" bar="h-3 w-2/3" />
          </SkeletonCard>
        </div>
      </div>
    </div>
  )
}

/**
 * A tela da Entrega (spec "Telas" 11–14; checkout-entrega.html): as etapas, o
 * `h1` (só para o leitor) e a tela pela guarda de entrada (`useCheckoutGuard`):
 * - `checking`: o esqueleto (o formulário não monta antes: com as linhas vazias
 *   ele esconderia os campos do endereço);
 * - `error`: o carrinho não chegou (`CartLoadError`);
 * - `ready`: o resumo e o `DeliveryForm`, com as linhas da guarda. O frete
 *   marcado no formulário vai ao resumo (`null` = "A escolher", também durante
 *   a consulta de um CEP novo: o preço velho seria de outro CEP). O resumo só
 *   anuncia o Total depois de o formulário restaurar o frete salvo (`onRestored`):
 *   ele volta sozinho, sem ação do cliente (WCAG 4.1.3).
 */
export function DeliveryStep() {
  const { status, lines } = useCheckoutGuard('entrega')
  const [shipping, setShipping] = useState<Shipping>(null)
  const [restored, markRestored] = useReducer(() => true, false)

  return (
    <>
      <CheckoutSteps current="entrega" />
      <div className={CONTAINER}>
        <h1 className="sr-only">Entrega</h1>
        {status === 'checking' ? <DeliverySkeleton /> : null}
        {status === 'error' ? <CartLoadError /> : null}
        {status === 'ready' ? (
          <div className={GRID}>
            <div className={SUMMARY_CELL}>
              <CheckoutSummary lines={lines} shipping={shipping} method={null} ready={restored} />
            </div>
            <div className={FORM_CELL}>
              <DeliveryForm
                lines={lines}
                onShippingChange={setShipping}
                onRestored={markRestored}
              />
            </div>
          </div>
        ) : null}
      </div>
    </>
  )
}
