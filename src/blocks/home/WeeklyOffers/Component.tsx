import Link from 'next/link'

import { ExampleProductCard } from '@/blocks/home/ExampleProductCard'
import { Icon } from '@/components/ui/icon'
import { envOf, isExampleOnlyVisible } from '@/lib/example'
import type { WeeklyOffersBlock as WeeklyOffersData } from '@/payload-types'

/** Âncora fixa: o teste de produção (tests/perf/home.perf.spec.ts) confere que ela some. */
const SECTION_ID = 'ofertas'

type Props = Omit<WeeklyOffersData, 'id'> & { isProduction: boolean }

/**
 * "Ofertas da semana" (`.of` de home.html, L2308–2410): bloco só de exemplo,
 * com os cartões do protótipo (`ExampleProductCard`, cada um com o selo) e a
 * barra honesta de vendidos (nunca contagem regressiva). Nunca em produção;
 * sem cartão, não aparece.
 */
export function WeeklyOffersBlock({ title, viewAllLabel, cards, isProduction }: Props) {
  if (!isExampleOnlyVisible(envOf(isProduction)) || !cards?.length) return null
  const headingId = `${SECTION_ID}-titulo`
  // "Ofertas <em>da semana</em>": da 2ª palavra em diante, em destaque
  const [first = '', ...rest] = title.split(' ')

  return (
    // mt-2 e mb-12: o `.of { margin: 8px 0 48px }` do protótipo
    <section
      id={SECTION_ID}
      aria-labelledby={headingId}
      className="mx-auto mt-2 mb-12 w-full max-w-loja px-5"
    >
      <div className="mb-5 flex flex-wrap items-center gap-3 lg:flex-nowrap lg:gap-6">
        <h2
          id={headingId}
          className="w-full font-display text-lg font-semiforte text-texto-primario lg:w-auto lg:text-xl"
        >
          {first}
          {rest.length ? (
            <>
              {' '}
              <span className="text-destaque-texto">{rest.join(' ')}</span>
            </>
          ) : null}
        </h2>
        {viewAllLabel ? (
          <Link
            href="/shop"
            className="ml-auto inline-flex min-h-11 items-center gap-1.5 text-sm font-semiforte whitespace-nowrap text-texto-secundario transicao-suave hover:text-destaque-texto"
          >
            {viewAllLabel}
            <Icon name="arrowRight" />
          </Link>
        ) : null}
      </div>
      {/* 2 colunas no celular (vão 12 px), 4 a partir de lg (vão 20 px), como o protótipo */}
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-5">
        {cards.map(({ discountLabel, sold, total, ...card }, index) => (
          <li key={card.id ?? index}>
            <ExampleProductCard
              card={{ ...card, badge: discountLabel }}
              soldCount={
                typeof sold === 'number' && typeof total === 'number' && total > 0
                  ? { sold, total }
                  : null
              }
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
