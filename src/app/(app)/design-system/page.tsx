import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import React from 'react'

import { Logo } from '@/components/brand/Logo'
import { Badge } from '@/components/store/Badge'
import { Button } from '@/components/store/Button'
import { Field } from '@/components/store/Field'
import { Price } from '@/components/store/Price'
import { ProductCard } from '@/components/store/ProductCard'
import { SectionTitle } from '@/components/store/SectionTitle'
import { SecurityNotice } from '@/components/store/SecurityNotice'
import { cn } from '@/utilities/cn'

import { lerTokensCorDoRepo } from '../../../../scripts/contraste/tokens.ts'
import { razaoContraste } from '../../../../scripts/contraste/wcag.ts'
import { ChipDemo, QuantityDemo } from './Demos'
import { isDesignSystemEnabled } from './enabled'

export const metadata: Metadata = {
  title: 'Design system',
  robots: { index: false, follow: false },
}

const COLOR_GROUPS: { title: string; prefixes: string[] }[] = [
  { title: 'Superfícies', prefixes: ['superficie-'] },
  { title: 'Texto', prefixes: ['texto-'] },
  { title: 'Ações', prefixes: ['acao-'] },
  { title: 'Destaque dourado', prefixes: ['destaque-', 'contorno-'] },
  { title: 'Retorno ao cliente', prefixes: ['feedback-'] },
  { title: 'Bordas, foco e sobreposição', prefixes: ['borda-', 'foco', 'overlay'] },
]

const TYPE_SCALE = [
  ['text-xs', 'Rótulo pequeno e nota'],
  ['text-sm', 'Texto de apoio e campos'],
  ['text-base', 'Texto corrido da loja'],
  ['text-lg', 'Destaque de parágrafo'],
  ['text-xl', 'Título de cartão'],
  ['text-2xl', 'Título de seção'],
  ['text-3xl', 'Título de página'],
] as const

const RADII = ['rounded-sutil', 'rounded-padrao', 'rounded-controle', 'rounded-destacado', 'rounded-pill']
const SHADOWS = ['shadow-plano', 'shadow-elevado', 'shadow-sobreposto']

