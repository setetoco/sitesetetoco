'use client'

import { useEffect, useState } from 'react'

import {
  useShippingQuoteFor,
  type ShippingQuoteView,
} from '@/components/Shipping/useShippingQuoteFor'
import type { CartLineData } from '@/lib/cart/lines'
import type { ShippingServiceKey } from '@/lib/shipping/services'

/** O que o aparelho guarda (dado funcional, só no navegador do cliente): o CEP e o serviço, nunca o preço. */
const STORAGE_KEY = 'frete'

type Saved = { cep: string; servico?: ShippingServiceKey }

/** O CEP e o serviço guardados saem do aparelho (a conta saiu: `useSignOut`). */
export function forgetSavedShipping() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // bloqueado: não há o que apagar
  }
}

/**
 * A linha "Entrega" do resumo: sem cotação, com opções e nenhuma escolhida, ou a
 * escolhida. `restoring`: a 1ª cotação do CEP guardado no aparelho ainda não voltou;
 * o que ela trouxer (a escolha guardada inclusive) não é ação do cliente.
 */
export type CartShipping = { name: string; cents: number } | 'none' | 'choose' | 'restoring'

export type ShippingQuote = {
  view: ShippingQuoteView
  /** O último CEP pedido (ou o guardado), só números: o campo volta com ele. */
  cep: string
  /** O serviço escolhido, se ainda está na cotação. */
  servico: ShippingServiceKey | null
  shipping: CartShipping
  /** Há linha vendável para cotar (sem ela, a rota não é chamada). */
  canQuote: boolean
  calculate: (cep: string) => void
  choose: (servico: ShippingServiceKey) => void
  /** "Alterar": volta ao campo (o CEP fica preenchido). */
  edit: () => void
}

/** O CEP e o serviço que o aparelho guardou; inválido ou bloqueado → `null`. A Entrega também lê. */
export function readSaved(): Saved | null {
  try {
    if (typeof window === 'undefined') return null
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (typeof value !== 'object' || value === null) return null
    const { cep, servico } = value as Record<string, unknown>
    if (typeof cep !== 'string' || !/^\d{8}$/.test(cep)) return null
    return typeof servico === 'string' ? { cep, servico: servico as ShippingServiceKey } : { cep }
  } catch {
    return null
  }
}

function writeSaved(saved: Saved): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved))
  } catch {
    // Sem armazenamento (modo privado, bloqueado): funciona, só não lembra na volta.
  }
}

/**
 * Cotação do frete do carrinho: a casca do `useShippingQuoteFor` (a cotação, a
 * recotação pelos itens e a resposta velha que nunca vence) que liga o CEP ao
 * campo e ao aparelho. Guarda o CEP e o serviço escolhido no
 * `localStorage['frete']` (leitura e escrita em `try/catch`) a cada resposta e a
 * cada escolha, e recota o CEP guardado na volta ao carrinho. "Calcular" sempre
 * cota de novo; outro CEP não herda a escolha do anterior.
 */
export function useShippingQuote(
  lines: CartLineData[],
  { onStaleItems }: { onStaleItems?: () => Promise<void> } = {},
): ShippingQuote {
  const [saved] = useState(readSaved)
  /** O CEP em cotação; `null` = o campo. */
  const [target, setTarget] = useState<string | null>(saved?.cep ?? null)
  const [cep, setCep] = useState(saved?.cep ?? '')
  /** O cliente já pediu uma cotação ("Calcular"): a seguinte não é mais a do CEP guardado. */
  const [asked, setAsked] = useState(false)
  const quote = useShippingQuoteFor(target, lines, {
    initialService: saved?.servico ?? null,
    onStaleItems,
  })
  const { view, servico } = quote

  // Cada resposta com opções e cada escolha: o aparelho guarda o CEP e a escolha que vale.
  useEffect(() => {
    if (view.status === 'ready')
      writeSaved(servico ? { cep: view.cep, servico } : { cep: view.cep })
  }, [view, servico])

  const options = view.status === 'ready' ? view.body.opcoes : []
  const chosen = options.find((option) => option.servico === servico)
  const restoring = view.status === 'loading' && !asked
  const shipping: CartShipping = chosen
    ? { name: `${chosen.transportadora} ${chosen.nome}`, cents: chosen.precoCentavos }
    : options.length > 0
      ? 'choose'
      : restoring
        ? 'restoring'
        : 'none'

  return {
    view,
    cep,
    servico,
    shipping,
    canQuote: quote.canQuote,
    calculate: (next) => {
      // Outro CEP não herda a escolha do anterior.
      if (next !== cep) quote.choose(null)
      setCep(next)
      setAsked(true)
      setTarget(next)
      quote.retry()
    },
    choose: quote.choose,
    edit: () => setTarget(null),
  }
}
