import Image from 'next/image'
import Link from 'next/link'

import { Logo } from '@/components/brand/Logo'
import { LogoMark } from '@/components/brand/LogoMark'

import { Section } from './Section'

/** O mesmo link nos dois painéis: `dark:` só muda a cor dentro do bloco escuro. */
function ShopLink() {
  return (
    <Link
      href="/shop"
      className="inline-flex min-h-11 items-center text-sm text-acao-primaria underline underline-offset-4 dark:text-destaque-texto-inverso"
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
          className="superficie-escura flex flex-col items-start gap-3 rounded-controle bg-superficie-inversa-elevada p-6"
        >
          <Logo tone="inverse" />
          <ShopLink />
        </div>
      </div>
      <p className="max-w-prose text-sm text-texto-secundario">
        Texto do logo em contorno, gerado por <code className="font-codigo">pnpm brand</code> a
        partir de <code className="font-codigo">src/lib/brand.ts</code>. Trocou o nome, rodou o
        script.
      </p>
      <ul className="flex flex-wrap items-end gap-6">
        <li className="flex flex-col items-center gap-2">
          <LogoMark className="size-11 text-acao-primaria" />
          <span className="text-xs text-texto-secundario">Só o símbolo</span>
        </li>
        {(['bg-superficie-cartao ring-1 ring-borda-padrao', 'bg-superficie-inversa'] as const).map(
          (tab, i) => (
            <li key={tab} className="flex flex-col items-center gap-2">
              <span className={`flex items-center gap-3 rounded-controle px-3 py-2 ${tab}`}>
                <Image src="/icon.svg" alt="" width={16} height={16} unoptimized loading="eager" />
                <Image src="/icon.svg" alt="" width={32} height={32} unoptimized loading="eager" />
              </span>
              <span className="text-xs text-texto-secundario">
                Favicon em aba {i === 0 ? 'clara' : 'escura'}
              </span>
            </li>
          ),
        )}
        <li className="flex flex-col items-center gap-2">
          <Image
            src="/apple-icon.png"
            alt=""
            width={60}
            height={60}
            unoptimized
            loading="eager"
            className="rounded-controle"
          />
          <span className="text-xs text-texto-secundario">Ícone do iPhone</span>
        </li>
      </ul>
    </Section>
  )
}
