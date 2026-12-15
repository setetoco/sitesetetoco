'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState } from 'react'

import { AccountStatus } from '@/components/Account/parts'
import { postAccount } from '@/components/Account/accountApi'
import { Button } from '@/components/ui/button'
import { WITHDRAWAL_MESSAGES } from '@/lib/order/withdrawalMessages'
import { WITHDRAWAL_REASONS, type WithdrawalReason } from '@/lib/order/withdrawalReasons'
import { withdrawalDateTime } from '@/lib/order/withdrawalTime'

import { ORDERS_COPY } from './copy'

const COPY = ORDERS_COPY.withdraw

/** O rádio da loja (o mesmo dos filtros do catálogo): 16 px, com a linha toda de 44 px de alvo. */
const RADIO =
  'size-4 shrink-0 cursor-pointer appearance-none rounded-full border border-borda-enfase bg-superficie-cartao bg-clip-content p-0.75 transicao-suave checked:border-acao-primaria checked:bg-acao-primaria forced-colors:appearance-auto'

type Props = {
  /** O código do pedido (o endereço da tela). */
  orderRef: string
  /** A desistência já gravada (data e hora do servidor), ou `null`. */
  received: string | null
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
 * Desistir da compra pela loja (P-1185; Decreto 7.962, art. 5º): o pedido inteiro, com
 * confirmação antes ("Quer mesmo…?") e o motivo opcional (decisão 3). A confirmação na hora vem do
 * servidor (a data e a hora gravadas); o e-mail sai pela fila. Depois, a página é lida de novo
 * (`router.refresh`): a situação muda, e este bloco fica no mesmo lugar, com a confirmação e o
 * foco nela.
 */
export function WithdrawPanel({ orderRef, received }: Props) {
  const router = useRouter()
  const uid = useId()
  const [step, setStep] = useState<'idle' | 'confirming'>('idle')
  const [reason, setReason] = useState<WithdrawalReason | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [doneAt, setDoneAt] = useState<string | null>(null)
  const confirmTitle = useRef<HTMLHeadingElement>(null)
  const openButton = useRef<HTMLButtonElement>(null)
  const done = useRef<HTMLDivElement>(null)
  const moved = useRef<'confirm' | 'back' | 'done' | null>(null)

  const at = doneAt ?? received

  useEffect(() => {
    const target = moved.current
    moved.current = null
    if (target === 'confirm') confirmTitle.current?.focus()
    if (target === 'back') openButton.current?.focus()
    if (target === 'done') done.current?.focus()
  }, [step, at])

  if (at) {
    return (
      <div
        ref={done}
        tabIndex={-1}
        role="status"
        className="flex flex-col gap-1 rounded-controle border border-borda-padrao bg-superficie-elevada p-4 text-sm"
      >
        <p className="font-semiforte text-texto-primario">
          {COPY.received(withdrawalDateTime(at))}
        </p>
        <p className="text-texto-secundario">{COPY.receivedEmail}</p>
      </div>
    )
  }

  if (step === 'idle') {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-sm text-texto-secundario">{COPY.intro}</p>
        <Button
          ref={openButton}
          type="button"
          variant="secondary"
          size="md"
          onClick={() => {
            moved.current = 'confirm'
            setStep('confirming')
          }}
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
    if (!outcome.ok) {
      setError(outcome.message)
      // A situação mudou (estorno, contestação): a página lida de novo mostra o contato ou a
      // desistência que já estava.
      if (outcome.status === 409) router.refresh()
      return
    }
    moved.current = 'done'
    setDoneAt(outcome.data)
    router.refresh()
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
        <p className="text-sm text-texto-secundario">{COPY.confirmText}</p>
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
      <AccountStatus message={error} />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="primary" size="md" pending={sending}>
          {COPY.confirm}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="md"
          onClick={() => {
            moved.current = 'back'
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
