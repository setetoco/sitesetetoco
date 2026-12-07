import { useId, type ReactNode } from 'react'

import { cn } from '@/utilities/cn'

import { CARD } from '../CheckoutStepLayout'

/**
 * A entrada de cada cartão quando a tela fica pronta (`ck-rise`, `entrada-<n>` de
 * tokens.css): um depois do outro; o resumo da `DeliveryStep` é o 4º.
 */
const ENTRY = { '01': 'entrada-0', '02': 'entrada-1', '03': 'entrada-2' } as const

/** Cartão numerado do formulário (`.card` de checkout-entrega.html); o número é decorativo. */
function Card({
  step,
  title,
  intro,
  children,
}: {
  step: keyof typeof ENTRY
  title: string
  intro: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={cn(CARD, ENTRY[step])}>
      <h2
        id={id}
        className="flex items-center gap-3 font-display text-xl font-semiforte leading-titulo text-balance text-texto-primario"
      >
        <span
          aria-hidden
          className="grid size-7.5 shrink-0 place-items-center rounded-controle border border-borda-destaque bg-linear-135 from-superficie-elevada to-superficie-base font-texto text-xs font-forte tracking-marcador text-destaque-texto"
        >
          {step}
        </span>
        {title}
      </h2>
      <p className="mt-1.5 mb-4.5 text-sm text-pretty text-texto-secundario sm:ml-10.5">{intro}</p>
      {children}
    </section>
  )
}

export { Card }
