'use client'

import { useReducer, useState, type ComponentProps, type ReactNode } from 'react'

import { CartLoadError } from '@/components/Cart/CartLoadError'
import { LoadingAnnouncer, SkeletonText } from '@/components/store/Skeleton'
import { itemsLabel } from '@/lib/cart/lines'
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

/**
 * Os textos da tela pronta que quebram em mais linhas conforme a largura (os mesmos do
 * `DeliveryForm` e do `CheckoutSummary`): o esqueleto os usa só para ocupar as mesmas linhas.
 */
const COPY = {
  summary: `Resumo do pedido (${itemsLabel(1)})`,
  identification: 'Usamos o e-mail para confirmar a compra e acompanhar o pedido.',
  phoneHint: 'Para a transportadora falar com você, se precisar.',
  cpfHint: 'Obrigatório para emissão da nota fiscal.',
  address: 'Informe onde o pedido deve chegar. Nada é cobrado nesta etapa.',
  cepHint: 'Só o CEP — a gente preenche o resto.',
  cepSearch: 'Não sei meu CEP',
  shipping: 'Todas as opções incluem código de rastreio.',
  shippingWait: 'Preencha o CEP acima para ver as opções e os prazos.',
  submit: 'Continuar para o pagamento',
} as const

/**
 * Um texto falso que quebra como o real: o texto da tela pronta, invisível debaixo do
 * brilho, ocupa as mesmas linhas em qualquer largura (o padrão da dica do `ShippingOptions`).
 * O brilho é mais baixo que a linha: lê-se como texto, não como campo.
 */
function SkeletonCopy({ className, children }: { className?: string; children: string }) {
  return (
    <span className={cn('relative block w-fit', className)}>
      <span className="invisible">{children}</span>
      <span className="esqueleto absolute inset-x-0 inset-y-1 rounded-miudo" />
    </span>
  )
}

/** Um campo falso (o `FieldShell`): o rótulo, a dica (se houver) e o controle de 44 px. */
function SkeletonField({
  className,
  hint,
  control = 'h-11',
}: {
  className?: string
  hint?: string
  control?: string
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <SkeletonText className="text-sm leading-compacta" bar="h-3 w-24" />
      {hint ? <SkeletonCopy className="text-sm">{hint}</SkeletonCopy> : null}
      <span className={cn('esqueleto rounded-controle', control)} />
    </div>
  )
}

/** Um cartão falso (o `Card` do `DeliveryForm`): o número, o título, a introdução e o conteúdo. */
function SkeletonCard({ intro, children }: { intro: string; children: ReactNode }) {
  return (
    <div className={CARD}>
      <div className="flex items-center gap-3">
        <span className="esqueleto size-7.5 shrink-0 rounded-controle" />
        <SkeletonText className="font-display text-xl leading-titulo" bar="h-5 w-44" />
      </div>
      <SkeletonCopy className="mt-1.5 mb-4.5 text-sm text-pretty sm:ml-10.5">{intro}</SkeletonCopy>
      {children}
    </div>
  )
}

/**
 * O resumo falso com as caixas do `CheckoutSummary`: abaixo de `lg`, a linha do
 * botão que abre o painel (o rótulo, o Total e a seta); a partir dele, o cartão com
 * o título, uma linha do pedido, os valores, o Total e a reserva das notas. As linhas
 * do pedido só chegam com o carrinho: o cartão reserva uma, com o nome numa linha.
 * Preso como o resumo, mas corta em vez de rolar (uma área de rolagem sem controle
 * vira parada do Tab).
 */
function SummarySkeleton() {
  return (
    <div className="min-w-0 rounded-cartao border border-borda-padrao bg-superficie-cartao lg:sticky lg:top-5 lg:overflow-hidden lg:p-5.5 lg:shadow-cartao">
      <div className="flex min-h-11 items-center justify-between gap-3 px-4 py-3.5 text-sm font-medio lg:hidden">
        <SkeletonCopy>{COPY.summary}</SkeletonCopy>
        <div className="flex shrink-0 items-center gap-2">
          <SkeletonText className="font-display text-lg leading-titulo" bar="h-4 w-20" />
          <span className="size-4" />
        </div>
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
          <div className="mt-0.5 border-t border-borda-padrao pt-3">
            <SkeletonText className="font-display text-2xl leading-titulo" bar="h-5 w-full" />
          </div>
          <div className="min-h-[calc(3lh+--spacing(2))]" />
        </div>
      </div>
    </div>
  )
}

