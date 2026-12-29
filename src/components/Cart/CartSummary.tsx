'use client'

import Link from 'next/link'
import { useId, useRef, useState, type ReactNode } from 'react'

import { keepFocusOnPress } from '@/components/store/keepFocusOnPress'
import { Price } from '@/components/store/Price'
import { SkeletonText } from '@/components/store/Skeleton'
import { ValueAnnouncer } from '@/components/store/ValueAnnouncer'
import { Button } from '@/components/ui/button'
import { useFixedBarSpace } from '@/components/ui/fixedBar'
import { Icon } from '@/components/ui/icon'
import { formatBRL } from '@/lib/locale'
import { orderTotals } from '@/lib/payment'
import { cn } from '@/utilities/cn'
import { usePrefersReducedMotion } from '@/utilities/usePrefersReducedMotion'

import { CHOOSE_AGAIN } from '@/components/Shipping/messages'

import { PURCHASED_CART } from './purchasedCart'
import type { CartShipping } from './useShippingQuote'

/**
 * Preso ao rolar a partir de `lg` (`.summary` de carrinho.html), 16 px abaixo da
 * faixa presa do cabeçalho: "Finalizar compra" fica à vista com uma lista longa.
 * Mais alto que a tela (zoom, espaçamento de texto, tela baixa), o resumo preso
 * esconderia o fim dele até o fim da lista (o motivo de a coluna de filtros do
 * catálogo não ficar presa): aqui ele nunca passa da tela e rola por dentro. O
 * respiro de 20 px (`p-5`) e a margem de rolagem de 8 px de cada controle
 * (`scroll-margin`) deixam o anel de foco (4 px para fora) inteiro quando o foco
 * entra num controle meio escondido. Margem no controle, não `scroll-padding` no
 * resumo: ela vale para as duas rolagens, a do resumo e a da página. Antes de
 * prender, a página rola sozinha e o `html` não tem folga embaixo; sem ela, o
 * "Finalizar compra" parava rente à base da tela, com o anel cortado.
 */
const STICKY =
  'lg:sticky lg:top-[calc(var(--spacing-altura-cabecalho)+var(--spacing-altura-menu-categorias)+--spacing(4))] lg:max-h-[calc(100dvh_-_var(--spacing-altura-cabecalho)_-_var(--spacing-altura-menu-categorias)_-_--spacing(8))] lg:overflow-y-auto lg:**:scroll-my-2'

/**
 * As caixas do resumo (margem, respiro e letra de cada bloco). O resumo e o
 * esqueleto dele (`CartSummarySkeleton`) usam as mesmas: os dois têm a mesma
 * altura e nada muda de lugar quando o carrinho chega.
 */
const BOX = {
  frame: cn('min-w-0 rounded-cartao border border-borda-padrao bg-superficie-cartao p-5', STICKY),
  title: 'mb-3.5 font-display text-xl font-semiforte leading-titulo text-texto-primario',
  // "Calcular entrega" (`ShippingCalculator`, a mesma margem)
  calculator: 'mb-3.5',
  values: 'grid gap-2 border-t border-borda-padrao pt-3.5 text-sm',
  total: 'mt-1 flex items-baseline justify-between gap-3 border-t border-borda-padrao pt-3',
  totalLabel: 'text-base font-semiforte',
  totalValue: 'font-display text-2xl font-semiforte leading-titulo',
  checkout: 'mt-4 w-full max-lg:hidden',
  // Discreto, como o `.keep` de carrinho.html (e o "Ver carrinho completo" do mini-carrinho).
  keepShopping:
    'mt-2 w-full text-sm font-regular text-texto-secundario no-underline hover:text-texto-primario hover:underline',
  trust: 'mt-3 flex items-center justify-center gap-1.5 text-xs text-texto-secundario',
} as const

/**
 * Por que "Finalizar compra" está travado: uma linha indisponível ou acima do
 * estoque (o pagamento recusaria o carrinho inteiro) ou, com `purchased`, o
 * carrinho já comprado (o aviso do servidor, `PURCHASED_CART`; vale mais que o
 * outro motivo: tirar itens não o destrava). O `id` liga o texto ao botão
 * (`reasonId` do `CheckoutButton`).
 */
