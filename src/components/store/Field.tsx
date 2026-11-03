import { CircleAlert } from 'lucide-react'
import React from 'react'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/utilities/cn'

type ShellProps = {
  id: string
  label: string
  hint?: string
  /** Mensagem: o que houve + como resolver, sem culpar. */
  error?: string
  className?: string
  /** Ids de descrição que quem usa já tinha (somados aos do campo). */
  describedBy?: string
  /** Recebe os atributos que ligam o controle ao rótulo, à dica e ao erro. */
  children: (a11y: {
    id: string
    'aria-describedby'?: string
    'aria-invalid'?: true
  }) => React.ReactNode
}

/** Visual do controle de texto da loja (Field e BrField). */
export const fieldControlClass = cn(
  'h-auto min-h-11 rounded-controle border-borda-enfase bg-superficie-cartao px-3 py-2 text-base text-texto-primario shadow-none transicao-suave md:text-base',
  // Erro: contorno de 2px sem mudar o tamanho (borda + anel interno).
  'aria-invalid:border-feedback-erro-texto aria-invalid:ring-1 aria-invalid:ring-inset aria-invalid:ring-feedback-erro-texto',
)

/** Rótulo visível acima; dica e erro ligados ao controle por aria-describedby. */
export function FieldShell({
  id,
  label,
  hint,
  error,
  className,
  describedBy,
  children,
}: ShellProps) {
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  // Soma os ids de quem usa com os do campo: o erro nunca perde a ligação.
  const ids = [describedBy, hintId, errorId].filter(Boolean).join(' ') || undefined
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={id} className="font-texto text-sm font-semiforte text-texto-primario">
        {label}
      </Label>
      {hint ? (
        <p id={hintId} className="text-sm text-texto-secundario">
          {hint}
        </p>
      ) : null}
      {children({ id, 'aria-describedby': ids, ...(error ? { 'aria-invalid': true } : {}) })}
      {error ? (
        <p id={errorId} className="flex items-start gap-1.5 text-sm text-feedback-erro-texto">
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  )
}

type Props = Omit<React.ComponentProps<'input'>, 'id'> & {
  id: string
  label: string
  hint?: string
  /** Mensagem: o que houve + como resolver, sem culpar. */
  error?: string
}

/**
 * Campo da loja sobre a base shadcn (ui/label + ui/input). `className` vai
 * para o bloco do campo.
 */
export function Field({
  id,
  label,
  hint,
  error,
  className,
  'aria-describedby': ownDescribedBy,
  'aria-invalid': ownInvalid,
  ...props
}: Props) {
  return (
    <FieldShell
      id={id}
      label={label}
      hint={hint}
      error={error}
      className={className}
      describedBy={ownDescribedBy}
    >
      {(a11y) => (
        <Input
          {...props}
          {...a11y}
          aria-invalid={a11y['aria-invalid'] ?? ownInvalid}
          className={fieldControlClass}
        />
      )}
    </FieldShell>
  )
}
