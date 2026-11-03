import { Button } from '@/components/ui/button'

import { contrastRatio } from '../../../../../scripts/contrast/wcag.ts'
import { Section } from './Section'

function ratio(tokens: ReadonlyMap<string, string>, a: string, b: string): string {
  const fa = tokens.get(a)
  const fb = tokens.get(b)
  if (!fa || !fb) return '—'
  return `${contrastRatio(fa, fb).toFixed(2).replace('.', ',')}:1`
}

/** CTA dourado único da loja e o contraste medido dos seus pares. */
export function CtaSection({ tokens }: { tokens: ReadonlyMap<string, string> }) {
  const pairs = [
    ['Texto sobre o botão', 'texto-sobre-destaque', 'acao-destaque-forte'],
    ['Texto sobre o hover', 'texto-sobre-destaque', 'acao-destaque-forte-hover'],
    ['Botão sobre o fundo da página', 'acao-destaque-forte', 'superficie-base'],
  ] as const
  return (
    <Section id="cta" title="Botão dourado">
      <p className="max-w-prose text-base text-texto-secundario">
        Ação de destaque da loja (escolha do dono). O texto é identificado pela palavra, não pela
        borda do botão.
      </p>
      <figure className="flex max-w-md flex-col gap-4 rounded-controle bg-superficie-cartao p-5 shadow-elevado">
        <figcaption className="flex flex-col gap-1">
          <code className="font-codigo text-base font-semiforte text-texto-primario">
            acao-destaque-forte
          </code>
          <span className="text-sm text-texto-secundario">
            Hover: <code className="font-codigo">acao-destaque-forte-hover</code>
          </span>
        </figcaption>
        <div className="flex flex-col gap-3">
          <Button variant="highlight" size="lg" className="w-full">
            Adicionar ao carrinho
          </Button>
          <Button variant="highlight" size="md" className="w-full">
            Continuar para o pagamento
          </Button>
        </div>
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm text-texto-secundario">
          {pairs.map(([label, fg, bg]) => (
            <div key={label} className="contents">
              <dt>{label}</dt>
              <dd className="tnum font-semiforte text-texto-primario">{ratio(tokens, fg, bg)}</dd>
            </div>
          ))}
        </dl>
      </figure>
    </Section>
  )
}
