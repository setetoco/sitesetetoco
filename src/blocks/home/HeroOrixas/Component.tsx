import Link from 'next/link'

import { CMSLink, linkHref } from '@/components/Link'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { SHOWCASE_ID, type ShowcaseMode } from '@/lib/showcase'
import type { HeroOrixasBlock as HeroOrixasData } from '@/payload-types'

import { type HeroSlide, HeroSlides } from './Slides.client'

/** Rótulo do botão principal: "mais vendidos" só com vendas de verdade (no sorteio seria número inventado). */
export function heroPrimaryLabel(mode: ShowcaseMode): string {
  return mode === 'bestSellers' ? 'Ver mais vendidos' : 'Ver destaques'
}

/** Destino fixo do botão principal: o bloco de produtos da própria home (decisão do spec; não se edita no painel). */
const SHOWCASE_ANCHOR = `#${SHOWCASE_ID}`

type Props = Omit<HeroOrixasData, 'id'> & {
  /** O da seção na página (nome do bloco no painel), não o da linha do bloco. */
  id?: string | null
  /** A página tem o bloco de produtos: só então o botão principal aparece. */
  hasShowcase: boolean
  showcaseMode: ShowcaseMode
}

/** Slides com o Orixá populado (apagado ou sem dados: o slide não tem rótulo e sai). */
function toSlides(slides: Props['slides']): HeroSlide[] {
  return (slides ?? []).flatMap(({ id, orixa, image }) => {
    if (!orixa || typeof orixa !== 'object') return []
    const photo =
      image && typeof image === 'object' && image.cloudinaryPublicId
        ? { publicId: image.cloudinaryPublicId, alt: image.alt }
        : undefined
    return [
      {
        key: id ?? String(orixa.id),
        name: orixa.title,
        throne: orixa.throne ?? null,
        image: photo,
      },
    ]
  })
}

/**
 * O hero aparece (e leva o `h1` da página)? Só com título e ao menos um slide
 * com Orixá. A página usa isto para pôr um `h1` oculto quando o hero falta.
 */
export function heroRenders({ title, slides }: Pick<HeroOrixasData, 'title' | 'slides'>) {
  return Boolean(title) && toSlides(slides).length > 0
}

/**
 * Hero da home (`.hero` de home.html, L1926–2036): texto fixo à esquerda com o
 * único `h1` da página e, à direita, o carrossel dos Orixás (no celular,
 * empilha: texto em cima). Sem título ou sem slide, não aparece.
 */
export function HeroOrixasBlock({
  id,
  kicker,
  title,
  text,
  secondaryLink,
  slides,
  hasShowcase,
  showcaseMode,
}: Props) {
  if (!heroRenders({ title, slides })) return null
  const shown = toSlides(slides)
  const hasSecondary = Boolean(secondaryLink?.label && linkHref(secondaryLink))

  return (
    // mb-5: os 20 px do `.hero` do protótipo até os cartões de destaque
    <section
      id={id ?? undefined}
      aria-label="Destaque da loja"
      className="mx-auto mb-5 w-full max-w-loja px-5"
    >
      {/* minmax(0, …): senão a coluna mede o conteúdo mínimo do carrossel (a fila dos slides) */}
      <div className="superficie-escura grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-cartao bg-superficie-inversa text-texto-inverso lg:min-h-altura-hero lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="flex flex-col justify-center gap-4 px-6 pt-8 pb-6 lg:px-12 lg:py-13">
          {kicker ? (
            <p className="text-xs font-semiforte tracking-sobretitulo text-destaque-texto-inverso uppercase">
              {kicker}
            </p>
          ) : null}
          {/* clamp(26px, 3.4vw, 40px) de home.html: 24 → 30 (lg) → 40 px (xl) */}
          <h1 className="max-w-105 font-display text-2xl leading-titulo font-semiforte lg:text-3xl xl:text-4xl">
            {title}
          </h1>
          {text ? <p className="max-w-100 text-base">{text}</p> : null}
          {hasShowcase || hasSecondary ? (
            <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2">
              {hasShowcase ? (
                // o dourado da tela (docs/04-frontend/componentes.md, Componentes 2: no máximo 1),
                // em pílula como o `.hero-cta` (padding 13 × 28 px)
                <Button asChild variant="highlight" size="md" className="rounded-pill px-7">
                  <Link href={SHOWCASE_ANCHOR}>{heroPrimaryLabel(showcaseMode)}</Link>
                </Button>
              ) : null}
              {hasSecondary ? (
                <CMSLink
                  {...secondaryLink}
                  className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semiforte text-destaque-texto-inverso hover:underline"
                >
                  <Icon name="arrowRight" />
                </CMSLink>
              ) : null}
            </div>
          ) : null}
        </div>
        <HeroSlides slides={shown} className="h-altura-hero-movel lg:h-auto" />
      </div>
    </section>
  )
}
