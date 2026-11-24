import { ExampleSeal } from '@/components/store/ExampleSeal'
import { brand } from '@/lib/brand'
import { envOf, isVisible } from '@/lib/example'
import { LOCALE, TIME_ZONE } from '@/lib/locale'
import type { Footer } from '@/payload-types'
import { cn } from '@/utilities/cn'

type Props = {
  legal: Footer['legal']
  isProduction: boolean
  /** Selo "EXEMPLO" no fluxo do texto, com o fundo da superfície do rodapé (escura na loja, clara no checkout). */
  sealClassName: string
  className?: string
}

/** O ano do © é o de São Paulo (na virada, o servidor em UTC já estaria no ano seguinte). */
const yearFormat = new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, year: 'numeric' })

/**
 * Linha legal do global `footer`, a mesma no rodapé da loja e no do checkout:
 * "© {ano} {loja}" (+ CNPJ, que de exemplo some em produção) e o "Feito com…".
 */
export function LegalLine({ legal, isProduction, sealClassName, className }: Props) {
  const cnpj = legal?.cnpj && isVisible(legal.isExample, envOf(isProduction)) ? legal.cnpj : null
  const year = yearFormat.format(new Date())

  return (
    <div data-slot="legal-line" className={cn('flex flex-wrap gap-3', className)}>
      <p className="flex flex-wrap items-center gap-2">
        <span>
          © {year} {brand.name}
          {cnpj ? ` · CNPJ ${cnpj}` : null}
        </span>
        <ExampleSeal show={cnpj !== null && legal?.isExample === true} className={sealClassName} />
      </p>
      {legal?.madeWith ? <p>{legal.madeWith}</p> : null}
    </div>
  )
}
