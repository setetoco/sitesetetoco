'use client'

import { useState } from 'react'

import { formatBRL } from '@/lib/locale'

type Props = {
  /** Como os testes e as telas acham a região (`data-slot`). */
  slot: string
  /** O nome do valor na frase: "Subtotal", "Total". */
  label: string
  cents: number
  /**
   * O valor já pode ser anunciado (o padrão). Enquanto não, o que muda não é ação
   * do cliente (o frete guardado no aparelho): nada é dito, e o valor de quando
   * fica pronta é só a base.
   */
  ready?: boolean
  /** Um valor só de passagem (a cotação de um CEP novo rodando): a base não muda e nada é dito. */
  quoting?: boolean
}

/**
 * Anuncia ao leitor de tela o novo valor de um resumo ("Subtotal: R$ 49,80",
 * "Total: R$ 115,00"), numa região educada só para ele (WCAG 4.1.3). A regra é
 * uma só para o carrinho e o checkout: nasce calada, o valor de quando fica
 * pronta é a base, e dali em diante fala cada mudança; o mesmo valor de novo não
 * muda o texto. Se `ready` voltar a `false`, a região esvazia: com o texto velho
 * nela, o mesmo valor dito de novo depois não mudaria o DOM e o leitor ficaria
 * calado. Hoje nenhuma tela faz isso (na Entrega ele só vai de `false` para
 * `true`, no Pagamento é fixo, e o carrinho relido desmonta o resumo, que volta
 * com a região vazia): é só a regra completa da peça.
 */
export function ValueAnnouncer({ slot, label, cents, ready = true, quoting = false }: Props) {
  // O último valor visto com a tela pronta e sem cotação rodando; `null` enquanto ela não está pronta.
  const current = ready ? cents : null
  const [previous, setPrevious] = useState(current)
  const [message, setMessage] = useState('')
  if (!quoting && current !== previous) {
    setPrevious(current)
    setMessage(current !== null && previous !== null ? `${label}: ${formatBRL(current)}` : '')
  }
  return (
    <div data-slot={slot} aria-live="polite" className="sr-only">
      {message}
    </div>
  )
}
