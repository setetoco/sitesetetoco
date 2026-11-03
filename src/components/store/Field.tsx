import { CircleAlert } from 'lucide-react'
import React from 'react'

import { cn } from '@/utilities/cn'

type Props = Omit<React.ComponentProps<'input'>, 'id'> & {
  id: string
  label: string
  hint?: string
  /** Mensagem: o que houve + como resolver, sem culpar. */
  error?: string
}

/** Rótulo visível acima; dica e erro ligados por aria-describedby (docs/design.md, Formulários). */
export function Field({ id, label, hint, error, className, ...props }: Props) {
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-semiforte text-texto-primario">
        {label}
      </label>
      {hint ? (
        <p id={hintId} className="text-sm text-texto-secundario">
          {hint}
        </p>
      ) : null}
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          'min-h-11 w-full rounded-controle border border-borda-enfase bg-superficie-cartao px-3 text-base text-texto-primario transicao-suave',
          'aria-invalid:border-2 aria-invalid:border-feedback-erro-texto',
        )}
        {...props}
      />
      {error ? (
        <p id={errorId} className="flex items-start gap-1.5 text-sm text-feedback-erro-texto">
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  )
}
