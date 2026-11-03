import Link from 'next/link'

import { Logo } from '@/components/brand/Logo'

import { Section } from './Section'

/** O mesmo link nos dois painéis: `dark:` só muda a cor dentro do bloco escuro. */
function ShopLink() {
  return (
    <Link
      href="/shop"
      className="text-sm text-acao-primaria underline underline-offset-4 dark:text-destaque-texto-inverso"
    >
      Ver a loja
    </Link>
  )
}

export function BrandSection() {
  return (
    <Section id="marca" title="Marca">
      <div className="grid gap-4 md:grid-cols-2">
        <div
          data-testid="light-panel"
          className="flex flex-col items-start gap-3 rounded-controle bg-superficie-base p-6 ring-1 ring-borda-padrao"
        >
          <Logo />
          <ShopLink />
        </div>
        <div
          data-testid="dark-panel"
          className="superficie-escura flex flex-col items-start gap-3 rounded-controle bg-superficie-inversa p-6"
        >
          <Logo tone="inverse" />
          <ShopLink />
        </div>
      </div>
    </Section>
  )
}
