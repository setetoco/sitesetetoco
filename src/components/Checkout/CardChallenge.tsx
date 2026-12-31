'use client'

import { useEffect, useEffectEvent, useRef } from 'react'

import { CARD_PAUSE_SECONDS, pausedMessage, refusalMessage } from '@/lib/checkout/cardMessages'
import { challengeUrl } from '@/lib/checkout/challenge'
import type { CheckoutStatus } from '@/lib/checkout/contract'
import { usePageBusy } from '@/providers/Auth/pageBusy'

import { LOST, NOT_CHARGED } from './paymentRefusal'
import { useStatusWatch } from './useStatusWatch'

/** O nome da página do banco para o leitor de tela (texto do dono, lote da parte 4, D-0054). */
const TITLE = 'Confirmação da compra no seu banco'

/** Como o desafio acabou sem cobrar ou sem notícia: o que o painel do Cartão mostra. */
export type ChallengeEnd =
  | { message: string; action: 'retry' }
  | { message: string; action: 'check'; reference: string }
  /** A recusa que pausou o cartão (`cartaoPausado`): sem o formulário até `until`. */
  | { message: string; action: 'paused'; until: string }

/**
 * O fim do desafio pelo estado da compra: `paid` (a Confirmação), `null` (segue esperando) ou o
 * que mostrar. Recusada: o motivo (`cc_rejected_3ds_challenge` → `autenticacao`); fechada sem
 * cobrar (cancelada, vencida, sem cobrança): "não encontramos cobrança", nunca cara de recusa.
 */
function endOf(status: CheckoutStatus, reference: string): ChallengeEnd | 'paid' | null {
  switch (status.estado) {
    case 'pago':
    case 'em_analise':
    // Pago e ainda em conferência (carrinho comprado, pagamento com problema): a Confirmação.
    case 'conferindo':
    // Pago e já devolvido: a Confirmação diz.
    case 'devolvido':
      return 'paid'
    case 'aguardando':
      return null
    case 'recusado':
      // A recusa tardia que pausou o cartão: a frase da pausa, nunca "tente outro cartão".
      return status.cartaoPausado
        ? {
            message: pausedMessage(status.recusa),
            action: 'paused',
            until: new Date(Date.now() + CARD_PAUSE_SECONDS * 1000).toISOString(),
          }
        : { message: refusalMessage(status.recusa), action: 'retry' }
    case 'cancelado':
      // O pedido pago e depois cancelado (vem com o código dele): cobrou, e a Confirmação diz.
      if (status.pedido !== undefined) return 'paid'
      return { message: NOT_CHARGED, action: 'retry' }
    case 'expirado':
    case 'sem_cobranca':
      return { message: NOT_CHARGED, action: 'retry' }
    default:
      // Um estado que a tela não conhece: pode ter cobrado (nunca "tente de novo").
      return { message: LOST, action: 'check', reference }
  }
}

/**
 * O desafio do 3DS (D-0039; doc "3DS 2.0" da API de Orders): a página do banco num iframe, no
 * painel do Cartão. A URL já foi conferida (`challengeUrl`) no servidor e no cliente.
 * - A página manda `{ status: 'COMPLETE' }` (`postMessage`) quando a cliente termina: só vale
 *   a mensagem do próprio iframe, vinda de uma página https do Mercado Pago → `onComplete` (a
 *   tela passa a conferir a tentativa, "sendo confirmado"). O status da order não muda na hora
 *   (doc): quem decide é o estado da compra, nunca a mensagem.
 * - Sem a mensagem (outra origem no caminho, a página que não a manda), o estado da compra é
 *   conferido a cada 5 s até `until` (os 40 min do desafio, com folga): paga ou em análise →
 *   `onPaid`; recusada ou fechada sem cobrar → `onEnd` com o motivo e o formulário de volta;
 *   referência desconhecida, ou o prazo passou sem notícia → `onEnd` com a resposta perdida e
 *   "Conferir" (pode ter cobrado). A conta que saiu no meio (401) não tira a página do banco: a
 *   cliente termina a confirmação, e a espera seguinte pede o login.
 * Sem `sandbox` no iframe: a página do banco precisa de scripts, formulários e da própria
 * origem; ela é de outra origem, e o navegador já a separa desta.
 * Sem `url` (a volta ao Pagamento depois do F5: a loja não guarda a página do banco, P-2425), só
 * a espera, sem o iframe: a cliente conclui no app do banco, e o estado da compra diz o fim.
 */
export function CardChallenge({
  url,
  reference,
  until,
  onComplete,
  onPaid,
  onEnd,
}: {
  url?: string
  reference: string
  until: string
  onComplete: () => void
  onPaid: (reference: string) => void
  onEnd: (end: ChallengeEnd) => void
}) {
  usePageBusy(true)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const complete = useEffectEvent(() => onComplete())

  useEffect(() => {
    const listen = (event: MessageEvent) => {
      const frame = frameRef.current?.contentWindow
      if (!frame || event.source !== frame || !challengeUrl(event.origin)) return
      const data: unknown = event.data
      if (
        typeof data === 'object' &&
        data !== null &&
        'status' in data &&
        data.status === 'COMPLETE'
      )
        complete()
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [])

  const settle = (end: ChallengeEnd | 'paid') => (end === 'paid' ? onPaid(reference) : onEnd(end))
  useStatusWatch({ reference, until, now: false }, 0, {
    status: (status) => {
      const end = endOf(status, reference)
      if (!end) return false
      settle(end)
      return true
    },
    expired: (status) =>
      settle((status && endOf(status, reference)) ?? { message: LOST, action: 'check', reference }),
    lost: () => onEnd({ message: LOST, action: 'check', reference }),
  })

  if (!url) return null
  return (
    <iframe
      ref={frameRef}
      src={url}
      title={TITLE}
      data-slot="card-challenge"
      // Medidas da página do desafio do Mercado Pago: 440 px de altura até 980 px de largura,
      // 600 px acima (doc "3DS 2.0"); a largura é a do painel.
      className="h-110 w-full rounded-controle border border-borda-padrao bg-superficie-cartao lg:h-150"
    />
  )
}
