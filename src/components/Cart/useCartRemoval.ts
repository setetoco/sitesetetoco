'use client'

import { useEffect, useRef, useState } from 'react'

import { focusLost } from '@/components/catalog/resultsTitle'
import { focusInToast, toast } from '@/components/ui/sonner'
import type { CartLineData } from '@/lib/cart/lines'
import { stockKeyOf } from '@/lib/cart/rules'

import { focusCartLineName } from './CartLine'
import type { useCartActions } from './useCartActions'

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

/**
 * Remover uma linha, igual na página `/carrinho` e no mini-carrinho: o aviso
 * "Item removido do carrinho." com "Desfazer" por 8 s (devolve o item com a
 * mesma quantidade, no mesmo lugar: `placeLines`; se o servidor recusar, o
 * `add` já avisa), e o foco vai ao nome da próxima linha, senão da anterior,
 * senão ao título (`headingRef`, com `tabIndex={-1}`).
 *
 * Quem monta a lista põe `listRef` no `<ul>` das `CartLine`, `headingRef` no
 * título, desenha as linhas na ordem de `shown` e passa `onRemoved` a cada uma.
 */
export function useCartRemoval(lines: CartLineData[], actions: ReturnType<typeof useCartActions>) {
  const [slots, setSlots] = useState<Slot[]>([])
  const headingRef = useRef<HTMLHeadingElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  const placed = placeLines(lines, slots)
  // Ajuste no próprio desenho (padrão do React para guardar algo do desenho anterior).
  if (!sameSlots(placed.slots, slots)) setSlots(placed.slots)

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

  return { shown: placed.shown, listRef, headingRef, onRemoved }
}
