import { CircleAlert } from 'lucide-react'
import React from 'react'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/utilities/cn'

type Props = Omit<React.ComponentProps<'input'>, 'id'> & {
  id: string
  label: string
  hint?: string
  /** Mensagem: o que houve + como resolver, sem culpar. */
  error?: string
}

/**
 * Campo da loja sobre a base shadcn (ui/label + ui/input). Rótulo visível acima;
 * dica e erro ligados por aria-describedby. `className` vai para o bloco do campo.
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
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  // Soma os ids de quem usa com os do campo: o erro nunca perde a ligação.
  const describedBy = [ownDescribedBy, hintId, errorId].filter(Boolean).join(' ') || undefined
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
      <Input
        {...props}
        id={id}
        aria-invalid={error ? true : ownInvalid}
        aria-describedby={describedBy}
        className={cn(
          'h-auto min-h-11 rounded-controle border-borda-enfase bg-superficie-cartao px-3 py-2 text-base text-texto-primario shadow-none transicao-suave md:text-base',
          // Erro: contorno de 2px sem mudar o tamanho (borda + anel interno).
          'aria-invalid:border-feedback-erro-texto aria-invalid:ring-1 aria-invalid:ring-inset aria-invalid:ring-feedback-erro-texto',
        )}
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
