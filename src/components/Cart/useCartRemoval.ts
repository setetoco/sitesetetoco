'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'

import { focusLost } from '@/components/catalog/resultsTitle'
import { leaveToast, toast } from '@/components/ui/sonner'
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
 * vai para o fim. O lugar vago fica só enquanto o "Desfazer" pode acontecer
 * (`freeSlot`). Devolve também os lugares atualizados.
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
 * Leva o foco ao nome da linha, se ele estiver na tela. `false` se não pousou:
 * o nome não é desenhado (o painel do mini-carrinho fechado, `hidden`), pelo
 * `checkVisibility()` onde existe e, em todo caso, pelo `activeElement` (o
 * `focus()` no que não é desenhado não faz nada).
 */
function focusNameOnScreen(name: HTMLElement): boolean {
  if (typeof name.checkVisibility === 'function' && !name.checkVisibility()) return false
  focusCartLineName(name)
  return document.activeElement === name
}

/**
 * Remover uma linha, igual na página `/carrinho` e no mini-carrinho: o aviso
 * "Item removido do carrinho." com "Desfazer" por 8 s só para a linha à venda
 * (`status` `ok`; devolve o item com a mesma quantidade, no mesmo lugar:
 * `placeLines`; se o servidor recusar, o `add` já avisa; passado o prazo, o
 * recusado ou sem "Desfazer", o lugar vago sai e o item adicionado de novo vai
 * para o fim, como no plugin), e o foco vai ao nome
 * da próxima linha, senão da anterior, senão ao título (`headingRef`, com
 * `tabIndex={-1}`).
 *
 * Quem monta a lista põe `listRef` no `<ul>` das `CartLine`, `headingRef` no
 * título, desenha as linhas na ordem de `shown` e passa `onRemoved` a cada uma.
 *
 * `undoFocusFallback`: para onde vai o foco do "Desfazer" quando o nome do item
 * devolvido não está na tela, ou quando o servidor recusa o "Desfazer" com o
 * foco perdido (o mini-carrinho passa o botão do carrinho: o painel pode ter
 * fechado, e não é reaberto). Sem ele (a página), o "Desfazer" recusado com o
 * foco perdido leva o foco ao título (`headingRef`); nos outros casos o foco
 * fica onde está (o que estava no aviso, onde o sonner o devolve: o que tinha
 * o foco antes do aviso).
 */
export function useCartRemoval(
  lines: CartLineData[],
  actions: ReturnType<typeof useCartActions>,
  undoFocusFallback?: RefObject<HTMLElement | null>,
) {
  const [slots, setSlots] = useState<Slot[]>([])
  const headingRef = useRef<HTMLHeadingElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  /** O "Desfazer" da linha que saiu não pode mais acontecer: o lugar vago dela sai. */
  const freeSlot = (lineId: string) =>
    setSlots((current) => current.filter((slot) => slot.lineId !== lineId))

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
    // O "Desfazer" some com o aviso: o foco que estava nele sai já no clique.
    const leftAt = leaveToast()
    const ok = await actions.add(
      { product: line.productId, variant: line.variantId },
      { quantity: line.quantity, quiet: true },
    )
    // Recusado (o `add` já avisou): o item não voltou; o foco perdido vai ao
    // `undoFocusFallback`, sem ele ao título; o que estiver em algum lugar fica onde está.
    if (!ok) {
      freeSlot(line.id)
      if (focusLost()) (undoFocusFallback ?? headingRef).current?.focus()
      return
    }
    // O foco se perdeu, ou estava no aviso e ficou onde saiu dele: vai ao item
    // devolvido. O que o cliente levou a outro ponto na espera fica onde está.
    if (!(focusLost() || document.activeElement === leftAt)) return
    const name = nameAt(shownRef.current.findIndex((shown) => keyOf(shown) === keyOf(line)))
    if (!(name && focusNameOnScreen(name))) undoFocusFallback?.current?.focus()
  }

  const onRemoved = (line: CartLineData, index: number) => {
    const { productId } = line
    // Só a linha à venda volta: fora de venda, acima do estoque ou ilegível, o
    // "Desfazer" traria de volta o que trava o "Finalizar compra".
    if (line.status !== 'ok' || productId === null) {
      toast.success('Item removido do carrinho.', {})
      freeSlot(line.id)
    } else {
      toast.success('Item removido do carrinho.', {
        action: { label: 'Desfazer', onClick: () => void undo({ ...line, productId }) },
        duration: UNDO_MS,
        onExpire: () => freeSlot(line.id),
      })
    }
    // O cliente levou o foco a outro ponto na espera: fica onde está (WCAG 3.2.2),
    // como no "Desfazer". Só o foco perdido com a linha que saiu é levado.
    if (!focusLost()) return
    // A linha já saiu da tela: a próxima ocupa o índice dela.
    const name = nameAt(index) ?? nameAt(index - 1)
    if (name) focusCartLineName(name)
    else headingRef.current?.focus()
  }

  return { shown: placed.shown, listRef, headingRef, onRemoved }
}
