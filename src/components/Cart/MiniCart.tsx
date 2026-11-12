'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import * as React from 'react'

import { actionButton } from '@/components/Header/styles'
import { EmptyState } from '@/components/store/EmptyState'
import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Price } from '@/components/store/Price'
import { LoadingAnnouncer } from '@/components/store/Skeleton'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { cartCount, cartSummary, itemsLabel, toCartLines } from '@/lib/cart/lines'
import { envOf, isExampleOnlyVisible } from '@/lib/example'
import { formatCount } from '@/lib/locale'
import type { Cart } from '@/payload-types'
import { cn } from '@/utilities/cn'
import { useHydrated } from '@/utilities/useHydrated'

import { CartLine } from './CartLine'
import { CartLoadError } from './CartLoadError'
import { CheckoutButton, CheckoutLockedReason, SubtotalAnnouncer } from './CartSummary'
import { useCartActions } from './useCartActions'
import { useCartRemoval } from './useCartRemoval'

/** A página do carrinho. */
const CART_PATH = '/carrinho'

/** Frete grátis de exemplo (o R$ 199 do protótipo). Frete real é da etapa 10. */
const EXAMPLE_FREE_SHIPPING_CENTS = 19_900

/** Atraso para fechar ao tirar o mouse (hover intent do protótipo). */
const HOVER_CLOSE_MS = 220

/**
 * O painel nunca passa da tela: mede no máximo o que sobra abaixo da barra de
 * avisos (ela rola com a página; à vista é o pior caso) e da linha principal do
 * cabeçalho, menos 16 px (os 2 px que o painel desce abaixo da linha no celular
 * e um respiro no pé da tela). Carrinho mais alto que isso (muitos itens, tela
 * baixa, zoom) rola por dentro, com as linhas e os dois links: sem isso o fim
 * do painel ficava fora da tela, e a página não rola até ele (o cabeçalho é
 * preso). O respiro de 18 px (`p-4.5`) e o `scroll-padding` de 8 px deixam o
 * anel de foco (4 px para fora) inteiro quando o foco entra num controle meio
 * escondido, como no resumo preso da página (`CartSummary`).
 */
const FITS_SCREEN =
  'max-h-[calc(100dvh_-_var(--spacing-altura-avisos)_-_var(--spacing-altura-cabecalho-movel)_-_--spacing(4))] overflow-y-auto scroll-py-2 lg:max-h-[calc(100dvh_-_var(--spacing-altura-avisos)_-_var(--spacing-altura-cabecalho)_-_--spacing(4))]'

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

/** Ícone do carrinho com a contagem (`.cart-badge`), que pulsa quando a pessoa adiciona. */
function CartIcon({
  count,
  pulse,
  onPulseEnd,
}: {
  count: number
  pulse: boolean
  onPulseEnd: () => void
}) {
  return (
    <>
      <Icon name="cart" size="md" />
      {count > 0 ? (
        <span
          aria-hidden
          onAnimationEnd={onPulseEnd}
          className={cn(
            'absolute top-0.75 right-1.25 grid h-4.5 min-w-4.5 place-items-center rounded-pill bg-destaque-marca px-1.25 text-xs font-semiforte leading-compacta text-texto-sobre-destaque',
            pulse && 'pulso-contador',
          )}
        >
          {formatCount(count)}
        </span>
      ) : null}
    </>
  )
}

/**
 * O painel enquanto o carrinho salvo chega (spec "Carregando"; docs/design.md
 * Estados 13): nunca "vazio". Anuncia "Carregando…" uma vez (`LoadingAnnouncer`:
 * a região nasce vazia e o texto entra depois de montar; por isso só é montado
 * com o painel aberto) e os blocos, com as caixas da `CartLine compact`, ficam
 * ocultos do leitor.
 */
