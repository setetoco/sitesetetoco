'use client'

import * as React from 'react'
import * as LabelPrimitive from '@radix-ui/react-label'

import { cn } from '@/utilities/cn'

function Label({ className, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        'flex items-center gap-2 font-texto text-sm text-texto-primario leading-compacta select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:text-texto-desabilitado peer-disabled:cursor-not-allowed peer-disabled:text-texto-desabilitado',
        className,
      )}
      {...props}
    />
  )
}

export { Label }
