'use client'

import React, { useEffect, useId, useRef, useState } from 'react'

import { cn } from '@/utilities/cn'
import { Icon } from '@/components/ui/icon'

type Props = {
  value: number
  min?: number
  /**
   * Estoque disponível. Abaixo do mínimo (ex.: 0) = sem estoque: com o campo,
   * tudo bloqueado; com `stepperOnly`, só o "+".
   */
  max: number
  onChange: (value: number) => void
  /** Nome do campo (ex.: "Quantidade"). */
  label: string
  /**
   * Rótulo visível acima, Formulários 1. `false` só com motivo escrito (ex.:
   * linha do carrinho, etapa 9): o nome vai em aria-label.
   */
  showLabel?: boolean
  /**
   * Uma ação em andamento (ex.: o carrinho salvando): os dois botões ficam
   * aria-disabled (o foco fica) sem o visual de indisponível (carregando ≠
   * indisponível, Componentes 4) e nada muda até acabar. Pensado para
   * `stepperOnly`: com o campo digitável, o campo segue editável e o número
   * digitado fica guardado, valendo no próximo blur ou Enter depois de acabar.
   */
  busy?: boolean
  /**
   * Substitui o texto embutido ("Sem estoque", "Máximo disponível: N") quando
   * quem usa sabe mais (ex.: linha do carrinho acima do estoque). `null` = sem texto.
   */
  status?: string | null
  className?: string
} & (
  | {
      stepperOnly?: false
      /** Nome no envio do formulário (funciona sem JS). */
      name?: string
    }
  | {
      /**
       * Só os botões, sem campo digitável (o carrinho só soma ou tira 1): o
       * número fica entre eles e é anunciado a cada mudança. O estoque trava só
       * o "+": uma linha acima do estoque sempre pode diminuir, de 1 em 1. Se a
       * mudança travar o botão em foco, o foco vai para o par dele.
       */
      stepperOnly: true
      name?: never
    }
)

const stepButton =
  'inline-flex size-11 items-center justify-center rounded-controle text-texto-primario transicao-suave hover:bg-superficie-elevada data-limit:cursor-not-allowed data-limit:text-texto-desabilitado data-limit:hover:bg-transparent'

/**
 * `− [n] +` com limites (mínimo e estoque). Limite usa aria-disabled (o foco fica
 * no botão) e é dito em texto, não só pela cor. O texto digitado fica num
 * rascunho e vira quantidade no blur, no Enter ou nas setas ↑/↓ (que partem do
 * número digitado). Com `stepperOnly`, só os botões.
 */
export function QuantitySelector({
  value,
  min = 1,
  max,
  onChange,
  label,
  name,
  showLabel = true,
  busy = false,
  status: statusOverride,
  stepperOnly = false,
  className,
}: Props) {
  const inputId = useId()
  const labelId = useId()
  const statusId = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const soldOut = max < min
  const clamp = (n: number) => Math.min(max, Math.max(min, n))
  // Só botões: o "−" depende só do mínimo (a linha acima do estoque nunca prende o cliente).
  const atMin = value <= min || (soldOut && !stepperOnly)
  const atMax = soldOut || value >= max
  const builtInStatus = soldOut ? 'Sem estoque' : value >= max ? `Máximo disponível: ${max}` : null
  const status = statusOverride === undefined ? builtInStatus : statusOverride
  const describedBy = status ? statusId : undefined

  const minusRef = useRef<HTMLButtonElement>(null)
  const plusRef = useRef<HTMLButtonElement>(null)
  const lastValue = useRef(value)
  // Só botões: se a quantidade nova travou o botão em foco, o foco vai para o par
  // livre. Trava sem mudança de quantidade (o estoque caiu) não move o foco de ninguém.
  useEffect(() => {
    if (lastValue.current === value) return
    lastValue.current = value
    if (!stepperOnly) return
    if (atMin === atMax) return // nenhum travado, ou os dois: não há par para onde ir
    const [locked, free] = atMax ? [plusRef, minusRef] : [minusRef, plusRef]
    if (document.activeElement === locked.current) free.current?.focus()
  }, [value, stepperOnly, atMin, atMax])

  /** Número digitado (se válido) ou o valor atual. */
  const current = () => {
    const typed = draft === null ? Number.NaN : Number.parseInt(draft, 10)
    return Number.isNaN(typed) ? value : typed
  }
  const apply = (n: number) => {
    if (busy) return // o número digitado fica no campo, para valer quando a ação acabar
    setDraft(null)
    if (soldOut) return
    const next = clamp(n)
    if (next !== value) onChange(next)
  }
  const commit = () => {
    if (draft !== null) apply(current())
  }
  /** Clique num botão fora do limite dele. */
  const step = (direction: -1 | 1) => {
    if (busy) return
    // Só botões: sempre 1 por vez, mesmo acima do estoque (sem puxar para o máximo).
    if (stepperOnly) onChange(value + direction)
    else apply(value + direction)
  }

  const stepper = (direction: -1 | 1) => {
    const atLimit = direction < 0 ? atMin : atMax
    return (
      <button
        ref={direction < 0 ? minusRef : plusRef}
        type="button"
        className={stepButton}
        aria-label={direction < 0 ? 'Diminuir quantidade' : 'Aumentar quantidade'}
        aria-disabled={atLimit || busy || undefined}
        aria-describedby={stepperOnly ? describedBy : undefined}
        data-limit={atLimit || undefined}
        onClick={() => !atLimit && step(direction)}
      >
        <Icon name={direction < 0 ? 'minus' : 'plus'} />
      </button>
    )
  }

  const shownValue = stepperOnly ? (
    // <output> é role="status": o leitor anuncia o número novo, com o nome do campo.
    <output
      aria-live="polite"
      className="tnum inline-flex h-11 w-12 items-center justify-center text-base font-semiforte text-texto-primario"
    >
      <span className="sr-only">{label}: </span>
      {value}
    </output>
  ) : (
    <input
      id={inputId}
      name={name}
      type="number"
      inputMode="numeric"
      aria-label={showLabel ? undefined : label}
      aria-describedby={describedBy}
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
  )

  const control = (
    <div
      role={stepperOnly ? 'group' : undefined}
      aria-labelledby={stepperOnly && showLabel ? labelId : undefined}
      aria-label={stepperOnly && !showLabel ? label : undefined}
      className={cn(
        'inline-flex w-fit items-center rounded-controle border border-borda-enfase bg-superficie-cartao',
        !showLabel && className,
      )}
    >
      {stepper(-1)}
      {shownValue}
      {stepper(1)}
    </div>
  )
  const statusText = (
    <p id={statusId} aria-live="polite" className="min-h-5 text-sm text-texto-secundario">
      {status}
    </p>
  )
  const labelClass = 'text-sm font-semiforte text-texto-primario'
  return (
    <div className={cn('flex flex-col gap-1.5', showLabel && className)}>
      {showLabel ? (
        stepperOnly ? (
          <span id={labelId} className={labelClass}>
            {label}
          </span>
        ) : (
          <label htmlFor={inputId} className={labelClass}>
            {label}
          </label>
        )
      ) : null}
      {control}
      {statusText}
    </div>
  )
}
