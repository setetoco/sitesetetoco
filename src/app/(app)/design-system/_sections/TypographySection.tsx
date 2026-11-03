import { Price } from '@/components/store/Price'
import { cn } from '@/utilities/cn'

import { Section } from './Section'

const TYPE_SCALE = [
  ['text-xs', 'Rótulo pequeno e nota'],
  ['text-sm', 'Texto de apoio e campos'],
  ['text-base', 'Texto corrido da loja'],
  ['text-lg', 'Destaque de parágrafo'],
  ['text-xl', 'Título de cartão'],
  ['text-2xl', 'Título de seção'],
  ['text-3xl', 'Título de página'],
] as const

export function TypographySection() {
  return (
    <Section id="tipografia" title="Tipografia">
      <div className="grid gap-8 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <p className="font-display text-3xl leading-titulo text-texto-primario">
            Lora para títulos: artigos de umbanda com clareza.
          </p>
          <p className="max-w-prose text-base leading-texto text-texto-primario">
            Inter para o texto corrido. Frases curtas, termo do nicho explicado na primeira vez e
            nenhuma promessa sobre o que o produto faz espiritualmente.
          </p>
          <p className="text-base text-texto-primario">
            Preço sempre com números tabulares: <Price cents={1290} className="font-semiforte" /> ·{' '}
            <Price cents={123456} className="font-semiforte" />
          </p>
        </div>
        <ol className="flex flex-col gap-2">
          {TYPE_SCALE.map(([cls, label]) => (
            <li key={cls} className="flex items-baseline gap-4">
              <code className="w-20 shrink-0 font-codigo text-xs text-texto-secundario">{cls}</code>
              <span className={cn(cls, 'text-texto-primario')}>{label}</span>
            </li>
          ))}
        </ol>
      </div>
    </Section>
  )
}
