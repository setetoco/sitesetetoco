import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Icon } from '@/components/ui/icon'
import { envOf, isExampleOnlyVisible } from '@/lib/example'
import type { SocialProofBlock as SocialProofData } from '@/payload-types'

/** Âncora fixa: o teste de produção (tests/perf/home.perf.spec.ts) confere que ela some. */
const SECTION_ID = 'prova-social'

type Props = Omit<SocialProofData, 'id'> & { isProduction: boolean }

/**
 * "Quem compra, recomenda" (`.social` de home.html, L2412–2452): faixa escura
 * com os números da loja e os depoimentos. Bloco só de exemplo (números e
 * depoimentos do protótipo): nunca em produção, sempre com o selo: no canto da
 * faixa escura (fundo de realce, para se destacar dela) ou, sem números, numa
 * linha própria acima dos depoimentos (nunca flutuando sobre um cartão claro).
 * O título só existe para o leitor de tela, como no protótipo. Sem número nem
 * depoimento, não aparece.
 */
export function SocialProofBlock({ title, stats, testimonials, isProduction }: Props) {
  if (!isExampleOnlyVisible(envOf(isProduction))) return null
  if (!stats?.length && !testimonials?.length) return null
  const headingId = `${SECTION_ID}-titulo`

  return (
    // mt-2 e mb-12: o `.social { margin: 8px 0 48px }` do protótipo
    <section
      id={SECTION_ID}
      aria-labelledby={headingId}
      className="mx-auto mt-2 mb-12 w-full max-w-loja px-5"
    >
      <h2 id={headingId} className="sr-only">
        {title}
      </h2>
      {stats?.length ? (
        <div className="superficie-escura relative mb-5 overflow-hidden rounded-cartao bg-superficie-inversa">
          <ul className="grid grid-cols-2 gap-x-2 gap-y-5 px-4 py-6 text-center lg:grid-cols-4 lg:gap-4 lg:px-6 lg:py-8">
            {stats.map((stat, index) => (
              <li key={stat.id ?? index} className="flex flex-col gap-1">
                <span className="font-display text-2xl font-semiforte text-destaque-texto-inverso lg:text-3xl">
                  {stat.value}
                </span>
                <span className="text-xs text-texto-inverso">{stat.label}</span>
              </li>
            ))}
          </ul>
          <ExampleSeal show className="bg-superficie-inversa-realce" />
        </div>
      ) : (
        <div className="mb-3 flex justify-end">
          <ExampleSeal show className="static" />
        </div>
      )}
      {testimonials?.length ? (
        <ul className="grid gap-3 lg:grid-cols-3 lg:gap-5">
          {testimonials.map((item, index) => (
            <li key={item.id ?? index}>
              <figure className="flex h-full flex-col gap-2.5 rounded-cartao border border-borda-padrao bg-superficie-cartao p-5.5">
                <span role="img" aria-label="5 de 5 estrelas" className="flex gap-0.5">
                  {Array.from({ length: 5 }, (_, star) => (
                    <Icon key={star} name="star" className="text-destaque-texto" />
                  ))}
                </span>
                <blockquote className="flex-1 text-sm leading-texto text-texto-secundario">
                  “{item.quote}”
                </blockquote>
                <figcaption className="text-sm font-semiforte text-texto-primario">
                  {item.name}
                  {item.place ? (
                    <small className="mt-0.5 block text-xs font-regular text-texto-secundario">
                      {item.place}
                    </small>
                  ) : null}
                </figcaption>
              </figure>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