function MiniCartSkeleton() {
  return (
    <div data-slot="mini-cart-skeleton">
      <LoadingAnnouncer />
      <ul aria-hidden>
        {[0, 1].map((line) => (
          <li
            key={line}
            className="grid grid-cols-[3.25rem_1fr] gap-3 border-t border-borda-padrao py-3"
          >
            <div className="esqueleto aspect-square rounded-controle" />
            <div className="flex flex-col gap-2 py-0.5">
              <span className="esqueleto h-3.5 w-3/4 rounded-miudo" />
              <span className="esqueleto h-3 w-1/2 rounded-miudo" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * O botão que abre o painel e o painel (`#cartWrap` e `.minicart` de
 * home.html). Abre no clique (e no toque) e, com mouse, ao passar por cima;
 * fecha com Esc, clique fora, foco saindo, o mouse saindo (se abriu por ele) ou
 * um link do painel (a navegação não desmonta o cabeçalho). Ao fechar, o foco
 * que estava no painel volta ao botão (`close`). O título fica dentro do
 * painel, que só existe aberto (fora da ordem de títulos da página).
 *
 * As linhas, o subtotal, a trava do "Finalizar compra" e o remover com
 * "Desfazer" são os da página `/carrinho` (`CartLine compact`, `cartSummary`,
 * `CheckoutButton`, `useCartRemoval`), e o estado do carrinho também (o
 * `state` do `useCartActions`): esqueleto enquanto o salvo chega, o aviso de
 * erro se não chegar, e só então "vazio" ou as linhas. A barra de frete grátis
 * é exemplo (só no desenvolvimento) até a etapa 10.
 */
function MiniCartToggle({
  count,
  icon,
  isProduction,
  buttonRef,
}: {
  /** A contagem do ícone (o nome do botão a cita quando o carrinho já chegou). */
  count: number
  icon: React.ReactNode
  isProduction: boolean
  /** O botão do carrinho (o `MiniCart` leva o foco a ele quando o link vira o botão). */
  buttonRef: React.RefObject<HTMLButtonElement | null>
}) {
  const cart = useCart().cart as Cart | undefined
  const actions = useCartActions()
  const wrapRef = React.useRef<HTMLDivElement>(null)
  const panelRef = React.useRef<HTMLDivElement>(null)
  // "Desfazer" com o painel já fechado: o foco vai ao botão do carrinho.
  const { shown, listRef, headingRef, onRemoved } = useCartRemoval(
    toCartLines(cart, actions.stock),
    actions,
    buttonRef,
  )
  const { subtotalCents, canCheckout } = cartSummary(shown)
  const [open, setOpen] = React.useState(false)
  const openedByHover = React.useRef(false)
  const closeTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const panelId = React.useId()
  const titleId = React.useId()
  const reasonId = React.useId()
  const showExample = isExampleOnlyVisible(envOf(isProduction))

  const close = React.useCallback(() => {
    clearTimeout(closeTimer.current)
    openedByHover.current = false
    // O painel fechado é `hidden`: o foco que estava nele cairia no `<body>`.
    if (panelRef.current?.contains(document.activeElement)) buttonRef.current?.focus()
    setOpen(false)
  }, [buttonRef])

  React.useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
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
        // Enquanto o carrinho salvo chega, ou se não chegou, a contagem não é a dele (seria "0 itens").
        aria-label={
          actions.state === 'loading' || actions.state === 'error'
            ? 'Carrinho'
            : `Carrinho, ${itemsLabel(count)}`
        }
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
        {icon}
      </Button>

      {/* Um link do painel navega sem desmontar o cabeçalho: o painel fecha junto (o Enter num link também dispara `click`).
          Link travado (`aria-disabled`, ação em andamento) não navega (o `Button` barra o clique): o painel fica e o foco também.
          Pelo estado do link, não pelo `defaultPrevented`: o `Link` do Next também o chama em toda navegação interna. */}
      <div
        ref={panelRef}
        id={panelId}
        role="dialog"
        aria-labelledby={titleId}
        hidden={!open}
        onClick={(event) => {
          if ((event.target as Element).closest('a[href]:not([aria-disabled="true"])')) close()
        }}
        // Ilha clara dentro do cabeçalho escuro: anel de foco `foco` (foco-claro).
        className={cn(
          'foco-claro absolute top-[calc(100%+0.625rem)] -right-2 z-gaveta w-[min(92vw,21.25rem)] rounded-cartao border border-borda-padrao bg-superficie-cartao p-4.5 text-left whitespace-normal text-texto-primario shadow-sobreposto lg:right-0 lg:w-85',
          FITS_SCREEN,
        )}
      >
        {/* `tabIndex` −1: recebe o foco quando a última linha sai (`useCartRemoval`). */}
        <h2
          ref={headingRef}
          id={titleId}
          tabIndex={-1}
          className="mb-3 font-display text-base font-semiforte"
        >
          Seu carrinho
        </h2>

        {actions.state === 'loading' ? (
          open ? (
            <MiniCartSkeleton />
          ) : null
        ) : actions.state === 'error' ? (
          <CartLoadError as="h3" className="px-4 py-6" />
        ) : shown.length === 0 ? (
          <EmptyState
            as="h3"
            title="Seu carrinho está vazio"
            className="px-4 py-6"
            action={
              <Button asChild variant="primary" size="md">
                <Link href="/shop">Ver produtos</Link>
              </Button>
            }
          >
            Os produtos que você adicionar aparecem aqui.
          </EmptyState>
        ) : (
          <>
            {showExample ? <ShippingProgress subtotal={subtotalCents} /> : null}
            <ul ref={listRef} aria-label="Itens do carrinho">
              {shown.map((line, index) => (
                <CartLine
                  key={line.id}
                  line={line}
                  index={index}
                  actions={actions}
                  onRemoved={onRemoved}
                  compact
                />
              ))}
            </ul>
            <p className="flex justify-between border-t border-borda-padrao py-3 text-sm font-semiforte">
              <span>Subtotal</span>
              <Price cents={subtotalCents} />
            </p>
            <SubtotalAnnouncer subtotalCents={subtotalCents} />
            {canCheckout ? null : (
              <CheckoutLockedReason id={reasonId} className="mb-3 text-sm text-texto-primario" />
            )}
            <CheckoutButton
              canCheckout={canCheckout}
              pending={actions.pending}
              reasonId={reasonId}
              variant="primary"
              size="md"
              className="w-full"
            />
            <Button
              asChild
              variant="link"
              size="md"
              className="mt-1 w-full text-sm font-regular text-texto-secundario no-underline hover:text-texto-primario"
            >
              <Link href={CART_PATH}>Ver carrinho completo</Link>
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

type LinkFocusHandoffProps = {
  /** O carrinho é o botão do painel (`false`: é o link). */
  isButton: boolean
  link: React.RefObject<HTMLAnchorElement | null>
  button: React.RefObject<HTMLButtonElement | null>
}

/**
 * O link do carrinho vira o botão do painel (ao hidratar, ou ao sair de
 * `/carrinho`), ou o botão vira o link (ao chegar a `/carrinho`). Se o foco
 * estava no que sai (celular lento: o cliente chega no link antes de a página
 * hidratar; ou o foco ficou no botão ao navegar), o elemento em foco some e o
 * foco cairia no `<body>` sem nenhuma ação do cliente: o foco passa para o que
 * entra. Só nesse caso; o painel não abre.
 *
 * É uma classe porque só `getSnapshotBeforeUpdate` roda antes de o React tirar
 * o link ou o botão da tela, quando ainda dá para saber onde o foco estava
 * (como o `StepperFocusFallback` da `CartLine`). Fica depois do link/botão no
 * desenho: no `componentDidUpdate` a ref do que entrou já está ligada.
 */
class LinkFocusHandoff extends React.Component<LinkFocusHandoffProps> {
  getSnapshotBeforeUpdate(previous: LinkFocusHandoffProps) {
    if (previous.isButton === this.props.isButton) return false
    const leaving = previous.isButton ? this.props.button : this.props.link
    return document.activeElement === leaving.current
  }

  componentDidUpdate(_props: LinkFocusHandoffProps, _state: unknown, leavingHadFocus: boolean) {
    if (!leavingHadFocus) return
    const entering = this.props.isButton ? this.props.button : this.props.link
    entering.current?.focus()
  }

  render() {
    return null
  }
}

/**
 * Nome do link do carrinho. A contagem que o ícone mostra (só acima de zero)
 * entra no nome: o nome acessível contém o texto à vista (WCAG 2.5.3). Sem
 * JavaScript não há como ler o carrinho (fica no navegador): a contagem é zero,
 * sem número à vista nem no nome.
 */
function cartLinkLabel(count: number, onCartPage: boolean): string {
  return ['Carrinho', count > 0 && itemsLabel(count), onCartPage && 'você está nesta página']
    .filter(Boolean)
    .join(', ')
}

/**
 * Carrinho do cabeçalho: o ícone com a contagem de todas as linhas (a mesma
 * conta do título da página `/carrinho`, `cartSummary`; aqui `cartCount`, sem
 * montar as linhas, que o painel monta) e o painel.
 *
 * Melhoria progressiva: no HTML do servidor (sem JavaScript, e até a página
 * hidratar) é um link para `/carrinho`; hidratada, vira o botão do painel
 * (`MiniCartToggle`), e o foco que estava no link passa para o botão
 * (`LinkFocusHandoff`, também ao contrário). Na própria `/carrinho` fica o
 * link, com `aria-current="page"` e sem painel (a página já é o carrinho).
 */
export function MiniCart({ isProduction }: { isProduction: boolean }) {
  const { cart, isLoading } = useCart()
  const count = cartCount(cart as Cart | undefined)
  const onCartPage = usePathname() === CART_PATH
  const hydrated = useHydrated()
  const isButton = hydrated && !onCartPage
  const linkRef = React.useRef<HTMLAnchorElement>(null)
  const buttonRef = React.useRef<HTMLButtonElement>(null)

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

  const icon = <CartIcon count={count} pulse={pulse} onPulseEnd={() => setPulse(false)} />

  return (
    <>
      {isButton ? (
        <MiniCartToggle
          count={count}
          icon={icon}
          isProduction={isProduction}
          buttonRef={buttonRef}
        />
      ) : (
        <Button asChild variant="link" size="clear" className={actionButton}>
          <Link
            ref={linkRef}
            href={CART_PATH}
            aria-current={onCartPage ? 'page' : undefined}
            aria-label={cartLinkLabel(count, onCartPage)}
          >
            {icon}
          </Link>
        </Button>
      )}
      <LinkFocusHandoff isButton={isButton} link={linkRef} button={buttonRef} />
    </>
  )
}