export function CheckoutLockedReason({
  id,
  className,
  purchased = false,
  hidden = false,
}: {
  id: string
  className?: string
  purchased?: boolean
  /** Fora da tela e da leitura normal: só quem aponta para ele (`aria-describedby`) o lê. */
  hidden?: boolean
}) {
  return (
    <p id={id} className={className} hidden={hidden}>
      {purchased
        ? PURCHASED_CART
        : 'Remova os itens indisponíveis ou ajuste a quantidade para continuar.'}
    </p>
  )
}

/**
 * "Finalizar compra": dourado no resumo e na barra da página, marrom
 * (`primary`) no mini-carrinho. Travado, é um botão com `aria-disabled`
 * (focável, anunciado; o `Button` barra clique e Enter) ligado ao motivo
 * (`CheckoutLockedReason`); livre, é o link para `/checkout/entrega`. Com uma ação do
 * carrinho em andamento (`pending`), o link fica `aria-disabled` e não navega,
 * como os outros controles (focável, cursor de espera, a cor da variante:
 * carregando ≠ indisponível); é o mesmo elemento, e o foco não se perde quando
 * a ação termina. `onLockedClick`
 * roda quando o travado é ativado (na captura: o `Button` não chama o `onClick`
 * de um botão travado). `arrow`: a seta decorativa do `.cta` do resumo de
 * carrinho.html (a barra e o mini-carrinho não têm), nos dois estados (a
 * largura não muda ao destravar).
 */
export function CheckoutButton({
  canCheckout,
  pending = false,
  reasonId,
  variant,
  size,
  arrow = false,
  className,
  onLockedClick,
}: {
  canCheckout: boolean
  pending?: boolean
  reasonId: string
  variant: 'highlight' | 'primary'
  size: 'md' | 'lg'
  arrow?: boolean
  className?: string
  onLockedClick?: () => void
}) {
  const label = (
    <>
      Finalizar compra
      {arrow ? <Icon name="arrowRight" /> : null}
    </>
  )
  return canCheckout ? (
    <Button asChild pending={pending} variant={variant} size={size} className={className}>
      {/* `<a>`, não `Link`: o checkout abre numa carga nova, com a CSP rígida dele
          (`src/lib/csp.ts`; a navegação do Next mantém a política da página de antes). */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a carga nova é de propósito (CSP) */}
      <a href="/checkout/entrega">{label}</a>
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
      {label}
    </Button>
  )
}

/**
 * Anuncia o novo subtotal ao leitor de tela ("Subtotal: R$ 49,80"; spec "A
 * página `/carrinho`" 4), uma região educada por superfície (a página e o
 * painel do mini-carrinho). Só existe com o carrinho pronto e com linhas: nada
 * ao abrir nem enquanto carrega, e o carrinho vazio fala por si. Começa calada
 * e só fala quando o subtotal muda; o mesmo valor de novo não muda o texto.
 */
export function SubtotalAnnouncer({ subtotalCents }: { subtotalCents: number }) {
  return <ValueAnnouncer slot="cart-subtotal-announcer" label="Subtotal" cents={subtotalCents} />
}

const shippingKey = (shipping: CartShipping) =>
  typeof shipping === 'object' ? `${shipping.name}:${shipping.cents}` : shipping

/**
 * Anuncia a troca do total pelo frete (spec do frete, "Como funciona" 5): ao
 * escolher ou trocar a opção, "Total: R$ 84,64"; se a escolha some numa
 * recotação que ainda traz opções, "Escolha uma opção de entrega. Total: …";
 * se não sobra opção (nenhuma ou erro), só "Total: …". As opções chegarem sem
 * escolha não muda o total: quem fala é o módulo de entrega. Começa calada, e
 * segue calada quando a 1ª cotação do CEP guardado volta (`restoring`): a
 * escolha que vem do aparelho não é ação do cliente (WCAG 4.1.3).
 */
function ShippingTotalAnnouncer({
  shipping,
  totalCents,
}: {
  shipping: CartShipping
  totalCents: number
}) {
  const key = shippingKey(shipping)
  const [previous, setPrevious] = useState<{ key: string; chosen: boolean }>({
    key,
    chosen: typeof shipping === 'object',
  })
  const [message, setMessage] = useState('')
  if (key !== previous.key) {
    const chosen = typeof shipping === 'object'
    setPrevious({ key, chosen })
    const total = `Total: ${formatBRL(totalCents)}`
    setMessage(
      previous.key === 'restoring'
        ? ''
        : chosen
          ? total
          : previous.chosen
            ? shipping === 'choose'
              ? `${CHOOSE_AGAIN} ${total}`
              : total
            : '',
    )
  }
  return (
    <div data-slot="cart-total-announcer" aria-live="polite" className="sr-only">
      {message}
    </div>
  )
}

