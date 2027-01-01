'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { longDateTime } from '@/lib/dateTimeText'
import { cn } from '@/utilities/cn'

import { ORDERS_COPY } from './copy'
import { ORDER_SECTION, ORDER_SECTION_TITLE } from './section'
import { WithdrawPanel } from './WithdrawPanel'

const COPY = ORDERS_COPY.withdraw

type Props = {
  /** O código do pedido (o endereço da tela). */
  orderRef: string
  /** A situação deixa desistir pela loja (`orderSituation`). */
  canWithdraw: boolean
  /** A desistência já gravada (data e hora do servidor), ou `null`. */
  received: string | null
  /** O contato da loja (`OrderContact`, do servidor), quando a situação o pede no lugar do botão. */
  contact: ReactNode
}

/**
 * A desistência na tela do pedido (P-1185): a confirmação, quando já foi pedida (fica na impressão:
 * é a prova da cliente); senão, o botão (`WithdrawPanel`) ou o contato da loja. Sem nada a mostrar,
 * a seção não aparece. A página a desenha sempre, no mesmo lugar: assim a resposta do envio (a
 * confirmação ou a recusa) e o foco nela passam pela nova leitura da página (`router.refresh`), que
 * troca a situação.
 */
export function WithdrawSection({ orderRef, canWithdraw, received, contact }: Props) {
  const router = useRouter()
  const [doneAt, setDoneAt] = useState<string | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const answer = useRef<HTMLDivElement>(null)

  // A resposta entra no lugar do formulário que tinha o foco.
  useEffect(() => {
    if (doneAt || refused) answer.current?.focus()
  }, [doneAt, refused])

  const at = doneAt ?? received
  if (!at && !canWithdraw && !contact && !refused) return null

  return (
    <section aria-labelledby="pedido-desistir" className={cn(ORDER_SECTION, !at && 'print:hidden')}>
      <h2 id="pedido-desistir" className={ORDER_SECTION_TITLE}>
        {at ? COPY.receivedTitle : COPY.title}
      </h2>
      {at ? (
        <div
          ref={answer}
          tabIndex={-1}
          role="status"
          className="flex flex-col gap-1 rounded-controle border border-borda-padrao bg-superficie-elevada p-4 text-sm"
        >
          <p className="font-semiforte text-texto-primario">
            {COPY.receivedOn} <time dateTime={at}>{longDateTime(at)}</time>.
          </p>
          <p className="text-texto-secundario">{COPY.receivedEmail}</p>
        </div>
      ) : (
        <>
          {refused ? (
            <div
              ref={answer}
              tabIndex={-1}
              role="status"
              className="text-sm wrap-anywhere text-feedback-erro-texto"
            >
              {refused}
            </div>
          ) : null}
          {canWithdraw && !refused ? (
            <WithdrawPanel
              orderRef={orderRef}
              onDone={(savedAt) => {
                setDoneAt(savedAt)
                router.refresh()
              }}
              onRefused={(message) => {
                setRefused(message)
                router.refresh()
              }}
              // A página lida de novo leva ao login e traz de volta a este pedido.
              onSignedOut={() => router.refresh()}
            />
          ) : (
            contact
          )}
        </>
      )}
    </section>
  )
}
