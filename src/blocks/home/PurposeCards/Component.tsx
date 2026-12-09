import Link from 'next/link'

import { linkHref } from '@/components/Link'
import { StoreImage } from '@/components/store/StoreImage'
import { Icon, type IconName } from '@/components/ui/icon'
import { Illustration } from '@/components/ui/illustration'
import type { PurposeCardsBlock as PurposeCardsData } from '@/payload-types'
import { cn } from '@/utilities/cn'
import { NEW_TAB_NOTICE } from '@/lib/newTab'

/** `id`: o da seção na página (nome do bloco no painel), não o da linha do bloco. */
type Props = Omit<PurposeCardsData, 'id'> & { id?: string | null }

/** Sem destino (página despublicada ou apagada, URL vazia): a loja, o padrão do spec. */
const FALLBACK_HREF = '/shop'

/**
 * Desenho provisório de cada posição (`.fin-card:nth-child(n) .fin-media` de
 * home.html): o gradiente radial do protótipo (pelos tokens) e a ilustração
 * dele, até a foto chegar.
 */
const ART: { gradient: string; icon: IconName }[] = [
  {
    // radial-gradient(80% 90% at 60% 40%, brown-600, brown-800)
    gradient:
      'bg-radial-[80%_90%_at_60%_40%] from-superficie-inversa-realce to-arte-provisoria-escura',
    icon: 'heptagram',
  },
  {
    // radial-gradient(80% 90% at 40% 60%, brown-700, brown-900)
    gradient:
      'bg-radial-[80%_90%_at_40%_60%] from-superficie-inversa-elevada to-superficie-inversa',
    icon: 'shieldCheck',
  },
  {
    // radial-gradient(90% 80% at 60% 60%, terra-500, brown-800)
    gradient:
      'bg-radial-[90%_80%_at_60%_60%] from-arte-provisoria-quente to-arte-provisoria-escura',
    icon: 'candle',
  },
  {
    // radial-gradient(80% 90% at 50% 30%, brown-600, brown-900)
    gradient: 'bg-radial-[80%_90%_at_50%_30%] from-superficie-inversa-realce to-superficie-inversa',
    icon: 'compass',
  },
]

/**
 * "Compre por finalidade" (`.fin` de home.html, L2234–2286): até 4 cartões
 * livres. O título do cartão é o link, esticado sobre o cartão inteiro. Foto
 * pelo uso `category` (4:3); sem foto, o desenho provisório. Sem cartão, o
 * bloco não aparece.
 */
export function PurposeCardsBlock({ id, title, subtitle, cards }: Props) {
  if (!cards?.length) return null
  const headingId = `${id ?? 'finalidade'}-titulo`

  return (
    // mt-2 e mb-12: o `.fin { margin: 8px 0 48px }` do protótipo
    <section
      id={id ?? undefined}
      aria-labelledby={headingId}
      className="mx-auto mt-2 mb-12 w-full max-w-loja px-5"
    >
      <div className="mb-5">
        <h2
          id={headingId}
          className="font-display text-lg font-semiforte text-texto-primario lg:text-xl"
        >
          {title}
        </h2>
        {subtitle ? <p className="mt-1 text-sm text-texto-secundario">{subtitle}</p> : null}
      </div>
      {/* 2 colunas no celular (vão 12 px), 4 a partir de lg (vão 20 px), como o protótipo */}
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-5">
        {cards.map((card, index) => {
          const art = ART[index % ART.length]!
          const image =
            card.image && typeof card.image === 'object' && card.image.cloudinaryPublicId
              ? { publicId: card.image.cloudinaryPublicId, alt: card.image.alt }
              : null
          return (
            <li key={card.id ?? index}>
              {/* .fin-card:hover: sobe 3 px */}
              <article className="group relative flex h-full flex-col overflow-hidden rounded-cartao border border-borda-padrao bg-superficie-cartao transicao-suave hover:-translate-y-0.75 hover:shadow-sobreposto">
                {image ? (
                  <StoreImage usage="category" image={image} fallbackLabel={card.title} />
                ) : (
                  <div
                    aria-hidden
                    data-slot="provisional-art"
                    className={cn(
                      'superficie-escura grid aspect-categoria place-items-center text-destaque-texto-inverso',
                      art.gradient,
                    )}
                  >
                    <Illustration name={art.icon} size="card" />
                  </div>
                )}
                <div className="flex flex-1 flex-col gap-1.5 px-3.5 pt-3 pb-3.5 lg:px-4.5 lg:pt-4 lg:pb-4.5">
                  <h3 className="font-display text-base leading-compacta font-semiforte text-texto-primario lg:text-lg">
                    <Link
                      href={linkHref(card.link ?? {}) ?? FALLBACK_HREF}
                      {...(card.link?.newTab
                        ? { rel: 'noopener noreferrer', target: '_blank' }
                        : {})}
                      className="after:absolute after:inset-0 after:z-link-esticado after:content-['']"
                    >
                      {card.title}
                      {card.link?.newTab ? (
                        <>
                          {' '}
                          <span className="sr-only">{NEW_TAB_NOTICE}</span>
                        </>
                      ) : null}
                    </Link>
                  </h3>
                  {card.text ? (
                    <p className="flex-1 text-sm leading-texto text-texto-secundario">
                      {card.text}
                    </p>
                  ) : null}
                  {card.linkLabel ? (
                    <span className="mt-1 inline-flex items-center gap-1.5 text-sm font-semiforte text-acao-primaria transicao-suave group-hover:text-destaque-texto">
                      {card.linkLabel}
                      <Icon name="arrowRight" />
                    </span>
                  ) : null}
                </div>
              </article>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