/**
 * Barra presa embaixo, abaixo de `lg` (docs/04-frontend/layout.md Layout 5: resumo sempre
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
  pending,
  reasonId,
}: {
  totalCents: number
  canCheckout: boolean
  pending: boolean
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
        pending={pending}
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
 * Resumo do pedido (spec "A página `/carrinho`" 5–6; spec do frete, Meta 2):
 * o módulo "Calcular entrega" (`calculator`, recebe o id do motivo da trava),
 * Subtotal, a linha "Entrega" ("Calcule pelo CEP" → "Escolha uma opção" → a
 * opção escolhida com o preço), Total e Pix por `orderTotals` (o frete só
 * entra escolhido; o desconto do Pix vale só nos produtos) e as parcelas sobre
 * esse Total (`Price` `installments`, que chama `installmentPlan`). Uma linha
 * indisponível ou acima do estoque trava "Finalizar compra" (`canCheckout`; o
 * pagamento recusaria o carrinho inteiro) e o resumo diz o motivo. O carrinho
 * já comprado que segue à vista (`purchased`: onde o vigia não o tira, como as páginas com
 * formulário, ou o navegador não deixou apagar as chaves) trava do mesmo jeito, com o aviso
 * "Este carrinho já foi comprado." no lugar do motivo: sem a trava, a Entrega
 * devolvia o cliente ao `/carrinho` a cada clique, sem dizer por quê. Com uma
 * ação do carrinho em andamento (`pending`), "Finalizar compra" espera por ela.
 *
 * O novo subtotal é anunciado pela região do `SubtotalAnnouncer` (a barra não
 * é uma segunda).
 *
 * Um dourado visível por vez: abaixo de `lg` o da barra presa é o único (o do
 * resumo some); a partir de `lg` a barra some e fica o do resumo. A barra fica
 * na grade da página, fora do fluxo (`fixed`): não ocupa célula.
 */
export function CartSummary({
  subtotalCents,
  canCheckout,
  purchased = false,
  pending = false,
  shipping = 'none',
  calculator,
}: {
  subtotalCents: number
  canCheckout: boolean
  purchased?: boolean
  pending?: boolean
  shipping?: CartShipping
  calculator?: (lockedReasonId: string) => ReactNode
}) {
  const headingId = useId()
  const reasonId = useId()
  const linesReasonId = useId()
  const free = canCheckout && !purchased
  // Comprado e com linha indisponível: à vista fica o aviso de comprado, mas a calculadora
  // pode estar travada pelas linhas; ela aponta para esse motivo, escondido de todos (o
  // leitor de tela só o ouve no "Calcular" travado, pela ligação).
  const hiddenLinesReason = Boolean(calculator) && purchased && !canCheckout
  const chosen = typeof shipping === 'object' ? shipping : null
  const { totalCents, pixCents } = orderTotals(subtotalCents, chosen?.cents ?? null)
  return (
    <>
      {/* O CEP do "Calcular entrega" é conferido ao sair do campo: o erro que entra ou sai
          move o que está abaixo dele. Apertar um botão ou link do resumo com o ponteiro não
          tira o foco do campo, senão "Finalizar compra" e "Continuar comprando" saíam de
          baixo do ponteiro antes de soltar e o clique se perdia (`keepFocusOnPress`). */}
      <aside
        aria-labelledby={headingId}
        className={BOX.frame}
        onMouseDownCapture={keepFocusOnPress}
      >
        <h2 id={headingId} className={BOX.title}>
          Resumo do pedido
        </h2>

        {calculator?.(hiddenLinesReason ? linesReasonId : reasonId)}
        {hiddenLinesReason ? <CheckoutLockedReason id={linesReasonId} hidden /> : null}

        <div className={BOX.values}>
          <p className="flex justify-between gap-3">
            <span className="text-texto-secundario">Subtotal</span>
            <Price cents={subtotalCents} />
          </p>
          <p className="flex justify-between gap-3">
            <span className="text-texto-secundario">Entrega</span>
            {chosen ? (
              <span className="text-right">
                {chosen.name} <Price cents={chosen.cents} />
              </span>
            ) : (
              <span className="text-right">
                {shipping === 'choose' ? 'Escolha uma opção' : 'Calcule pelo CEP'}
              </span>
            )}
          </p>
          <p className={BOX.total}>
            <span className={BOX.totalLabel}>Total</span>
            <Price cents={totalCents} className={BOX.totalValue} />
          </p>
          {chosen ? (
            <Price
              as="p"
              variant="pixTotal"
              cents={pixCents}
              className="text-right text-pretty text-texto-secundario"
            />
          ) : subtotalCents > 0 ? (
            // Nada a pagar (só linhas acima do estoque, fora do subtotal): sem "R$ 0,00 no Pix"
            // (decisão do dono, 07/12/2026).
            <Price
              as="p"
              variant="pix"
              cents={subtotalCents}
              className="text-right text-texto-secundario"
            />
          ) : null}
          {/* 2 linhas sempre: com o total ao lado (D-0054) o texto quebra na largura do
              resumo, e o esqueleto reserva as mesmas 2 */}
          <Price
            as="p"
            variant="installments"
            cents={totalCents}
            className="min-h-[2lh] text-right text-texto-secundario"
          />
        </div>

        {free ? null : (
          <CheckoutLockedReason
            id={reasonId}
            purchased={purchased}
            className="mt-4 text-sm text-texto-primario"
          />
        )}
        <CheckoutButton
          canCheckout={free}
          pending={pending}
          reasonId={reasonId}
          variant="highlight"
          size="lg"
          arrow
          className={BOX.checkout}
        />
        <Button asChild variant="link" size="md" className={BOX.keepShopping}>
          <Link href="/shop">Continuar comprando</Link>
        </Button>

        <p className={BOX.trust}>
          <Icon name="shieldCheck" />
          Pagamento seguro · Pix ou cartão
        </p>
      </aside>
      <SubtotalAnnouncer subtotalCents={subtotalCents} />
      <ShippingTotalAnnouncer shipping={shipping} totalCents={totalCents} />
      {/* Fora do bloco: a barra repete o Total e o botão, e o leitor não ouve o resumo duas vezes. */}
      <MobileBar totalCents={totalCents} canCheckout={free} pending={pending} reasonId={reasonId} />
    </>
  )
}

