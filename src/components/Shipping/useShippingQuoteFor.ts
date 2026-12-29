'use client'

import { useEffect, useMemo, useRef, useState } from 'react'

import type { CartLineData } from '@/lib/cart/lines'
// O contrato da rota (só tipos): `quote.ts` lê o banco e fica no servidor.
import type { QuoteBody, QuoteItem } from '@/lib/shipping/contract'
import { parseQuoteBody } from '@/lib/shipping/quoteBody'
import type { ShippingServiceKey } from '@/lib/shipping/services'

/** Espera depois da última mudança dos itens antes de recotar. */
const REQUOTE_DELAY_MS = 400
/** A rota já corta ViaCEP (4 s) e Melhor Envio (8 s): 15 s só pega a rede travada. */
const QUOTE_TIMEOUT_MS = 15_000
/** Quanto a cotação espera o carrinho relido (quem relê pode não ter prazo). */
const REREAD_TIMEOUT_MS = 10_000

/**
 * A releitura do carrinho; sem resposta no prazo, como a falha: vale o erro da cotação. Igual ao
 * `refreshWithin` do pagamento (`usePaymentAttempt`), de propósito à parte: aquele é arquivo de
 * pagamento, e os dois se juntam na revisão dele (P-2482).
 */
const rereadWithin = (reread: () => Promise<void>) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, REREAD_TIMEOUT_MS)
    // Quem relê não lança (a falha fica com ele); se lançar, vale o erro.
    reread()
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer)
        resolve()
      })
  })

/** `cep` e `naoEncontrado` são do campo; `indisponivel` é "agora não" (rota, rede ou resposta fora do contrato). */
export type QuoteError = 'cep' | 'naoEncontrado' | 'indisponivel'

/**
 * `limited`: a rota respondeu 429 (limite por IP); `staleItems`: 400 `itens` (um item saiu de
 * venda ou do estoque entre a tela e a cotação). Nos dois, o erro segue `indisponivel` para quem
 * decide pelo código.
 */
type QuoteResult =
  { ok: true; body: QuoteBody } | { ok: false; erro: QuoteError; limited?: true; staleItems?: true }

/**
 * O que a tela mostra: sem cotação (`idle`), o esqueleto (`loading`), a resposta
 * da última cotação (`ready`; `opcoes: []` = "não entregamos") ou o erro.
 */
export type ShippingQuoteView =
  | { status: 'idle' }
  | { status: 'loading'; cep: string }
  | { status: 'ready'; cep: string; body: QuoteBody }
  | { status: 'error'; cep: string; erro: QuoteError; limited?: true }

export type ShippingQuoteFor = {
  view: ShippingQuoteView
  /** O serviço escolhido, se ainda está na cotação. */
  servico: ShippingServiceKey | null
  /** Há linha vendável para cotar (sem ela, a rota não é chamada). */
  canQuote: boolean
  /** `null` desfaz a escolha. */
  choose: (servico: ShippingServiceKey | null) => void
  /** Cota de novo o mesmo CEP ("Tentar de novo"), com o esqueleto. */
  retry: () => void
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
  // Um controlador só deste pedido: o tempo esgotado não aborta o `signal` de quem chamou.
  // O `signal` chega sempre vivo: quem o cancela (a limpeza do efeito do hook) cancela na
  // mesma hora o timer que chamaria esta função. Um sinal já cancelado não dispararia o
  // `abort` aqui, e o pedido sairia à toa (a resposta dele é descartada pelo hook).
  const request = new AbortController()
  const abort = () => request.abort()
  signal.addEventListener('abort', abort)
  const timer = setTimeout(abort, QUOTE_TIMEOUT_MS)
  try {
    const response = await fetch('/carrinho/frete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cep, itens }),
      cache: 'no-store',
      signal: request.signal,
    })
    if (response.status === 429) return { ok: false, erro: 'indisponivel', limited: true }
    const body: unknown = await response.json()
    if (response.ok) {
      const quote = parseQuoteBody(body)
      return quote ? { ok: true, body: quote } : { ok: false, erro: 'indisponivel' }
    }
    const erro = (body as { erro?: unknown })?.erro
    if (response.status === 400 && erro === 'itens') {
      return { ok: false, erro: 'indisponivel', staleItems: true }
    }
    return { ok: false, erro: erro === 'cep' || erro === 'naoEncontrado' ? erro : 'indisponivel' }
  } catch {
    return { ok: false, erro: 'indisponivel' }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }
}

