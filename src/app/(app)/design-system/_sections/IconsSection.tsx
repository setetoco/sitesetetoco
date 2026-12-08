import { Icon, ICON_NAMES, ICON_SIZES, ICON_STROKE_PX } from '@/components/ui/icon'

import { Section } from './Section'

const SIZES = Object.keys(ICON_SIZES) as (keyof typeof ICON_SIZES)[]

export function IconsSection() {
  return (
    <Section id="icones" title="Ícones">
      <p className="max-w-leitura text-sm text-texto-secundario">
        Lucide, um componente só (<code className="font-codigo">ui/icon.tsx</code>). Três tamanhos (
        {SIZES.map((s) => `${s} ${ICON_SIZES[s]}`).join(' · ')} px) e traço de{' '}
        {String(ICON_STROKE_PX).replace('.', ',')} px na tela em qualquer tamanho. O heptagrama é
        próprio, na mesma grade. O símbolo do Pix entra no checkout, com o arquivo oficial do Banco
        Central (regras no <code className="font-codigo">docs/04-frontend/design-system.md</code>).
      </p>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {ICON_NAMES.map((name) => (
          <li
            key={name}
            className="flex flex-col items-center gap-2 rounded-cartao border border-borda-padrao bg-superficie-cartao p-3 text-texto-primario"
          >
            <span className="flex items-end gap-3">
              {SIZES.map((size) => (
                <Icon key={size} name={name} size={size} data-tamanho={size} />
              ))}
            </span>
            <code className="font-codigo text-xs text-texto-secundario">{name}</code>
          </li>
        ))}
      </ul>
    </Section>
  )
}
