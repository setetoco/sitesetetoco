'use client'

import { useEffect, useMemo, useRef, useState } from 'react'

import type { CartLineData } from '@/lib/cart/lines'
// O contrato da rota (só tipos): `quote.ts` lê o banco e fica no servidor.
import type { QuoteBody, QuoteItem } from '@/lib/shipping/contract'
import type { ShippingServiceKey } from '@/lib/shipping/services'

/** O que o aparelho guarda (dado funcional, só no navegador do cliente): o CEP e o serviço, nunca o preço. */
const STORAGE_KEY = 'frete'
/** Espera depois da última mudança dos itens antes de recotar. */
const REQUOTE_DELAY_MS = 400

type Saved = { cep: string; servico?: ShippingServiceKey }

/** `cep` e `naoEncontrado` são do campo; `indisponivel` é "agora não" (rota, rede ou resposta fora do contrato). */
export type QuoteError = 'cep' | 'naoEncontrado' | 'indisponivel'

type QuoteResult = { ok: true; body: QuoteBody } | { ok: false; erro: QuoteError }

/**
 * O que o módulo mostra: o campo (`idle`), o esqueleto (`loading`), a resposta
 * da última cotação (`ready`; `opcoes: []` = "não entregamos") ou o erro.
 */
export type ShippingQuoteView =
  | { status: 'idle' }
  | { status: 'loading'; cep: string }
  | { status: 'ready'; cep: string; body: QuoteBody }
  | { status: 'error'; cep: string; erro: QuoteError }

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

function readSaved(): Saved | null {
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

/** Só as linhas vendáveis (`ok`) entram; a indisponível ou acima do estoque já trava a compra. */
function quoteItems(lines: CartLineData[]): QuoteItem[] {
  return lines.flatMap((line) =>
    line.status === 'ok' && line.productId !== null
      ? [
          {
            produto: line.productId,
            // A rota recusa `variacao: null`: sem variação, o campo não vai.
            ...(line.variantId ? { variacao: line.variantId } : {}),
            quantidade: line.quantity,
          },
        ]
      : [],
  )
}

async function requestQuote(
  cep: string,
  itens: QuoteItem[],
  signal: AbortSignal,
): Promise<QuoteResult> {
  try {
    const response = await fetch('/carrinho/frete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cep, itens }),
      cache: 'no-store',
      signal,
    })
    const body: unknown = await response.json()
    if (response.ok) {
      const quote = body as QuoteBody
      return Array.isArray(quote?.opcoes)
        ? { ok: true, body: quote }
        : { ok: false, erro: 'indisponivel' }
    }
    const erro = (body as { erro?: unknown })?.erro
    return { ok: false, erro: erro === 'cep' || erro === 'naoEncontrado' ? erro : 'indisponivel' }
  } catch {
    return { ok: false, erro: 'indisponivel' }
  }
}

/**
 * Cotação do frete do carrinho (`POST /carrinho/frete`, spec do frete "Como
 * funciona" 5). Guarda o CEP e o serviço escolhido no `localStorage['frete']`
 * (leitura e escrita em `try/catch`) e recota na volta ao carrinho e quando os
 * itens vendáveis mudam (400 ms depois da última mudança). Cada cotação cancela
 * a anterior (`AbortController`): a resposta velha nunca vence a nova. Enquanto
 * a recotação não volta, a resposta anterior fica na tela (nada pisca). O
 * serviço escolhido que some na nova cotação deixa de ser a escolha.
 */
export function useShippingQuote(lines: CartLineData[]): ShippingQuote {
  const [saved] = useState(readSaved)
  /** O CEP em cotação; `null` = o campo. `attempt` muda a cada "Calcular" (tentar de novo). */
  const [target, setTarget] = useState<{ cep: string; attempt: number } | null>(() =>
    saved ? { cep: saved.cep, attempt: 0 } : null,
  )
  const [cep, setCep] = useState(saved?.cep ?? '')
  const [servico, setServico] = useState<ShippingServiceKey | null>(saved?.servico ?? null)
  const [answer, setAnswer] = useState<({ cep: string; attempt: number } & QuoteResult) | null>(
    null,
  )
  // Os handlers e a resposta leem a escolha atual sem refazer a cotação.
  const servicoRef = useRef(servico)
  const attempts = useRef(0)
  const lastTarget = useRef<typeof target>(null)

  const items = quoteItems(lines)
  const itemsKey = JSON.stringify(items)
  const canQuote = items.length > 0

  useEffect(() => {
    if (!target || itemsKey === '[]') return
    // Novo CEP: cota já. Mesmos CEP e tentativa (os itens mudaram): espera parar de mudar.
    const delay = lastTarget.current === target ? REQUOTE_DELAY_MS : 0
    lastTarget.current = target
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      const result = await requestQuote(target.cep, JSON.parse(itemsKey), controller.signal)
      // Cancelada: já há uma cotação mais nova.
      if (controller.signal.aborted) return
      if (result.ok) {
        const kept = result.body.opcoes.some((option) => option.servico === servicoRef.current)
          ? servicoRef.current
          : null
        servicoRef.current = kept
        setServico(kept)
        writeSaved(kept ? { cep: target.cep, servico: kept } : { cep: target.cep })
      }
      setAnswer({ ...target, ...result })
    }, delay)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [target, itemsKey])

  const view = useMemo((): ShippingQuoteView => {
    if (!target || !canQuote) return { status: 'idle' }
    if (!answer || answer.cep !== target.cep || answer.attempt !== target.attempt) {
      return { status: 'loading', cep: target.cep }
    }
    return answer.ok
      ? { status: 'ready', cep: answer.cep, body: answer.body }
      : { status: 'error', cep: answer.cep, erro: answer.erro }
  }, [target, answer, canQuote])

  const options = view.status === 'ready' ? view.body.opcoes : []
  const chosen = options.find((option) => option.servico === servico)
  // Só o CEP guardado tem a tentativa 0: `calculate` sempre soma uma.
  const restoring = view.status === 'loading' && target?.attempt === 0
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
    servico: chosen ? servico : null,
    shipping,
    canQuote,
    calculate: (next) => {
      if (next !== cep) {
        // Outro CEP não herda a escolha do anterior.
        servicoRef.current = null
        setServico(null)
      }
      setCep(next)
      attempts.current += 1
      setTarget({ cep: next, attempt: attempts.current })
    },
    choose: (next) => {
      servicoRef.current = next
      setServico(next)
      if (view.status === 'ready') writeSaved({ cep: view.cep, servico: next })
    },
    edit: () => setTarget(null),
  }
}
