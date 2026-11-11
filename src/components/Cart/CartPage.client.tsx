'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

import { focusLost } from '@/components/catalog/resultsTitle'
import { Chip } from '@/components/store/Chip'
import { EmptyState } from '@/components/store/EmptyState'
import { Button } from '@/components/ui/button'
import { focusInToast, toast } from '@/components/ui/sonner'
import { toCartLines, cartSummary, type CartLineData } from '@/lib/cart/lines'
import { stockKeyOf } from '@/lib/cart/rules'
import type { Cart } from '@/payload-types'

import { CartLine, focusCartLineName } from './CartLine'
import { CartSummary, SUMMARY_CLASS } from './CartSummary'
import { useCartActions } from './useCartActions'
import { useCartState } from './useCartState'

/** Quanto tempo o "Desfazer" fica na tela (o toast da loja para o tempo com o mouse ou o foco nele). */
const UNDO_MS = 8_000

/**
 * Lugar de uma linha na tela. O "Desfazer" devolve o item numa linha nova, com
 * outro id e no fim do carrinho do plugin; a chave de estoque (`stockKeyOf`) é
 * a mesma. Linha que o navegador não lê e sem produto (apagado de vez) não tem
 * chave: fica com o id dela.
 */
type Slot = { lineId: string; key: string }

const keyOf = (line: CartLineData): string =>
  line.productId === null
    ? line.id
    : stockKeyOf({ product: line.productId, variant: line.variantId })

/**
 * A ordem da tela. Cada lugar guarda a linha que está nele; o da linha que saiu
 * fica vago e é ocupado pela primeira linha nova com a mesma chave (o item que
 * volta pelo "Desfazer" volta ao lugar antigo; linhas repetidas da mesma chave
 * seguem a ordem do plugin entre si). Linha nova sem lugar vago da chave dela
 * vai para o fim. Devolve também os lugares atualizados.
 */
function placeLines(lines: CartLineData[], slots: Slot[]) {
  const byId = new Map(lines.map((line) => [line.id, line]))
  const fresh = lines.filter((line) => !slots.some((slot) => slot.lineId === line.id))
  const shown: CartLineData[] = []
  const nextSlots: Slot[] = []
  for (const slot of slots) {
    let line = byId.get(slot.lineId)
    if (!line) {
      const returning = fresh.findIndex((candidate) => keyOf(candidate) === slot.key)
      if (returning >= 0) line = fresh.splice(returning, 1)[0]
    }
    if (line) shown.push(line)
    nextSlots.push(line ? { lineId: line.id, key: slot.key } : slot)
  }
  for (const line of fresh) {
    shown.push(line)
    nextSlots.push({ lineId: line.id, key: keyOf(line) })
  }
  return { shown, slots: nextSlots }
}

const sameSlots = (a: Slot[], b: Slot[]) =>
  a.length === b.length &&
  a.every((slot, index) => slot.lineId === b[index]?.lineId && slot.key === b[index]?.key)

const countLabel = (count: number) => (count === 1 ? '1 item' : `${count} itens`)

type CategoryLink = { title: string; href: string }

/** Carrinho vazio (`.cart-empty` de carrinho.html): o próximo passo são as categorias. */
function EmptyCart({ categories }: { categories: CategoryLink[] }) {
  return (
    <EmptyState
      title="Seu carrinho está vazio"
      action={
        <ul className="flex max-w-140 flex-wrap justify-center gap-2">
          {categories.map(({ title, href }) => (
            <li key={href}>
              <Chip asChild>
                <Link href={href}>{title}</Link>
              </Chip>
            </li>
          ))}
        </ul>
      }
    >
      Comece pelo que o seu congá pede — firmas, guias, velas e tudo para as suas oferendas.
    </EmptyState>
  )
}

/**
 * A grade da página: a lista e o resumo do pedido (embaixo no celular; coluna ao
 * lado a partir de `lg`). O esqueleto usa a mesma grade e as mesmas caixas da
 * lista e do resumo: nada muda de lugar quando o carrinho chega.
 */
const COLUMNS_CLASS = 'grid items-start gap-8 lg:grid-cols-[1fr_22.5rem]'
const LIST_CLASS =
  'min-w-0 overflow-hidden rounded-cartao border border-borda-padrao bg-superficie-cartao'

/** Uma linha falsa com as caixas da `CartLine` da página (foto de 68/84 px, textos, quantidade). */
function SkeletonLine() {
  return (
    <li className="grid grid-cols-[4.25rem_1fr] gap-4 border-b border-borda-padrao p-3.5 last:border-b-0 md:grid-cols-[5.25rem_1fr_auto] md:p-4.5">
      <div className="esqueleto aspect-square rounded-controle" />
      <div className="flex flex-col gap-2 py-0.5">
        <span className="esqueleto h-2.5 w-16 rounded-miudo" />
        <span className="esqueleto h-4 w-3/4 rounded-miudo" />
        <span className="esqueleto h-3 w-1/2 rounded-miudo" />
      </div>
      <div className="col-span-2 flex justify-between gap-3 md:col-span-1 md:flex-col md:items-end">
        <span className="esqueleto h-4 w-20 rounded-miudo" />
        <span className="esqueleto h-11 w-30 rounded-controle" />
      </div>
    </li>
  )
}

/** Um resumo falso com as caixas do `CartSummary` (título, valores, botão dourado só a partir de `lg`). */
function SkeletonSummary() {
  return (
    <div aria-hidden className={SUMMARY_CLASS}>
      <span className="esqueleto mb-3.5 block h-6 w-40 rounded-miudo" />
      <div className="grid gap-3 border-t border-borda-padrao pt-3.5">
        <span className="esqueleto h-4 w-full rounded-miudo" />
        <span className="esqueleto h-4 w-3/5 rounded-miudo" />
        <span className="esqueleto h-7 w-full rounded-miudo" />
      </div>
      <span className="esqueleto mt-4 block h-12 rounded-controle max-lg:hidden" />
      <span className="esqueleto mx-auto mt-4 block h-4 w-36 rounded-miudo" />
    </div>
  )
}

