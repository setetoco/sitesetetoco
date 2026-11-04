import { Section, Subsection } from './Section'

const COLOR_GROUPS: { title: string; prefixes: string[] }[] = [
  { title: 'Superfícies', prefixes: ['superficie-'] },
  { title: 'Texto', prefixes: ['texto-'] },
  { title: 'Ações', prefixes: ['acao-'] },
  { title: 'Destaque dourado', prefixes: ['destaque-'] },
  { title: 'Retorno ao cliente', prefixes: ['feedback-'] },
  { title: 'Bordas, foco e sobreposição', prefixes: ['borda-', 'foco', 'overlay'] },
  { title: 'Desenho provisório', prefixes: ['arte-provisoria-'] },
]

function Swatch({ name, value }: { name: string; value: string }) {
  return (
    <li className="flex items-center gap-3">
      <span
        aria-hidden
        className="size-11 shrink-0 rounded-miudo border border-borda-padrao"
        style={{ backgroundColor: `var(--color-${name})` }}
      />
      <span className="flex min-w-0 flex-col">
        <code className="font-codigo text-sm break-all text-texto-primario">{name}</code>
        <span className="tnum font-codigo text-xs text-texto-secundario">{value}</span>
      </span>
    </li>
  )
}

/** Cores lidas de tokens.css, a mesma fonte do gate de contraste. */
export function ColorsSection({ tokens }: { tokens: ReadonlyMap<string, string> }) {
  const entries = [...tokens.entries()]
  return (
    <Section id="cores" title="Cores">
      <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
        {COLOR_GROUPS.map((group) => (
          <Subsection key={group.title} title={group.title}>
            <ul className="flex flex-col gap-3">
              {entries
                .filter(([name]) => group.prefixes.some((p) => name.startsWith(p)))
                .map(([name, value]) => (
                  <Swatch key={name} name={name} value={value} />
                ))}
            </ul>
          </Subsection>
        ))}
      </div>
    </Section>
  )
}
