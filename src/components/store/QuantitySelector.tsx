'use client'

import React, { useId, useState } from 'react'

import { cn } from '@/utilities/cn'
import { Icon } from '@/components/ui/icon'

type Props = {
  value: number
  min?: number
  /** Estoque disponível. Abaixo do mínimo (ex.: 0) = sem estoque, tudo bloqueado. */
  max: number
  onChange: (value: number) => void
  /** Nome do campo (ex.: "Quantidade"). */
  label: string
  /** Nome no envio do formulário (funciona sem JS). */
  name?: string
  /**
   * Rótulo visível acima (`<label>`), Formulários 1. `false` só com motivo
   * escrito (ex.: linha do carrinho, etapa 9): o nome vai em aria-label.
   */
  showLabel?: boolean
  className?: string
}

const stepButton =
  'inline-flex size-11 items-center justify-center rounded-controle text-texto-primario transicao-suave hover:bg-superficie-elevada aria-disabled:cursor-not-allowed aria-disabled:text-texto-desabilitado aria-disabled:hover:bg-transparent'

/**
 * `− [n] +` com limites (mínimo e estoque). Limite usa aria-disabled (o foco fica
 * no botão) e é dito em texto, não só pela cor. O texto digitado fica num
 * rascunho e vira quantidade no blur, no Enter ou nas setas ↑/↓ (que partem do
 * número digitado).
 */
export function QuantitySelector({
  value,
  min = 1,
  max,
  onChange,
  label,
  name,
  showLabel = true,
  className,
}: Props) {
  const inputId = useId()
  const statusId = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const soldOut = max < min
  const clamp = (n: number) => Math.min(max, Math.max(min, n))
  const atMin = soldOut || value <= min
  const atMax = soldOut || value >= max
  const status = soldOut ? 'Sem estoque' : value >= max ? `Máximo disponível: ${max}` : null

  /** Número digitado (se válido) ou o valor atual. */
  const current = () => {
    const typed = draft === null ? Number.NaN : Number.parseInt(draft, 10)
    return Number.isNaN(typed) ? value : typed
  }
  const apply = (n: number) => {
    setDraft(null)
    if (soldOut) return
    const next = clamp(n)
    if (next !== value) onChange(next)
  }
  const commit = () => {
    if (draft !== null) apply(current())
  }

  const control = (
    <div
      className={cn(
        'inline-flex w-fit items-center rounded-controle border border-borda-enfase bg-superficie-cartao',
        !showLabel && className,
      )}
    >
      <button
        type="button"
        className={stepButton}
        aria-label="Diminuir quantidade"
        aria-disabled={atMin || undefined}
        onClick={() => !atMin && apply(value - 1)}
      >
        <Icon name="minus" />
      </button>
      <input
        id={inputId}
        name={name}
        type="number"
        inputMode="numeric"
        aria-label={showLabel ? undefined : label}
        aria-describedby={status ? statusId : undefined}
        aria-disabled={soldOut || undefined}
        readOnly={soldOut}
        min={min}
        max={soldOut ? undefined : max}
        value={soldOut ? 0 : (draft ?? value)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            // Passo controlado aqui (não pelo navegador): respeita estoque e o que foi digitado.
            event.preventDefault()
            apply(current() + (event.key === 'ArrowUp' ? 1 : -1))
          }
        }}
        className="sem-spinner-numerico tnum h-11 w-12 bg-transparent text-center text-base font-semiforte text-texto-primario"
      />
      <button
        type="button"
        className={stepButton}
        aria-label="Aumentar quantidade"
        aria-disabled={atMax || undefined}
        onClick={() => !atMax && apply(value + 1)}
      >
        <Icon name="plus" />
      </button>
    </div>
  )
  const statusText = (
    <p id={statusId} aria-live="polite" className="min-h-5 text-sm text-texto-secundario">
      {status}
    </p>
  )
  return (
    <div className={cn('flex flex-col gap-1.5', showLabel && className)}>
      {showLabel ? (
        <label htmlFor={inputId} className="text-sm font-semiforte text-texto-primario">
          {label}
        </label>
      ) : null}
      {control}
      {statusText}
    </div>
  )
}
