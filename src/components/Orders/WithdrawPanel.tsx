'use client'

import { useEffect, useId, useRef, useState } from 'react'

import { AccountStatus } from '@/components/Account/parts'
import { postAccount } from '@/components/Account/accountApi'
import { Button } from '@/components/ui/button'
import { WITHDRAWAL_MESSAGES } from '@/lib/order/withdrawalMessages'
import { WITHDRAWAL_REASONS, type WithdrawalReason } from '@/lib/order/withdrawalReasons'

import { ORDERS_COPY } from './copy'

const COPY = ORDERS_COPY.withdraw

/** O rádio da loja (o mesmo dos filtros do catálogo): 16 px, com a linha toda de 44 px de alvo. */
const RADIO =
  'size-4 shrink-0 cursor-pointer appearance-none rounded-full border border-borda-enfase bg-superficie-cartao bg-clip-content p-0.75 transicao-suave checked:border-acao-primaria checked:bg-acao-primaria forced-colors:appearance-auto'

type Props = {
  /** O código do pedido (o endereço da tela). */
  orderRef: string
  /** Gravada: a data e a hora do servidor. */
  onDone: (at: string) => void
  /** A situação do pedido não deixa mais (409), com a frase da recusa. */
  onRefused: (message: string) => void
  /** A sessão venceu (401). */
  onSignedOut: () => void
}

/** "Prefiro não dizer" (o padrão) e a lista curta: o motivo é opcional e sempre dá para voltar atrás. */
const REASON_OPTIONS: [WithdrawalReason | null, string][] = [
  [null, COPY.noReason],
  ...(Object.entries(WITHDRAWAL_REASONS) as [WithdrawalReason, string][]),
]

/** O 200 da rota: a data e a hora gravadas pelo servidor. */
const readReceived = (body: unknown) => {
  const em = (body as { em?: unknown } | null)?.em
  return typeof em === 'string' && !Number.isNaN(Date.parse(em)) ? em : undefined
}

/**
 * Desistir da compra pela loja (P-1185; Decreto 7.962, art. 5º): o pedido inteiro, com confirmação
 * antes ("Quer mesmo…?") e o motivo opcional (decisão 3). A resposta que muda a seção (gravada,
 * recusada) é mostrada por ela (`WithdrawSection`); a falha que deixa tentar de novo fica aqui.
 */
export function WithdrawPanel({ orderRef, onDone, onRefused, onSignedOut }: Props) {
  const uid = useId()
  const [step, setStep] = useState<'idle' | 'confirming'>('idle')
  const [reason, setReason] = useState<WithdrawalReason | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const confirmTitle = useRef<HTMLHeadingElement>(null)
  const openButton = useRef<HTMLButtonElement>(null)
  /** O passo que já está na tela: só a troca dele move o foco, nunca a abertura da página. */
  const shownStep = useRef(step)

  useEffect(() => {
    if (shownStep.current === step) return
    shownStep.current = step
    if (step === 'confirming') confirmTitle.current?.focus()
    else openButton.current?.focus()
  }, [step])

  if (step === 'idle') {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-sm text-texto-secundario">{COPY.intro}</p>
        <Button
          ref={openButton}
          type="button"
          variant="secondary"
          size="md"
          onClick={() => setStep('confirming')}
        >
          {COPY.open}
        </Button>
      </div>
    )
  }

  const send = async (event: React.FormEvent) => {
    event.preventDefault()
    if (sending) return
    setSending(true)
    setError('')
    const outcome = await postAccount(
      '/conta/desistencia',
      { pedido: orderRef, ...(reason ? { motivo: reason } : {}) },
      { read: readReceived, refused: WITHDRAWAL_MESSAGES.refused },
    )
    setSending(false)
    if (outcome.ok) return onDone(outcome.data)
    if (outcome.status === 409) return onRefused(outcome.message)
    setError(outcome.message)
    if (outcome.status === 401) onSignedOut()
  }

  return (
    <form onSubmit={send} aria-labelledby={`${uid}-titulo`} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <h3
          ref={confirmTitle}
          id={`${uid}-titulo`}
          tabIndex={-1}
          className="font-display text-lg font-semiforte leading-titulo text-texto-primario"
        >
          {COPY.confirmTitle}
        </h3>
        <p id={`${uid}-efeito`} className="text-sm text-texto-secundario">
          {COPY.confirmText}
        </p>
      </div>
      <fieldset className="flex flex-col">
        <legend className="mb-1 text-sm font-semiforte text-texto-primario">
          {COPY.reasonLegend}
        </legend>
        {REASON_OPTIONS.map(([value, label]) => (
          <label
            key={value ?? ''}
            className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-texto-primario"
          >
            <input
              type="radio"
              name={`${uid}-motivo`}
              value={value ?? ''}
              checked={reason === value}
              onChange={() => setReason(value)}
              className={RADIO}
            />
            {label}
          </label>
        ))}
      </fieldset>
      <AccountStatus message={error} pending={sending} />
      <div className="flex flex-wrap gap-3">
        <Button
          type="submit"
          variant="primary"
          size="md"
          pending={sending}
          aria-describedby={`${uid}-efeito`}
        >
          {COPY.confirm}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="md"
          onClick={() => {
            setError('')
            setStep('idle')
          }}
        >
          {COPY.back}
        </Button>
      </div>
    </form>
  )
}
