'use client'

import * as React from 'react'
import * as CheckboxPrimitive from '@radix-ui/react-checkbox'

import { cn } from '@/utilities/cn'
import { Icon } from '@/components/ui/icon'

function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        // Área de toque de 48 px sem aumentar o visual (16 px + 16 px de cada lado; ≥ 44 com folga).
        "relative after:absolute after:-inset-4 after:content-['']",
        'peer border-input data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=checked]:border-primary aria-invalid:border-destructive size-4 shrink-0 rounded-miudo border transition-shadow duration-(--duracao-curta) ease-(--ease-padrao) disabled:cursor-not-allowed disabled:border-dashed disabled:border-borda-enfase disabled:bg-superficie-elevada',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="flex items-center justify-center text-current transition-none"
      >
        <Icon name="check" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
