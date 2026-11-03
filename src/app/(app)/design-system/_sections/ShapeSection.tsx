import { cn } from '@/utilities/cn'

import { Section } from './Section'

const RADII = [
  'rounded-sutil',
  'rounded-padrao',
  'rounded-controle',
  'rounded-cartao',
  'rounded-destacado',
  'rounded-pill',
]
const SHADOWS = ['shadow-elevado', 'shadow-sobreposto']

export function ShapeSection() {
  return (
    <Section id="forma" title="Raio e sombra">
      <ul className="flex flex-wrap gap-4">
        {RADII.map((cls) => (
          <li
            key={cls}
            className={cn(
              cls,
              'flex h-20 w-32 items-end border border-borda-enfase bg-superficie-cartao p-2',
            )}
          >
            <code className="font-codigo text-xs text-texto-secundario">{cls}</code>
          </li>
        ))}
      </ul>
      <ul className="flex flex-wrap gap-6">
        {SHADOWS.map((cls) => (
          <li
            key={cls}
            className={cn(
              cls,
              'flex h-20 w-40 items-end rounded-controle bg-superficie-cartao p-2',
            )}
          >
            <code className="font-codigo text-xs text-texto-secundario">{cls}</code>
          </li>
        ))}
      </ul>
    </Section>
  )
}
