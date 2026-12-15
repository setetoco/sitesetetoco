import { SkeletonText } from '@/components/store/Skeleton'
import { itemsLabel } from '@/lib/cart/lines'
import { cn } from '@/utilities/cn'

import { NOTES_RESERVE } from './summaryReserve'

/**
 * As caixas comuns às telas do checkout (Entrega e Pagamento): o contêiner, a grade
 * tarefa + resumo, o cartão e os pedaços do esqueleto que as duas usam iguais.
 */

/**
 * O `main#conteudo` de checkout-entrega.html (1080 px; 10/14/56 px no celular,
 * 14/20/72 px a partir de `sm`): o `<main>` é o da moldura (`StoreChrome`).
 */
export const CONTAINER =
  'mx-auto w-full max-w-estreito px-3.5 pt-2.5 pb-14 sm:px-5 sm:pt-3.5 sm:pb-18'

/**
 * Para a tela curta (o Pagamento), junto do `CONTAINER`: a partir de `lg`, onde o
 * resumo do pedido fica ao lado e pode ser o mais alto, a altura mínima é a da janela
 * menos o cabeçalho do checkout (`h-16`) e as etapas (`pt-3.5` e o alvo `min-h-11`).
 * O rodapé começa abaixo da 1ª tela: o que o resumo crescer quando o carrinho chega
 * (o esqueleto só reserva uma linha do pedido) não move nada à vista. Por isso o
 * Pagamento sempre rola um pouco a partir de `lg` (até o rodapé): é o desenho.
 * A conta repete as medidas do `CheckoutHeader` e do `CheckoutSteps`: se uma mudar sem
 * a conta, o e2e do Pagamento "o rodapé começa na dobra" reprova. Sem JavaScript nada
 * chega (só o aviso): sem altura mínima, o rodapé fica logo abaixo.
 */
export const FOOTER_BELOW_FOLD =
  'lg:min-h-[calc(100dvh_-_--spacing(16)_-_--spacing(3.5)_-_--spacing(11))] noscript:lg:min-h-0'

/**
 * O teto do resumo do pedido a partir de `lg`, preso 20 px abaixo do topo: a janela
 * menos 20 px em cima e embaixo. O resumo pronto rola por dentro; o esqueleto corta.
 */
export const SUMMARY_MAX_HEIGHT = 'lg:max-h-[calc(100dvh_-_--spacing(10))]'

/**
 * A `.ck-grid`: 1 coluna abaixo de `lg`, com o resumo acima do formulário (o
 * `.m-summary` do protótipo, 16 px antes do 1º cartão); a partir de `lg`, a
 * tarefa e o resumo lado a lado (`grid-cols-tarefa-resumo`, como o carrinho),
 * o resumo na 2ª coluna pela posição na grade. O resumo vem antes no DOM
 * também no computador: o Tab passa por ele (curto) e depois pelo formulário.
 * A célula do resumo estica até a altura da linha: é nela que o cartão fica
 * preso ao rolar (`sticky` do `CheckoutSummary`).
 */
export const GRID = 'grid items-start gap-4 lg:grid-cols-tarefa-resumo lg:gap-8'
export const SUMMARY_CELL = 'min-w-0 lg:col-start-2 lg:row-start-1 lg:self-stretch'
export const FORM_CELL = 'min-w-0 lg:col-start-1 lg:row-start-1'

/** A caixa dos cartões da tarefa (o `Card` do `DeliveryForm`, o cartão da forma de pagamento). */
export const CARD =
  'rounded-cartao border border-borda-padrao bg-superficie-cartao p-5 shadow-cartao sm:p-6.5'

/**
 * Um texto falso que quebra como o real: o texto da tela pronta, invisível debaixo do
 * brilho, ocupa as mesmas linhas em qualquer largura (o padrão da dica do `ShippingOptions`).
 * O brilho é mais baixo que a linha: lê-se como texto, não como campo.
 */
export function SkeletonCopy({ className, children }: { className?: string; children: string }) {
  return (
    <span className={cn('relative block w-fit', className)}>
      <span className="invisible">{children}</span>
      <span className="esqueleto absolute inset-x-0 inset-y-1 rounded-miudo" />
    </span>
  )
}

/**
 * O resumo falso com as caixas do `CheckoutSummary`: abaixo de `lg`, a linha do
 * botão que abre o painel (o rótulo, o Total e a seta); a partir dele, o cartão com
 * o título, uma linha do pedido, os valores, o Total e a reserva das notas. As linhas
 * do pedido só chegam com o carrinho: o cartão reserva uma, com o nome numa linha,
 * e o rótulo do botão reserva a largura de "(1 item)" (texto invisível, só a barra:
 * com "N itens" ela muda uma letra de largura, sem mexer na altura nem no Total ao lado).
 * Preso como o resumo e com o mesmo teto (`SUMMARY_MAX_HEIGHT`: em tela baixa o cartão
 * não encolhe quando o carrinho chega), mas corta em vez de rolar (uma área de rolagem
 * sem controle vira parada do Tab).
 */
export function SummarySkeleton() {
  return (
    <div
      data-slot="summary-skeleton"
      className={cn(
        'min-w-0 rounded-cartao border border-borda-padrao bg-superficie-cartao lg:sticky lg:top-5 lg:overflow-hidden lg:p-5.5 lg:shadow-cartao',
        SUMMARY_MAX_HEIGHT,
      )}
    >
      <div className="flex min-h-11 items-center justify-between gap-3 px-4 py-3.5 text-sm font-medio lg:hidden">
        <SkeletonCopy>{`Resumo do pedido (${itemsLabel(1)})`}</SkeletonCopy>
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
          {/* a reserva do resumo pronto sem forma (Pix e parcelas) */}
          <div data-slot="summary-skeleton-notes" className={NOTES_RESERVE.other} />
        </div>
      </div>
    </div>
  )
}
