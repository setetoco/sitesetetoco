'use client'

import { Minus, Plus } from 'lucide-react'
import React, { useId, useState } from 'react'

import { cn } from '@/utilities/cn'

type Props = {
  value: number
  min?: number
  /** Estoque disponível. */
  max: number
  onChange: (value: number) => void
  /** Nome do campo (ex.: "Quantidade"). */
  label: string
  /** Mostra o rótulo acima (`<label>`); sem ele, o nome vai em aria-label. */
  showLabel?: boolean
  className?: string
}

const stepButton =
  'inline-flex size-11 items-center justify-center rounded-controle text-texto-primario transicao-suave hover:bg-superficie-elevada aria-disabled:cursor-not-allowed aria-disabled:text-texto-desabilitado aria-disabled:hover:bg-transparent'

/**
 * `− [n] +` com limites (mínimo e estoque). Limite usa aria-disabled: o foco fica no botão.
 * O texto digitado fica num rascunho e só vira quantidade no blur ou no Enter
 * (apagar "1" e digitar "3" dá 3, não 13). Setas ↑/↓ mudam um passo.
 */
export function QuantitySelector({
  value,
  min = 1,
  max,
  onChange,
  label,
  showLabel = false,
  className,
}: Props) {
  const inputId = useId()
  const clamp = (n: number) => Math.min(max, Math.max(min, n))
  const atMin = value <= min
  const atMax = value >= max
  const [draft, setDraft] = useState<string | null>(null)
  const step = (delta: number, blocked: boolean) => () => {
    if (!blocked) onChange(clamp(value + delta))
  }
  const commit = () => {
    if (draft === null) return
    const n = Number.parseInt(draft, 10)
    setDraft(null)
    if (!Number.isNaN(n) && clamp(n) !== value) onChange(clamp(n))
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
        onClick={step(-1, atMin)}
      >
        <Minus aria-hidden className="size-4" />
      </button>
      <input
        id={inputId}
        type="number"
        inputMode="numeric"
        aria-label={showLabel ? undefined : label}
        min={min}
        max={max}
        value={draft ?? value}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            // Passo controlado aqui (não pelo navegador): respeita estoque e avisa já.
            event.preventDefault()
            setDraft(null)
            if (event.key === 'ArrowUp') step(1, atMax)()
            else step(-1, atMin)()
          }
        }}
        className="sem-spinner-numerico tnum w-12 bg-transparent text-center text-base font-semiforte text-texto-primario"
      />
      <button
        type="button"
        className={stepButton}
        aria-label="Aumentar quantidade"
        aria-disabled={atMax || undefined}
        onClick={step(1, atMax)}
      >
        <Plus aria-hidden className="size-4" />
      </button>
    </div>
  )
  if (!showLabel) return control
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={inputId} className="text-sm font-semiforte text-texto-primario">
        {label}
      </label>
      {control}
    </div>
  )
}
