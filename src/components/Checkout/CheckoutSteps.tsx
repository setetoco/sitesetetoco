import Link from 'next/link'
import { Fragment } from 'react'

import { Icon } from '@/components/ui/icon'
import { cn } from '@/utilities/cn'

type Step = 'entrega' | 'pagamento'

/** Ordem da compra: o Carrinho já passou quando o checkout abre. */
const STEPS = [
  { key: 'carrinho', label: 'Carrinho', href: '/carrinho' },
  { key: 'entrega', label: 'Entrega', href: '/checkout/entrega' },
  { key: 'pagamento', label: 'Pagamento', href: null },
] as const

const dot =
  'grid size-6.5 shrink-0 place-items-center rounded-pill border-[1.5px] text-xs font-semiforte'

/**
 * Etapas da compra (`.steps` de docs/prototypes/checkout-entrega.html):
 * concluída = visto verde e link de volta; atual = dourado com brilho e
 * `aria-current="step"`; próxima = número. No celular o nome da etapa
 * concluída sai da tela (fica para o leitor de tela) e o link é o círculo,
 * com alvo de 44 px. O respiro de cima desconta a altura do alvo de 44 px,
 * para as etapas ficarem onde o protótipo as põe.
 */
export function CheckoutSteps({ current }: { current: Step }) {
  const currentIndex = STEPS.findIndex((step) => step.key === current)

  return (
    <nav
      aria-label="Etapas da compra"
      className="mx-auto max-w-estreito px-3.5 pt-2 sm:px-5 sm:pt-3.5"
    >
      <ol className="flex items-center text-sm text-texto-secundario">
        {STEPS.map((step, index) => {
          const done = index < currentIndex
          const isCurrent = index === currentIndex
          return (
            <Fragment key={step.key}>
              {index > 0 ? (
                <li
                  aria-hidden
                  className={cn(
                    'mx-1.5 h-[1.5px] min-w-3 flex-1 sm:mx-3 sm:min-w-6',
                    index <= currentIndex ? 'bg-feedback-sucesso-texto' : 'bg-borda-padrao',
                  )}
                />
              ) : null}
              <li
                aria-current={isCurrent ? 'step' : undefined}
                className={cn(
                  'flex items-center gap-2 whitespace-nowrap',
                  (done || isCurrent) && 'text-texto-primario',
                  isCurrent && 'font-semiforte',
                )}
              >
                {done && step.href ? (
                  <Link
                    href={step.href}
                    className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-controle underline-offset-4 hover:underline"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        dot,
                        'border-feedback-sucesso-texto bg-feedback-sucesso-texto text-texto-inverso',
                      )}
                    >
                      <Icon name="check" />
                    </span>
                    <span className="max-sm:sr-only">{step.label}</span>
                    <span className="sr-only"> (concluída)</span>
                  </Link>
                ) : (
                  <>
                    <span
                      aria-hidden
                      className={cn(
                        dot,
                        isCurrent
                          ? 'border-acao-destaque-forte bg-acao-destaque-forte text-texto-sobre-destaque shadow-halo'
                          : 'border-borda-padrao bg-superficie-cartao',
                      )}
                    >
                      {index + 1}
                    </span>
                    <span>{step.label}</span>
                  </>
                )}
              </li>
            </Fragment>
          )
        })}
      </ol>
    </nav>
  )
}
