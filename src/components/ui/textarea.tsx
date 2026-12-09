import * as React from 'react'

import { cn } from '@/utilities/cn'

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'border-input placeholder:text-muted-foreground aria-invalid:border-destructive flex field-sizing-content min-h-16 w-full rounded-controle border bg-transparent px-3 py-2 text-base transition-[color,box-shadow] duration-(--duracao-curta) ease-(--ease-padrao) disabled:cursor-not-allowed disabled:border-dashed disabled:bg-superficie-elevada disabled:text-texto-desabilitado',
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