function ratio(tokens: ReadonlyMap<string, string>, a: string, b: string): string {
  const fa = tokens.get(a)
  const fb = tokens.get(b)
  if (!fa || !fb) return '—'
  return `${razaoContraste(fa, fb).toFixed(2).replace('.', ',')}:1`
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-6 border-t border-borda-padrao pt-10">
      <h2 id={id} className="font-display text-2xl font-semiforte leading-titulo text-texto-primario">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Swatch({ name, value }: { name: string; value: string }) {
  return (
    <li className="flex items-center gap-3">
      <span
        aria-hidden
        className="size-11 shrink-0 rounded-padrao border border-borda-padrao"
        style={{ backgroundColor: `var(--color-${name})` }}
      />
      <span className="flex min-w-0 flex-col">
        <code className="font-codigo text-sm break-all text-texto-primario">{name}</code>
        <span className="tnum font-codigo text-xs text-texto-secundario">{value}</span>
      </span>
    </li>
  )
}

function CtaOption({
  variant,
  fill,
  hover,
  tokens,
}: {
  variant: 'highlight' | 'highlight-strong'
  fill: string
  hover: string
  tokens: ReadonlyMap<string, string>
}) {
  return (
    <figure className="flex flex-col gap-4 rounded-controle bg-superficie-cartao p-5 shadow-elevado">
      <figcaption className="flex flex-col gap-1">
        <code className="font-codigo text-base font-semiforte text-texto-primario">{fill}</code>
        <span className="text-sm text-texto-secundario">
          Hover: <code className="font-codigo">{hover}</code>
        </span>
      </figcaption>
      <div className="flex flex-col gap-3">
        <Button variant={variant} size="lg" className="w-full">
          Adicionar ao carrinho
        </Button>
        <Button variant={variant} className="w-full">
          Continuar para o pagamento
        </Button>
      </div>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm text-texto-secundario">
        <dt>Texto sobre o botão</dt>
        <dd className="tnum font-semiforte text-texto-primario">
          {ratio(tokens, 'texto-sobre-destaque', fill)}
        </dd>
        <dt>Texto sobre o hover</dt>
        <dd className="tnum font-semiforte text-texto-primario">
          {ratio(tokens, 'texto-sobre-destaque', hover)}
        </dd>
        <dt>Botão sobre o fundo da página</dt>
        <dd className="tnum font-semiforte text-texto-primario">
          {ratio(tokens, fill, 'superficie-base')}
        </dd>
      </dl>
    </figure>
  )
}

export default function DesignSystemPage() {
  if (!isDesignSystemEnabled()) notFound()

  const tokens = lerTokensCorDoRepo()
  const entries = [...tokens.entries()]

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-4 py-10 md:px-8">
      <header className="flex flex-col gap-3">
        <h1 className="font-display text-3xl font-semiforte leading-titulo text-texto-primario">
          Design system
        </h1>
        <p className="max-w-prose text-base text-texto-secundario">
          Tokens e componentes base da loja. Esta página só existe em desenvolvimento. Os valores
          de cor são lidos de <code className="font-codigo">tokens.css</code>, a mesma fonte do
          gate de contraste.
        </p>
      </header>

      <Section id="cta" title="Escolha do botão dourado">
        <p className="max-w-prose text-base text-texto-secundario">
          Os protótipos usam dois tons para a mesma ação. Escolha um; o outro token será removido.
        </p>
        <div className="grid gap-6 md:grid-cols-2">
          <CtaOption variant="highlight" fill="acao-destaque" hover="acao-destaque-hover" tokens={tokens} />
          <CtaOption
            variant="highlight-strong"
            fill="acao-destaque-forte"
            hover="acao-destaque-forte-hover"
            tokens={tokens}
          />
        </div>
      </Section>

      <Section id="cores" title="Cores">
        <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
          {COLOR_GROUPS.map((group) => (
            <div key={group.title} className="flex flex-col gap-3">
              <h3 className="text-base font-semiforte text-texto-primario">{group.title}</h3>
              <ul className="flex flex-col gap-3">
                {entries
                  .filter(([name]) => group.prefixes.some((p) => name.startsWith(p)))
                  .map(([name, value]) => (
                    <Swatch key={name} name={name} value={value} />
                  ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      <Section id="tipografia" title="Tipografia">
        <div className="grid gap-8 lg:grid-cols-2">
          <div className="flex flex-col gap-4">
            <p className="font-display text-3xl leading-titulo text-texto-primario">
              Lora para títulos: artigos de umbanda com clareza.
            </p>
            <p className="max-w-prose text-base leading-texto text-texto-primario">
              Inter para o texto corrido. Frases curtas, termo do nicho explicado na primeira vez
              e nenhuma promessa sobre o que o produto faz espiritualmente.
            </p>
            <p className="text-base text-texto-primario">
              Preço sempre com números tabulares: <Price cents={1290} /> · <Price cents={123456} />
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

      <Section id="forma" title="Raio e sombra">
        <ul className="flex flex-wrap gap-4">
          {RADII.map((cls) => (
            <li
              key={cls}
              className={cn(cls, 'flex h-20 w-32 items-end border border-borda-enfase bg-superficie-cartao p-2')}
            >
              <code className="font-codigo text-xs text-texto-secundario">{cls}</code>
            </li>
          ))}
        </ul>
        <ul className="flex flex-wrap gap-6">
          {SHADOWS.map((cls) => (
            <li
              key={cls}
              className={cn(cls, 'flex h-20 w-40 items-end rounded-controle bg-superficie-cartao p-2')}
            >
              <code className="font-codigo text-xs text-texto-secundario">{cls}</code>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="marca" title="Marca">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex items-center rounded-controle bg-superficie-base p-6 ring-1 ring-borda-padrao">
            <Logo />
          </div>
          <div className="superficie-escura flex items-center rounded-controle bg-superficie-inversa p-6">
            <Logo tone="inverse" />
          </div>
        </div>
      </Section>

      <Section id="componentes" title="Componentes">
        <div className="grid gap-10 lg:grid-cols-2">
          <div className="flex flex-col gap-3">
            <h3 className="text-base font-semiforte text-texto-primario">Botões</h3>
            <div className="flex flex-wrap items-center gap-3">
              <Button>Adicionar ao carrinho</Button>
              <Button variant="secondary">Ver detalhes</Button>
              <Button variant="link">Continuar comprando</Button>
              <Button pending>Enviando</Button>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-base font-semiforte text-texto-primario">Selos</h3>
            <div className="flex flex-wrap gap-2">
              <Badge>Novo</Badge>
              <Badge tone="success">Em estoque</Badge>
              <Badge tone="warning">Poucas unidades</Badge>
              <Badge tone="error">Esgotado</Badge>
              <Badge tone="info">Sob encomenda</Badge>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-base font-semiforte text-texto-primario">Chips de filtro</h3>
            <ChipDemo />
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-base font-semiforte text-texto-primario">Seletor de quantidade</h3>
            <QuantityDemo />
          </div>

          <form className="flex flex-col gap-4" noValidate>
            <h3 className="text-base font-semiforte text-texto-primario">Campos</h3>
            <Field id="ds-email" label="E-mail" type="email" autoComplete="email" hint="Para enviar a confirmação do pedido." />
            <Field
              id="ds-cep"
              label="CEP"
              inputMode="numeric"
              autoComplete="postal-code"
              defaultValue="0100"
              error="Informe um CEP válido (8 números)."
            />
          </form>

          <div className="flex flex-col gap-3">
            <h3 className="text-base font-semiforte text-texto-primario">Aviso de segurança</h3>
            <SecurityNotice>
              Texto de exemplo. O texto real vem do cadastro de cada produto.
            </SecurityNotice>
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <SectionTitle eyebrow="Exemplo">Título de seção</SectionTitle>
          <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            <li>
              <ProductCard name="Produto de exemplo sem foto" href="/shop" cents={1290} />
            </li>
            <li>
              <ProductCard
                name="Produto de exemplo com selo"
                href="/shop"
                cents={4590}
                badge={{ label: 'Em estoque', tone: 'success' }}
              />
            </li>
          </ul>
        </div>
      </Section>
    </div>
  )
}