/**
 * Esqueleto enquanto o carrinho salvo chega (spec "Carregando"; docs/design.md
 * Estados 13): anuncia "Carregando…" uma vez (a região nasce vazia e o texto
 * entra depois de montar; sem `aria-busy`, que cala o anúncio) e os blocos ficam
 * ocultos do leitor.
 */
function CartSkeleton() {
  const [announced, setAnnounced] = useState('')
  useEffect(() => {
    const id = setTimeout(() => setAnnounced('Carregando…'), 0)
    return () => clearTimeout(id)
  }, [])
  return (
    <div data-slot="cart-skeleton">
      <span role="status" className="sr-only">
        {announced}
      </span>
      <div className={COLUMNS_CLASS}>
        <ul aria-hidden className={LIST_CLASS}>
          <SkeletonLine />
          <SkeletonLine />
        </ul>
        <SkeletonSummary />
      </div>
    </div>
  )
}

/**
 * A página do carrinho (carrinho.html): título com a contagem, e o carrinho pelo
 * estado (`useCartState`): esqueleto, vazio, erro ou as linhas. Sem JavaScript
 * não há carrinho (ele fica no navegador): o aviso do `<noscript>` toma o lugar
 * do esqueleto.
 *
 * Remover mostra o aviso com "Desfazer" (devolve o item com a mesma quantidade,
 * no mesmo lugar: `placeLines`; se o servidor recusar, o `add` já avisa) e leva
 * o foco ao nome da próxima linha, senão da anterior, senão ao h1.
 */
export function CartPage({ categories }: { categories: CategoryLink[] }) {
  const cart = useCart().cart as Cart | undefined
  const { state } = useCartState()
  const actions = useCartActions()
  const [slots, setSlots] = useState<Slot[]>([])
  const headingRef = useRef<HTMLHeadingElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  const lines = toCartLines(cart, actions.stock)
  const placed = placeLines(lines, slots)
  // Ajuste no próprio desenho (padrão do React para guardar algo do desenho anterior).
  if (!sameSlots(placed.slots, slots)) setSlots(placed.slots)
  const { count, subtotalCents, canCheckout } = cartSummary(placed.shown)

  // As linhas da última tela, para o "Desfazer" achar o item devolvido.
  const shownRef = useRef<CartLineData[]>([])
  useEffect(() => {
    shownRef.current = placed.shown
  })

  /** O nome da linha na posição `index` da tela (o `<li>` dela). */
  const nameAt = (index: number) =>
    listRef.current?.children[index]?.querySelector<HTMLElement>('[data-cart-line-name]')

  const undo = async (line: CartLineData & { productId: number }) => {
    const ok = await actions.add(
      { product: line.productId, variant: line.variantId },
      { quantity: line.quantity, quiet: true },
    )
    // O "Desfazer" some com o aviso (já sumiu, ou ainda tem o foco e some em
    // seguida): sem foco, o leitor de tela perde o lugar.
    if (!ok || !(focusLost() || focusInToast())) return
    const name = nameAt(shownRef.current.findIndex((shown) => keyOf(shown) === keyOf(line)))
    if (name) focusCartLineName(name)
  }

  const onRemoved = (line: CartLineData, index: number) => {
    const { productId } = line
    toast.success(
      'Item removido do carrinho.',
      // Produto apagado de vez: não há o que devolver.
      productId === null
        ? {}
        : {
            action: { label: 'Desfazer', onClick: () => void undo({ ...line, productId }) },
            duration: UNDO_MS,
          },
    )
    // A linha já saiu da tela: a próxima ocupa o índice dela.
    const name = nameAt(index) ?? nameAt(index - 1)
    if (name) focusCartLineName(name)
    else headingRef.current?.focus()
  }

  return (
    <>
      <div className="mb-5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="font-display text-2xl font-semiforte leading-titulo text-texto-primario md:text-3xl"
        >
          Seu carrinho
        </h1>
        <p aria-live="polite" className="text-sm text-texto-secundario">
          {state === 'ready' && count > 0 ? countLabel(count) : null}
        </p>
      </div>

      <noscript>
        <p className="rounded-cartao bg-superficie-elevada px-6 py-10 text-center text-base text-texto-secundario">
          Ative o JavaScript para ver o seu carrinho.
        </p>
      </noscript>

      <div className="noscript:hidden">
        {state === 'loading' ? <CartSkeleton /> : null}
        {state === 'empty' ? <EmptyCart categories={categories} /> : null}
        {state === 'error' ? (
          <EmptyState
            icon="alert"
            title="Não foi possível carregar o seu carrinho."
            action={
              // Recarregar é o único jeito de buscar de novo o carrinho do convidado.
              <Button variant="primary" size="md" onClick={() => location.reload()}>
                Tentar de novo
              </Button>
            }
          />
        ) : null}
        {state === 'ready' ? (
          <div className={COLUMNS_CLASS}>
            <ul ref={listRef} aria-label="Itens do carrinho" className={LIST_CLASS}>
              {placed.shown.map((line, index) => (
                <CartLine
                  key={line.id}
                  line={line}
                  index={index}
                  actions={actions}
                  onRemoved={onRemoved}
                />
              ))}
            </ul>
            <CartSummary subtotalCents={subtotalCents} canCheckout={canCheckout} />
          </div>
        ) : null}
      </div>
    </>
  )
}
