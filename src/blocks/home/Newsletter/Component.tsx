import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Illustration } from '@/components/ui/illustration'
import { envOf, isExampleOnlyVisible } from '@/lib/example'
import type { NewsletterBlock as NewsletterData } from '@/payload-types'

import { NewsletterForm } from './Form.client'

/** Âncora fixa: o teste de produção (tests/perf/home.perf.spec.ts) confere que ela some. */
const SECTION_ID = 'newsletter'

type Props = Omit<NewsletterData, 'id'> & { isProduction: boolean }

/**
 * Newsletter "Assine e ganhe" (`.news` de home.html, L2504–2521): faixa escura
 * antes do rodapé, com o heptagrama de 220 px como marca-d'água no canto
 * (decorativo), texto à esquerda e o formulário à direita (no celular,
 * empilha; a pílula do formulário segue lado a lado, como o protótipo). Bloco
 * só de exemplo: o envio não guarda nada, só mostra a mensagem de sucesso. Nunca em produção, sempre com o selo. Sem título, não
 * aparece.
 */
export function NewsletterBlock({
  kicker,
  title,
  text,
  buttonLabel,
  note,
  successMessage,
  isProduction,
}: Props) {
  if (!isExampleOnlyVisible(envOf(isProduction)) || !title) return null
  const headingId = `${SECTION_ID}-titulo`

  return (
    // mt-2 e mb-14: o `.news { margin: 8px 0 56px }` do protótipo
    <section
      id={SECTION_ID}
      aria-labelledby={headingId}
      className="mx-auto mt-2 mb-14 w-full max-w-loja px-5"
    >
      <div className="superficie-escura relative grid items-center gap-6 overflow-hidden rounded-cartao bg-superficie-inversa px-5.5 py-7 text-texto-inverso lg:grid-cols-[1.1fr_1fr] lg:px-12 lg:py-11">
        {/* .marca-dagua: right -30px, top -34px, opacidade 0,12, traço dourado */}
        <Illustration
          name="heptagram"
          size="watermark"
          className="pointer-events-none absolute -top-8.5 -right-7.5 text-destaque-texto-inverso opacity-12"
        />
        <div className="relative">
          {kicker ? (
            <p className="text-xs font-semiforte tracking-sobretitulo text-destaque-texto-inverso uppercase">
              {kicker}
            </p>
          ) : null}
          <h2
            id={headingId}
            className="mt-2 font-display text-2xl leading-compacta font-semiforte lg:text-3xl"
          >
            {title}
          </h2>
          {text ? <p className="mt-2 max-w-105 text-sm">{text}</p> : null}
        </div>
        <NewsletterForm buttonLabel={buttonLabel} note={note} successMessage={successMessage} />
        <ExampleSeal show className="bg-superficie-inversa-realce" />
      </div>
    </section>
  )
}
