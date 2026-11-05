import { readFileSync } from 'node:fs'
import path from 'node:path'

import { cn } from '@/utilities/cn'

import { Section, Subsection } from './Section'

/** Os protótipos usavam 640, 720, 900 e 960 px; viraram os padrões do Tailwind. */
const BREAKPOINTS = [
  {
    name: 'sm',
    px: 640,
    from: '640 px',
    use: 'Abaixo dele, o celular estreito: rótulos curtos ("Adicionar").',
  },
  {
    name: 'md',
    px: 768,
    from: '720 px',
    use: 'Grade de produtos em 3 colunas; respiro lateral maior.',
  },
  {
    name: 'lg',
    px: 1024,
    from: '900 e 960 px',
    use: 'Filtros em coluna lateral; produto, carrinho e checkout lado a lado com o resumo; cabeçalho completo.',
  },
  {
    name: 'xl',
    px: 1280,
    from: '—',
    use: 'A loja chega à largura máxima (1240 px) e para de crescer.',
  },
] as const

const WIDTHS = [
  {
    slot: 'loja',
    className: 'w-full max-w-loja',
    label: 'container-loja · 1240 px',
    use: 'Páginas da loja',
  },
  {
    slot: 'estreito',
    className: 'w-full max-w-estreito',
    label: 'container-estreito · 1080 px',
    use: 'Tarefa focada (checkout, conta)',
  },
  {
    slot: 'leitura',
    className: 'w-full max-w-leitura',
    label: 'container-leitura · 672 px',
    use: 'Texto corrido (descrição do produto)',
  },
  {
    slot: 'coluna-resumo',
    className: 'w-coluna-resumo max-w-full',
    label: 'coluna-resumo · 340 px',
    use: 'Resumo do pedido (carrinho e checkout)',
  },
] as const

type Layer = { name: string; value: number; role: string }

/** Camadas lidas do tokens.css (fonte única), com o comentário de cada uma. */
function readLayers(): Layer[] {
  const css = readFileSync(path.join(process.cwd(), 'src/app/(app)/tokens.css'), 'utf8')
  return [...css.matchAll(/--z-index-([a-z-]+):\s*(\d+);\s*\/\*\s*(.*?)\s*\*\//g)]
    .map((m) => ({ name: m[1]!, value: Number(m[2]), role: m[3]! }))
    .sort((a, b) => a.value - b.value)
}

export function LayoutSection() {
  const layers = readLayers()
  return (
    <Section id="layout" title="Layout">
      <Subsection title="Breakpoints (padrões do Tailwind)">
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {BREAKPOINTS.map(({ name, px, from, use }) => (
            <li
              key={name}
              className="flex flex-col gap-1 rounded-cartao border border-borda-padrao bg-superficie-cartao p-4"
            >
              <span className="flex items-baseline gap-2">
                <code className="font-codigo text-lg font-semiforte text-texto-primario">
                  {name}
                </code>
                <span className="tnum text-sm text-texto-secundario">≥ {px} px</span>
              </span>
              <span className="text-xs text-texto-secundario">Protótipo: {from}</span>
              <span className="text-sm text-texto-primario">{use}</span>
            </li>
          ))}
        </ul>
      </Subsection>

      <Subsection title="Larguras">
        <ul className="flex flex-col gap-3">
          {WIDTHS.map(({ slot, className, label, use }) => (
            <li key={slot} className="flex flex-col gap-1">
              <div
                data-largura={slot}
                className={cn('h-3 rounded-pill bg-borda-destaque', className)}
                aria-hidden
              />
              <span className="text-sm text-texto-primario">
                <code className="font-codigo">{label}</code>
                <span className="text-texto-secundario"> · {use}</span>
              </span>
            </li>
          ))}
        </ul>
      </Subsection>

      <Subsection title="Espaço entre seções">
        <div data-espaco="secao" className="grid gap-secao">
          {['Seção', 'Próxima seção'].map((label) => (
            <div
              key={label}
              className="rounded-cartao border border-dashed border-borda-enfase p-4 text-sm text-texto-secundario"
            >
              {label}
            </div>
          ))}
        </div>
        <p className="text-sm text-texto-secundario">
          <code className="font-codigo">gap-secao</code> /{' '}
          <code className="font-codigo">mt-secao</code> · 48 px entre seções da página (o valor mais
          usado nos protótipos).
        </p>
      </Subsection>

      <Subsection title="Camadas (z-index), de baixo para cima">
        <ol className="flex flex-col divide-y divide-borda-padrao rounded-cartao border border-borda-padrao bg-superficie-cartao">
          {layers.map(({ name, value, role }) => (
            <li
              key={name}
              data-camada={value}
              className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:items-baseline sm:gap-4"
            >
              <code className="font-codigo text-sm text-texto-primario sm:w-48">z-{name}</code>
              <span className="tnum w-10 text-sm font-semiforte text-texto-primario">{value}</span>
              <span className="text-sm text-texto-secundario">{role}</span>
            </li>
          ))}
        </ol>
      </Subsection>
    </Section>
  )
}
