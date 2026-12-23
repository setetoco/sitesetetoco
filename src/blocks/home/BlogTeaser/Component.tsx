import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Icon, type IconName } from '@/components/ui/icon'
import { Illustration } from '@/components/ui/illustration'
import { envOf, isExampleOnlyVisible } from '@/lib/example'
import type { BlogTeaserBlock as BlogTeaserData } from '@/payload-types'
import { cn } from '@/utilities/cn'

/** Âncora fixa: o teste de produção (tests/perf/home.perf.spec.ts) confere que ela some. */
const SECTION_ID = 'blog'

type Props = Omit<BlogTeaserData, 'id'> & { isProduction: boolean }

/**
 * Desenho provisório de cada posição (`.b-card:nth-child(n) .b-media` de
 * home.html): o gradiente radial do protótipo (pelos tokens) e a ilustração dele.
 */
const ART: { gradient: string; icon: IconName }[] = [
  {
    // radial-gradient(80% 90% at 55% 40%, brown-600, brown-800)
    gradient:
      'bg-radial-[80%_90%_at_55%_40%] from-superficie-inversa-realce to-arte-provisoria-escura',
    icon: 'candle',
  },
  {
    // radial-gradient(85% 85% at 45% 55%, terra-500, brown-800)
    gradient:
      'bg-radial-[85%_85%_at_45%_55%] from-arte-provisoria-quente to-arte-provisoria-escura',
    icon: 'heptagram',
  },
  {
    // radial-gradient(80% 90% at 50% 45%, brown-700, brown-900)
    gradient:
      'bg-radial-[80%_90%_at_50%_45%] from-superficie-inversa-elevada to-superficie-inversa',
    icon: 'leaf',
  },
]

/**
 * "Saberes do axé" (`.blog` de home.html, L2454–2502): chamadas de artigos.
 * Bloco só de exemplo (o blog não existe na 1ª venda): nunca em produção,
 * sempre com o selo, e nada nele é link (não haveria para onde ir). O "Ver
 * todos os artigos" do protótipo fica como texto parado, com o mesmo visual
 * (cor, peso e seta) mas sem alvo de toque, hover ou foco: nunca um link para
 * "#" (docs/04-frontend/componentes.md, Componentes 15). Sem artigo, não aparece.
 */
export function BlogTeaserBlock({ title, subtitle, viewAllLabel, posts, isProduction }: Props) {
  if (!isExampleOnlyVisible(envOf(isProduction)) || !posts?.length) return null
  const headingId = `${SECTION_ID}-titulo`

  return (
    // mt-2 e mb-12: o `.blog { margin: 8px 0 48px }` do protótipo
    <section
      id={SECTION_ID}
      aria-labelledby={headingId}
      className="mx-auto mt-2 mb-12 w-full max-w-loja px-5"
    >
      <div className="mb-5 flex flex-wrap items-center gap-3 lg:flex-nowrap lg:gap-6">
        <div className="w-full lg:w-auto">
          <div className="flex items-center gap-3">
            <h2
              id={headingId}
              className="font-display text-lg font-semiforte text-texto-primario lg:text-xl"
            >
              {title}
            </h2>
            <ExampleSeal show className="static shrink-0" />
          </div>
          {subtitle ? <p className="mt-1 text-sm text-texto-secundario">{subtitle}</p> : null}
        </div>
        {viewAllLabel ? (
          <span
            data-slot="view-all-text"
            className="ml-auto inline-flex items-center gap-1.5 text-sm font-semiforte whitespace-nowrap text-texto-secundario"
          >
            {viewAllLabel}
            <Icon name="arrowRight" />
          </span>
        ) : null}
      </div>
      {/* 1 coluna no celular (vão 12 px), 3 a partir de lg (vão 20 px), como o protótipo */}
      <ul className="grid gap-3 lg:grid-cols-3 lg:gap-5">
        {posts.map((post, index) => {
          const art = ART[index % ART.length]!
          return (
            <li key={post.id ?? index}>
              <article className="flex h-full flex-col overflow-hidden rounded-cartao border border-borda-padrao bg-superficie-cartao">
                <div
                  aria-hidden
                  data-slot="provisional-art"
                  className={cn(
                    'superficie-escura grid aspect-blog place-items-center text-destaque-texto-inverso',
                    art.gradient,
                  )}
                >
                  <Illustration name={art.icon} size="card" />
                </div>
                <div className="flex flex-1 flex-col gap-2 px-4 pt-4 pb-4.5 lg:px-4.5">
                  {post.tag ? (
                    <span className="text-mini font-semiforte tracking-marcador text-destaque-texto uppercase">
                      {post.tag}
                    </span>
                  ) : null}
                  <h3 className="font-display text-base leading-compacta font-semiforte text-texto-primario lg:text-lg">
                    {post.title}
                  </h3>
                  {post.excerpt ? (
                    <p className="flex-1 text-sm leading-texto text-texto-secundario">
                      {post.excerpt}
                    </p>
                  ) : null}
                  {post.meta ? <p className="text-xs text-texto-secundario">{post.meta}</p> : null}
                </div>
              </article>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
