import { CMSLink, linkHref } from '@/components/Link'
import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Price } from '@/components/store/Price'
import { StoreImage } from '@/components/store/StoreImage'
import { Icon } from '@/components/ui/icon'
import { Illustration } from '@/components/ui/illustration'
import { envOf, isVisible } from '@/lib/example'
import type { EditorialStoryBlock as EditorialStoryData } from '@/payload-types'

/** `id`: o da seção na página (nome do bloco no painel), não o da linha do bloco. */
type Props = Omit<EditorialStoryData, 'id'> & { id?: string | null; isProduction: boolean }

/**
 * "A história por trás" (`.story` de home.html, L2288–2306): texto à esquerda
 * e foto à direita (no celular, a foto vem primeiro). Sem foto, o desenho
 * provisório (o gradiente do protótipo e as contas da guia em 110 px). Os dois
 * links são opcionais: só aparecem com texto e destino. Exemplo marcado só
 * aparece no desenvolvimento, com o selo. Sem título, o bloco não aparece.
 */
export function EditorialStoryBlock({
  id,
  kicker,
  title,
  text,
  priceFromCents,
  primaryLink,
  secondaryLink,
  image,
  isExample,
  isProduction,
}: Props) {
  if (!title || !isVisible(isExample, envOf(isProduction))) return null
  const headingId = `${id ?? 'historia'}-titulo`
  const photo =
    image && typeof image === 'object' && image.cloudinaryPublicId
      ? { publicId: image.cloudinaryPublicId, alt: image.alt }
      : null
  const hasPrimary = Boolean(primaryLink?.label && linkHref(primaryLink))
  const hasSecondary = Boolean(secondaryLink?.label && linkHref(secondaryLink))

  return (
    // mt-2 e mb-12: o `.story { margin: 8px 0 48px }` do protótipo
    <section
      id={id ?? undefined}
      aria-labelledby={headingId}
      className="mx-auto mt-2 mb-12 w-full max-w-loja px-5"
    >
      <div className="relative grid overflow-hidden rounded-cartao bg-superficie-elevada lg:min-h-95 lg:grid-cols-[1.05fr_1fr]">
        <div className="flex flex-col justify-center gap-3.5 px-6 pt-7 pb-8 lg:px-12 lg:py-13">
          {kicker ? (
            <p className="text-xs font-semiforte tracking-sobretitulo text-destaque-texto uppercase">
              {kicker}
            </p>
          ) : null}
          <h2
            id={headingId}
            className="max-w-105 font-display text-2xl leading-titulo font-semiforte text-texto-primario lg:text-3xl"
          >
            {title}
          </h2>
          {text ? <p className="max-w-110 text-base text-texto-secundario">{text}</p> : null}
          {typeof priceFromCents === 'number' ? (
            <p className="text-sm text-texto-secundario">
              a partir de{' '}
              <strong className="text-lg font-semiforte text-texto-primario">
                <Price cents={priceFromCents} />
              </strong>
            </p>
          ) : null}
          {hasPrimary || hasSecondary ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-5 gap-y-2">
              {hasPrimary ? <CMSLink {...primaryLink} appearance="primary" size="md" /> : null}
              {hasSecondary ? (
                <CMSLink
                  {...secondaryLink}
                  className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semiforte text-acao-primaria transicao-suave hover:text-destaque-texto"
                >
                  <Icon name="arrowRight" />
                </CMSLink>
              ) : null}
            </div>
          ) : null}
        </div>
        {/* no celular, a foto vem primeiro, com 220 px de altura (.story-media) */}
        <div className="relative order-first min-h-55 lg:order-none">
          {photo ? (
            <StoreImage
              usage="editorial"
              image={photo}
              fallbackLabel={title}
              className="absolute inset-0"
            />
          ) : (
            // .story-media: radial-gradient(85% 85% at 45% 45%, terra-500, brown-800)
            <div
              aria-hidden
              data-slot="provisional-art"
              className="superficie-escura absolute inset-0 grid place-items-center bg-radial-[85%_85%_at_45%_45%] from-arte-provisoria-quente to-arte-provisoria-escura text-destaque-texto-inverso"
            >
              <Illustration name="beads" size="panel" />
            </div>
          )}
        </div>
        <ExampleSeal show={isExample === true} />
      </div>
    </section>
  )
}