/** O fim do formulário falso: "Voltar ao carrinho", o botão de envio (`Button` `lg`) e a nota. */
function SkeletonActions() {
  return (
    <div>
      <div className="flex flex-col-reverse items-stretch gap-4 sm:flex-row sm:items-center sm:justify-between">
        <SkeletonText className="min-h-11 justify-center text-sm" bar="h-3 w-36" />
        <span className="esqueleto flex min-h-12 items-center justify-center gap-2 rounded-controle border border-transparent px-6 py-2.5 font-texto text-lg leading-compacta font-semiforte">
          <span className="invisible">{COPY.submit}</span>
          <span className="size-4 shrink-0" />
        </span>
      </div>
      <SkeletonText className="mt-2.5 justify-center text-xs sm:justify-end" bar="h-2.5 w-56" />
    </div>
  )
}

/**
 * Esqueleto enquanto a guarda confere o carrinho e o estado do checkout (spec
 * "Carregando"; docs/design.md Componentes 13): a mesma grade, o resumo, os 3
 * cartões e o fim do formulário, com as caixas e os textos da tela pronta sem
 * endereço (o endereço nasce só com o CEP): o rodapé não sai do lugar quando ela
 * chega. Anuncia "Carregando…" uma vez; os blocos ficam ocultos do leitor.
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
          <SkeletonCard intro={COPY.identification}>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <SkeletonField className="sm:col-span-2" />
              <SkeletonField className="sm:col-span-2" />
              <SkeletonField hint={COPY.phoneHint} />
              <SkeletonField hint={COPY.cpfHint} />
            </div>
          </SkeletonCard>
          <SkeletonCard intro={COPY.address}>
            {/* o CEP grande e, na linha de baixo (quebra como a real), a dica e "Não sei meu CEP" (alvo de 44 px) */}
            <div className="mb-4.5 flex max-w-80 flex-col gap-1">
              <SkeletonField control="h-13" />
              <div className="flex flex-wrap items-center gap-x-1.5 text-xs">
                <SkeletonCopy>{COPY.cepHint}</SkeletonCopy>
                <span className="flex min-h-11 items-center">
                  <SkeletonCopy>{COPY.cepSearch}</SkeletonCopy>
                </span>
              </div>
            </div>
          </SkeletonCard>
          <SkeletonCard intro={COPY.shipping}>
            <div className="py-1">
              <SkeletonCopy className="text-sm text-pretty">{COPY.shippingWait}</SkeletonCopy>
            </div>
          </SkeletonCard>
          <SkeletonActions />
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
 *   ele volta sozinho, sem ação do cliente (WCAG 4.1.3). Durante a consulta
 *   (`onQuotingChange`) o Total sem frete é só de passagem e não é anunciado: o
 *   resumo fala o Total final, quando ela responde. A 1ª cotação do CEP salvo
 *   roda logo depois do esqueleto, que já disse "Carregando…": até o `onRestored`
 *   o formulário não repete o anúncio (`loadingAnnounced`); as cotações seguintes
 *   são do cliente e anunciam.
 */
export function DeliveryStep() {
  const { status, lines } = useCheckoutGuard('entrega')
  const [shipping, setShipping] = useState<Shipping>(null)
  const [restored, markRestored] = useReducer(() => true, false)
  const [quoting, setQuoting] = useState(false)

  return (
    <>
      <CheckoutSteps current="entrega" />
      <div className={CONTAINER}>
        <h1 className="sr-only">Entrega</h1>
        {status === 'checking' ? <DeliverySkeleton /> : null}
        {status === 'error' ? <CartLoadError /> : null}
        {status === 'ready' ? (
          <div className={GRID}>
            {/* A entrada do resumo, depois dos 3 cartões, só a partir de `lg`: abaixo dele a
                linha do resumo fica no topo, parada (a `.m-summary` do protótipo não anima). */}
            <div className={cn(SUMMARY_CELL, 'lg:entrada-3')}>
              <CheckoutSummary
                lines={lines}
                shipping={shipping}
                method={null}
                ready={restored}
                quoting={quoting}
              />
            </div>
            <div className={FORM_CELL}>
              <DeliveryForm
                lines={lines}
                onShippingChange={setShipping}
                onQuotingChange={setQuoting}
                onRestored={markRestored}
                // Até o `onRestored`, a espera é a da abertura, que o esqueleto já anunciou.
                loadingAnnounced={!restored}
              />
            </div>
          </div>
        ) : null}
      </div>
    </>
  )
}