/**
 * O resumo enquanto o carrinho chega: os blocos do `CartSummary` destravado
 * (título, o campo "Calcular entrega" com o botão, as 5 linhas de valor,
 * "Finalizar compra" só a partir de `lg`,
 * "Continuar comprando" e a linha de confiança), cada um na caixa real (`BOX`)
 * e com a altura de uma linha da letra dela (`SkeletonText`). As alturas mínimas
 * são as do `Button` (`lg` 48 px, `md` 44 px). Decorativo para o leitor.
 */
export function CartSummarySkeleton() {
  return (
    // Preso como o resumo, mas corta em vez de rolar: uma área de rolagem sem controle vira
    // parada do Tab no Chrome, e aqui tudo é decorativo (`aria-hidden`).
    <div aria-hidden className={cn(BOX.frame, 'lg:overflow-hidden')}>
      <div className={BOX.title}>
        <SkeletonText bar="h-4 w-40" />
      </div>
      {/* o `FieldShell` do CEP: rótulo e a linha do campo de 44 px com o botão */}
      <div className={BOX.calculator}>
        <div className="flex flex-col gap-1.5">
          <span
            data-slot="skeleton-label"
            className="flex h-[1lh] items-center text-sm leading-compacta"
          >
            <span className="esqueleto h-3 w-32 rounded-miudo" />
          </span>
          <div className="flex gap-2">
            <div className="esqueleto min-h-11 flex-1 rounded-controle" />
            <div className="esqueleto min-h-11 w-24 rounded-controle" />
          </div>
        </div>
      </div>
      <div className={BOX.values}>
        <SkeletonText bar="h-3 w-full" />
        <SkeletonText bar="h-3 w-3/5" />
        <div className={BOX.total}>
          <SkeletonText className={BOX.totalLabel} bar="h-3.5 w-12" />
          <SkeletonText className={BOX.totalValue} bar="h-5 w-24" />
        </div>
        <SkeletonText className="justify-end" bar="h-3 w-3/5" />
        {/* as parcelas: 2 linhas, como no resumo pronto */}
        <div>
          <SkeletonText className="justify-end" bar="h-3 w-full" />
          <SkeletonText className="justify-end" bar="h-3 w-1/3" />
        </div>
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
