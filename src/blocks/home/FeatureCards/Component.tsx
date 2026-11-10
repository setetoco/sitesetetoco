import Link from 'next/link'
import type { ReactNode } from 'react'

import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Price } from '@/components/store/Price'
import { Icon, type IconName } from '@/components/ui/icon'
import { getCatalog } from '@/lib/catalog/load'
import { envOf, isVisible } from '@/lib/example'
import { productHref } from '@/lib/product/href'
import type { FeatureCardsBlock as FeatureCardsData } from '@/payload-types'
import { cn } from '@/utilities/cn'

/** `id`: o da seção na página (nome do bloco no painel), não o da linha do bloco. */
type Props = Omit<FeatureCardsData, 'id'> & { id?: string | null; isProduction: boolean }

/**
 * Visual de cada posição (`.hp-card.c1/.c2/.c3` de home.html): escuro, cartão
 * com borda e creme, cada um com o ícone do protótipo no disco.
 */
const LOOKS: {
  card: string
  kicker: string
  price: string
  link: string
  disc: string
  icon: IconName
}[] = [
  {
    card: 'superficie-escura bg-superficie-inversa text-texto-inverso',
    kicker: 'text-texto-inverso',
    price: 'text-destaque-texto-inverso',
    link: 'text-destaque-texto-inverso',
    disc: 'bg-superficie-inversa-realce text-destaque-texto-inverso',
    icon: 'heptagram',
  },
  {
    card: 'border border-borda-padrao bg-superficie-cartao text-texto-primario',
    kicker: 'text-texto-secundario',
    price: 'text-destaque-texto',
    link: 'text-acao-primaria',
    disc: 'bg-superficie-elevada text-acao-primaria',
    icon: 'gem',
  },
  {
    card: 'bg-superficie-elevada text-texto-primario',
    kicker: 'text-texto-secundario',
    price: 'text-destaque-texto',
    link: 'text-acao-primaria',
    disc: 'bg-superficie-cartao text-acao-primaria',
    icon: 'candle',
  },
]

/**
 * Cartões de destaque abaixo do hero (`.hero-products` de home.html,
 * L2037–2066). Cartão real aponta para um produto: o link vem dele e o preço
 * "a partir de" vem do catálogo cacheado (`getCatalog`, o mesmo da loja: o
 * `lowestPriceCents` sobre todas as variações publicadas; o produto populado
 * traz só as 10 primeiras do join, e a mais barata pode ficar de fora). Produto
 * fora do catálogo (sem preço vendável, desativado) fica sem preço, nunca com o
 * fixo (seria preço inventado, Pronto 4). Cartão de exemplo (sem produto, preço
 * fixo) só aparece no desenvolvimento, com o selo, sem ler o catálogo. Cartão
 * real sem produto (apagado, despublicado) sai; sem cartão visível, o bloco
 * não aparece.
 */
export async function FeatureCardsBlock({ id, cards, isProduction }: Props) {
  const env = envOf(isProduction)
  const visible = (cards ?? []).flatMap((card) => {
    if (!isVisible(card.isExample, env)) return []
    const product = card.product && typeof card.product === 'object' ? card.product : null
    if (!product && !card.isExample) return []
    return [{ card, product }]
  })
  if (visible.length === 0) return null
  // Uma leitura (cacheada) para todos os cartões, e só com algum produto.
  const catalog = visible.some(({ product }) => product) ? await getCatalog() : null
  const shown = visible.map(({ card, product }) => {
    // Com produto, o preço é só o dele (fora do catálogo, nenhum); o fixo é do cartão sem produto.
    const cents = product
      ? (catalog?.items.find((item) => item.id === product.id)?.cents ?? null)
      : (card.priceFromCents ?? null)
    return { ...card, href: product ? productHref(product.slug) : null, cents }
  })

  return (
    // mb-10: os 40 px do `.hero-products` do protótipo até a seção seguinte
    <div
      id={id ?? undefined}
      className="mx-auto mb-10 grid w-full max-w-loja gap-5 px-5 lg:grid-cols-3"
    >
      {shown.map((card, index) => {
        const look = LOOKS[index % LOOKS.length]!
        const className = cn(
          'relative flex items-center justify-between gap-3.5 rounded-cartao p-6 lg:min-h-37.5',
          look.card,
        )
        const body: ReactNode = (
          <>
            <div className="flex flex-col">
              {card.kicker ? (
                <span
                  className={cn(
                    'mb-1 text-mini font-semiforte tracking-sobretitulo uppercase',
                    look.kicker,
                  )}
                >
                  {card.kicker}
                </span>
              ) : null}
              <h2 className="mb-1 font-display text-lg leading-compacta font-semiforte">
                {card.title}
              </h2>
              {card.cents !== null ? (
                <span className="mb-2.5 text-sm">
                  a partir de{' '}
                  <strong className={cn('text-base font-semiforte', look.price)}>
                    <Price cents={card.cents} />
                  </strong>
                </span>
              ) : null}
              {card.linkLabel ? (
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 text-sm font-semiforte',
                    look.link,
                  )}
                >
                  {card.linkLabel}
                  <Icon name="arrowRight" />
                </span>
              ) : null}
            </div>
            <span
              aria-hidden
              className={cn('grid size-21 shrink-0 place-items-center rounded-pill', look.disc)}
            >
              <Icon name={look.icon} size="lg" />
            </span>
            <ExampleSeal show={card.isExample === true} />
          </>
        )
        return card.href ? (
          <Link key={card.id ?? index} href={card.href} className={className}>
            {body}
          </Link>
        ) : (
          <div key={card.id ?? index} className={className}>
            {body}
          </div>
        )
      })}
    </div>
  )
}