/**
 * Cotação do frete (`POST /carrinho/frete`, spec do frete "Como funciona" 5) com
 * o CEP vindo de fora (`null` = não cota): o carrinho (`useShippingQuote`, que
 * guarda o CEP no aparelho) e a Entrega do checkout. Recota quando o CEP muda
 * (já) e quando os itens vendáveis mudam (400 ms depois da última mudança). Cada
 * cotação cancela a anterior (`AbortController`): a resposta velha nunca vence a
 * nova. Enquanto a recotação pelos itens não volta, a resposta anterior fica na
 * tela (nada pisca). O serviço escolhido (ou o `initialService`) que não vem na
 * cotação deixa de ser a escolha. Não lê nem grava o `localStorage`.
 *
 * Itens recusados (400 `itens`, P-1118: um saiu de venda ou do estoque depois que a tela leu o
 * carrinho): `onStaleItems` lê de novo o carrinho e o estoque, uma vez por CEP, tentativa e itens,
 * sem mostrar o erro. As linhas mudam com o carrinho lido e a cotação sai sozinha, com as de
 * agora; se nada mudou, o erro ("agora não"), e "Tentar de novo" relê outra vez. Termina só
 * depois de a tela desenhar o carrinho lido (a cotação velha já foi cancelada).
 */
export function useShippingQuoteFor(
  cep: string | null,
  lines: CartLineData[],
  {
    initialService = null,
    onStaleItems,
    holdRequote = false,
  }: {
    initialService?: ShippingServiceKey | null
    onStaleItems?: () => Promise<void>
    /**
     * A recotação pelos itens espera (a que está no ar cai), e a resposta na tela fica: o campo de
     * quem chama já mostra outro CEP. Um CEP novo ou o `retry` cotam como sempre.
     */
    holdRequote?: boolean
  } = {},
): ShippingQuoteFor {
  /** Muda a cada `retry`: o mesmo CEP, outra cotação. */
  const [attempt, setAttempt] = useState(0)
  const [servico, setServico] = useState<ShippingServiceKey | null>(initialService)
  const [answer, setAnswer] = useState<({ cep: string; attempt: number } & QuoteResult) | null>(
    null,
  )
  // A resposta lê a escolha atual sem refazer a cotação.
  const servicoRef = useRef(servico)
  /** O último CEP e tentativa cotados: os mesmos de novo = só os itens mudaram. */
  const lastTarget = useRef<string | null>(null)
  /** Quem relê o carrinho, sem refazer a cotação quando muda. */
  const staleRef = useRef(onStaleItems)
  useEffect(() => {
    staleRef.current = onStaleItems
  })
  /** O CEP, a tentativa e os itens que já pediram a releitura: uma vez só (sem laço). */
  const rereadFor = useRef<string | null>(null)
  /** O CEP, a tentativa e os itens da resposta na tela: a espera que acaba sem mudança não recota. */
  const answeredFor = useRef<string | null>(null)

  const items = quoteItems(lines)
  const itemsKey = JSON.stringify(items)
  const canQuote = items.length > 0

  useEffect(() => {
    if (cep === null) {
      lastTarget.current = null
      return
    }
    if (itemsKey === '[]') return
    // Novo CEP ou nova tentativa: cota já. Os mesmos (os itens mudaram): espera parar de mudar.
    const key = `${cep}#${attempt}`
    const asked = `${key}#${itemsKey}`
    const requote = lastTarget.current === key
    if (requote && (holdRequote || answeredFor.current === asked)) return
    const delay = requote ? REQUOTE_DELAY_MS : 0
    lastTarget.current = key
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      const result = await requestQuote(cep, JSON.parse(itemsKey), controller.signal)
      // Cancelada: já há uma cotação mais nova.
      if (controller.signal.aborted) return
      const reread = staleRef.current
      if (!result.ok && result.staleItems && reread && rereadFor.current !== asked) {
        rereadFor.current = asked
        await rereadWithin(reread)
        // As linhas mudaram com o carrinho lido (ou o CEP): a cotação nova já roda.
        if (controller.signal.aborted) return
      }
      if (result.ok) {
        const kept = result.body.opcoes.some((option) => option.servico === servicoRef.current)
          ? servicoRef.current
          : null
        servicoRef.current = kept
        setServico(kept)
      }
      answeredFor.current = asked
      setAnswer({ cep, attempt, ...result })
    }, delay)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [cep, attempt, itemsKey, holdRequote])

  // O CEP que sai do campo e volta igual (A → incompleto → A) acha a resposta guardada e a
  // mostra já, sem esqueleto, enquanto a cotação nova roda por baixo e a troca se mudar. De
  // propósito: é a resposta deste mesmo CEP, de segundos atrás, e a tela não pisca.
  const view = useMemo((): ShippingQuoteView => {
    if (cep === null || !canQuote) return { status: 'idle' }
    if (!answer || answer.cep !== cep || answer.attempt !== attempt) {
      return { status: 'loading', cep }
    }
    return answer.ok
      ? { status: 'ready', cep: answer.cep, body: answer.body }
      : {
          status: 'error',
          cep: answer.cep,
          erro: answer.erro,
          ...(answer.limited ? { limited: true as const } : {}),
        }
  }, [cep, attempt, answer, canQuote])

  const options = view.status === 'ready' ? view.body.opcoes : []

  return {
    view,
    servico: options.some((option) => option.servico === servico) ? servico : null,
    canQuote,
    choose: (next) => {
      servicoRef.current = next
      setServico(next)
    },
    retry: () => setAttempt((current) => current + 1),
  }
}
