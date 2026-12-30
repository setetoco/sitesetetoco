import type { ReactNode, Ref } from 'react'

import { Icon } from '@/components/ui/icon'
import { cn } from '@/utilities/cn'

/**
 * O aviso dentro de um cartão do checkout (ícone + texto), como o erro de campo: a
 * recusa, a falha de carga, o frete sem cotação. `warning` é o que pede uma ação sem ser
 * erro (o valor mudou, um pagamento sendo conferido); `success`, o pagamento aprovado.
 */
export function CardAlert({
  id,
  ref,
  focusable = false,
  tone = 'error',
  className,
  children,
}: {
  id?: string
  ref?: Ref<HTMLParagraphElement>
  /** Pode receber o foco pelo código (`tabIndex={-1}`: fora do Tab). */
  focusable?: boolean
  tone?: 'error' | 'warning' | 'success'
  className?: string
  children: ReactNode
}) {
  return (
    <p
      id={id}
      ref={ref}
      tabIndex={focusable ? -1 : undefined}
      className={cn(
        'flex items-start gap-1.5 text-sm',
        tone === 'warning'
          ? 'text-feedback-aviso-texto'
          : tone === 'success'
            ? 'text-feedback-sucesso-texto'
            : 'text-feedback-erro-texto',
        className,
      )}
    >
      <Icon name={tone === 'success' ? 'check' : 'alert'} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  )
}
