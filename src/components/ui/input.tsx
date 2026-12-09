import * as React from 'react'

import { cn } from '@/utilities/cn'

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'border-input bg-background file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground flex min-h-11 w-full min-w-0 rounded-controle border px-3 py-1 text-base transition-[color,box-shadow] duration-(--duracao-curta) ease-(--ease-padrao) file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medio disabled:pointer-events-none disabled:cursor-not-allowed disabled:border-dashed disabled:bg-superficie-elevada disabled:text-texto-desabilitado',
        'aria-invalid:border-destructive',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
