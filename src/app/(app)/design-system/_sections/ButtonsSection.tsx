import { Button } from '@/components/ui/button'

import { contrastRatio } from '../../../../../scripts/contrast/wcag.ts'
import { Section } from './Section'

function ratio(tokens: ReadonlyMap<string, string>, a: string, b: string): string {
  const fa = tokens.get(a)
  const fb = tokens.get(b)
  if (!fa || !fb) return '—'
  return `${contrastRatio(fa, fb).toFixed(2).replace('.', ',')}:1`
}

/** Hierarquia de botões (docs/design.md, Componentes). A tela mostra 1 dourado só. */
const LEVELS = [
  {
    level: 'Compra',
    rule: 'Dourado: adicionar, finalizar, pagar. No máximo 1 por tela.',
    button: (
      <Button variant="highlight" size="lg">
        Adicionar ao carrinho
      </Button>
    ),
  },
  {
    level: 'Importante',
    rule: 'Marrom: ação importante que não é compra.',
    button: (
      <Button variant="primary" size="md">
        Calcular frete
      </Button>
    ),
  },
  {
    level: 'Secundária',
    rule: 'Contorno: alternativa ao lado da ação principal.',
    button: (
      <Button variant="secondary" size="md">
        Ver detalhes
      </Button>
    ),
  },
  {
    level: 'Terciária',
    rule: 'Link: caminho de saída, sem peso de ação.',
    button: (
      <Button variant="link" size="md">
        Continuar comprando
      </Button>
    ),
  },
] as const

export function ButtonsSection({ tokens }: { tokens: ReadonlyMap<string, string> }) {
  const pairs = [
    ['Texto sobre o dourado', 'texto-sobre-destaque', 'acao-destaque-forte'],
    ['Texto sobre o dourado (hover)', 'texto-sobre-destaque', 'acao-destaque-forte-hover'],
    ['Texto sobre o marrom', 'texto-sobre-acao', 'acao-primaria'],
  ] as const
  return (
    <Section id="botoes" title="Botões">
      <ol className="flex flex-col divide-y divide-borda-padrao rounded-cartao bg-superficie-cartao shadow-elevado">
        {LEVELS.map(({ level, rule, button }) => (
          <li
            key={level}
            className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
          >
            <div className="flex flex-col gap-0.5">
              <span className="text-base font-semiforte text-texto-primario">{level}</span>
              <span className="text-sm text-texto-secundario">{rule}</span>
            </div>
            <div className="shrink-0">{button}</div>
          </li>
        ))}
      </ol>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <h3 className="text-base font-semiforte text-texto-primario">Estados</h3>
          <p className="text-sm text-texto-secundario">
            Carregando mantém a cor e a largura do botão. Indisponível usa fundo elevado, borda
            tracejada e diz o motivo.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" size="md" pending>
              Calcular frete
            </Button>
            <Button variant="primary" size="md" disabled>
              Esgotado
            </Button>
          </div>
        </div>
        <dl className="grid grid-cols-[1fr_auto] content-start gap-x-4 gap-y-1 text-sm text-texto-secundario">
          {pairs.map(([label, fg, bg]) => (
            <div key={label} className="contents">
              <dt>{label}</dt>
              <dd className="tnum font-semiforte text-texto-primario">{ratio(tokens, fg, bg)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Section>
  )
}
