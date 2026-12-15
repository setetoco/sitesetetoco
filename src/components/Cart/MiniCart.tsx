'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import * as React from 'react'

import { actionButton } from '@/components/Header/styles'
import { EmptyState } from '@/components/store/EmptyState'
import { Price } from '@/components/store/Price'
import { LoadingAnnouncer } from '@/components/store/Skeleton'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { cartCount, cartSummary, itemsLabel, toCartLines } from '@/lib/cart/lines'
import { formatCount } from '@/lib/locale'
import type { Cart } from '@/payload-types'
import { cn } from '@/utilities/cn'
import { useHydrated } from '@/utilities/useHydrated'

import { CartLine } from './CartLine'
import { CartLoadError } from './CartLoadError'
import { addButtonOf, ITEM_ADDED, useItemAdded } from './itemAdded'
import { CheckoutButton, CheckoutLockedReason, SubtotalAnnouncer } from './CartSummary'
import { usePurchasedCartLeaving } from './PurchasedCartWatch'
import { useCartActions } from './useCartActions'
import { useCartRemoval } from './useCartRemoval'

/** A página do carrinho. */
const CART_PATH = '/carrinho'

/** Atraso para fechar ao tirar o mouse (hover intent do protótipo). */
const HOVER_CLOSE_MS = 220
/** Aberto por um item adicionado: fecha sozinho depois disto, se o cliente não está nele. */
export const ADDED_CLOSE_MS = 5000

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
 * O painel enquanto o carrinho salvo chega (spec "Carregando"; docs/04-frontend/telas/cabecalho-e-rodape.md,
 * Cabeçalho e rodapé 5): nunca "vazio". Anuncia "Carregando…" uma vez (`LoadingAnnouncer`:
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
 * erro se não chegar, e só então "vazio" ou as linhas.
 */
function MiniCartToggle({
  count,
  icon,
  buttonRef,
}: {
  /** A contagem do ícone (o nome do botão a cita quando o carrinho já chegou). */
  count: number
  icon: React.ReactNode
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
  // O carrinho já comprado que segue à vista (nas páginas com formulário o vigia espera a
  // próxima página): trava como o resumo do `/carrinho` (`CartSummary` `purchased`).
  const purchased = Boolean(cart?.purchasedAt)
  const free = canCheckout && !purchased
  const [open, setOpen] = React.useState(false)
  const openedByHover = React.useRef(false)
  const closeTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const panelId = React.useId()
  const titleId = React.useId()
  const reasonId = React.useId()

  const close = React.useCallback(() => {
    clearTimeout(closeTimer.current)
    openedByHover.current = false
    // O painel fechado é `hidden`: o foco que estava nele cairia no `<body>`.
    if (panelRef.current?.contains(document.activeElement)) buttonRef.current?.focus()
    setOpen(false)
  }, [buttonRef])

  /** Aberto por um item adicionado: fecha em 5 s, se o mouse ou o foco não estão nele. */
  const closeAfterAdded = React.useCallback(() => {
    clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => {
      const wrap = wrapRef.current
      if (wrap?.matches(':hover') || wrap?.contains(document.activeElement)) return
      close()
    }, ADDED_CLOSE_MS)
  }, [close])

  React.useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    // Clique ou foco fora (o Tab depois de adicionar: o painel aberto pela adição não
    // tinha o foco, então o `onBlur` não o fecha) — o painel não cobre o que vem.
    // Exceção: o clique (ou toque) em outro "Adicionar" e o foco que ele leva ao
    // botão; a adição renova o painel, que senão fecharia e reabriria (piscava).
    // Enquanto o dedo ou o mouse está nele, o prazo para; recomeça no `click` (o
    // antigo não fecha no meio da adição; se ela falhar, o painel fecha no novo).
    // Sem clique, é um toque fora: o toque que vira rolagem (o navegador manda
    // `pointercancel`) ou soltar fora do botão fecha na hora. A marca vale até o
    // `click` (o foco vem antes; no Safari ele não vem): o Tab até o botão,
    // depois, fecha como em qualquer ponto da página. Botão direito ou do meio e o
    // Ctrl + clique do Mac (menu, sem `click`) não adicionam: fecham como fora.
    let pressedAdd: Element | null = null
    const outside = (event: Event) => !wrapRef.current?.contains(event.target as Node)
    const onPointerDown = (event: Event) => {
      pressedAdd = (event as MouseEvent).button > 0 ? null : addButtonOf(event.target)
      if (pressedAdd) clearTimeout(closeTimer.current)
      else if (outside(event)) close()
    }
    const giveUp = () => {
      pressedAdd = null
      close()
    }
    const onPointerCancel = () => {
      if (pressedAdd) giveUp()
    }
    const onContextMenu = onPointerCancel
    const onPointerUp = (event: Event) => {
      if (pressedAdd && !pressedAdd.contains(event.target as Node)) giveUp()
    }
    const onFocusIn = (event: Event) => {
      if (pressedAdd && pressedAdd === event.target) return
      pressedAdd = null
      if (outside(event)) close()
    }
    const onClick = (event: Event) => {
      if (pressedAdd?.contains(event.target as Node)) closeAfterAdded()
      pressedAdd = null
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('pointercancel', onPointerCancel)
    document.addEventListener('contextmenu', onContextMenu)
    document.addEventListener('pointerup', onPointerUp)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('click', onClick)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('pointercancel', onPointerCancel)
      document.removeEventListener('contextmenu', onContextMenu)
      document.removeEventListener('pointerup', onPointerUp)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('click', onClick)
    }
  }, [open, close, closeAfterAdded])

  React.useEffect(() => () => clearTimeout(closeTimer.current), [])

  // Item adicionado (card, página do produto): o painel abre perto do carrinho,
  // sem tirar o foco do botão que adicionou, e fecha sozinho em 5 s, como o
  // aberto pelo mouse (o clique no botão do carrinho o fixa); com o mouse ou o
  // foco nele, fica. O leitor de tela ouve o aviso numa região que já existe (a
  // que nasce com o texto não é anunciada); limpa antes de escrever, para o
  // mesmo aviso de novo também ser dito.
  const [added, setAdded] = React.useState('')
  const addedTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useItemAdded(() => {
    clearTimeout(closeTimer.current)
    openedByHover.current = true
    setOpen(true)
    setAdded('')
    clearTimeout(addedTimer.current)
    // O aviso tem prazo próprio: o mouse no carrinho cancela o fechamento, não a limpeza.
    addedTimer.current = setTimeout(() => {
      setAdded(ITEM_ADDED)
      addedTimer.current = setTimeout(() => setAdded(''), ADDED_CLOSE_MS)
    }, 50)
    closeAfterAdded()
  })
  React.useEffect(() => () => clearTimeout(addedTimer.current), [])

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
      <p data-slot="item-added" role="status" className="sr-only">
        {added}
      </p>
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
          clearTimeout(closeTimer.current)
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
          // Só com o painel aberto, como o esqueleto: o aviso é dito quando o painel abre (a
          // região viva que aparece já com o texto não é anunciada).
          open ? (
            <CartLoadError as="h3" className="px-4 py-6" />
          ) : null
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
            {free ? null : (
              <CheckoutLockedReason
                id={reasonId}
                purchased={purchased}
                className="mb-3 text-sm text-texto-primario"
              />
            )}
            <CheckoutButton
              canCheckout={free}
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
export function MiniCart() {
  const { cart, isLoading } = useCart()
  // O carrinho já comprado, saindo do navegador (`PurchasedCartWatch`): a contagem não é a dele.
  const leaving = usePurchasedCartLeaving()
  const count = leaving ? 0 : cartCount(cart as Cart | undefined)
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
        <MiniCartToggle count={count} icon={icon} buttonRef={buttonRef} />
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
