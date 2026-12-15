import Link from 'next/link'
import type { ReactNode } from 'react'

import { Logo } from '@/components/brand/Logo'
import { CMSLink, linkHref } from '@/components/Link'
import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Icon } from '@/components/ui/icon'
import { brand } from '@/lib/brand'
import { envOf, isVisible } from '@/lib/example'
import type { Footer } from '@/payload-types'
import { cn } from '@/utilities/cn'
import type { NavCategory } from '@/lib/catalog/getCategories'

import { LegalLine } from './LegalLine'

type Props = {
  footer: Footer
  categories: NavCategory[]
  isProduction: boolean
}

/**
 * A coluna da conta, fixa no código (D-0052, D5; parte 5 do checkout, passo 10): o caminho até
 * os pedidos em qualquer página. Link comum (`<a>`), não o do roteador: a conta é da zona rígida
 * da CSP (src/lib/csp.ts), que só vale numa carga nova. Textos provisórios: lote do passo 12.
 */
const ACCOUNT_COLUMN = {
  title: 'Sua conta',
  links: [
    { href: '/account', label: 'Minha conta' },
    { href: '/orders', label: 'Meus pedidos' },
  ],
} as const

/**
 * Selo "EXEMPLO" no fluxo do texto (não no canto): os blocos do rodapé são
 * estreitos no celular e o selo no canto cobriria o título. Fundo `realce`
 * para destacar da superfície do rodapé.
 */
const SEAL = 'static shrink-0 bg-superficie-inversa-realce'

/** Título de coluna (`.ft-col h3`). `h2`: o rodapé vem depois do `h1` de qualquer página. */
const columnTitle = 'text-xs font-semiforte tracking-marcador text-destaque-texto-inverso uppercase'

/** Link de coluna (`.ft-col a`), com alvo de 44 px (docs/04-frontend/acessibilidade.md, Acessibilidade 3). */
const columnLink =
  'flex min-h-11 items-center text-sm text-texto-inverso transicao-suave hover:translate-x-1 hover:text-destaque-texto-inverso'

function Column({
  title,
  showSeal,
  children,
}: {
  title: string
  showSeal: boolean
  children: ReactNode
}) {
  return (
    <div data-slot="footer-column">
      <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 className={columnTitle}>{title}</h2>
        <ExampleSeal show={showSeal} className={SEAL} />
      </div>
      <ul>{children}</ul>
    </div>
  )
}

/**
 * Rodapé da loja (`.ft` de docs/prototypes/home.html): faixa de confiança,
 * marca com formas de pagamento, Categorias (automática), a coluna da conta (fixa) e as
 * colunas do painel, texto de SEO e linha legal. Exemplo nunca vai para produção; bloco
 * sem item visível não aparece. Sem redes sociais por enquanto (decisão do dono).
 */
export function FooterContent({ footer, categories, isProduction }: Props) {
  const env = envOf(isProduction)
  const visible = <T extends { isExample?: boolean | null }>(items: T[] | null | undefined) =>
    (items ?? []).filter((item) => isVisible(item.isExample, env))
  const hasExample = (items: { isExample?: boolean | null }[]) =>
    items.some((item) => item.isExample === true)

  const trust = visible(footer.trust)
  const payments = visible(footer.paymentMethods)
  // link sem destino (página sem slug) não vira item vazio; coluna sem link some
  const columns = (footer.columns ?? [])
    .map((column) => ({
      ...column,
      links: visible(column.links).filter(({ link }) => linkHref(link) !== null),
    }))
    .filter((column) => column.links.length > 0)
  const seo = footer.seo?.text && isVisible(footer.seo.isExample, env) ? footer.seo : null

  return (
    <footer
      aria-label="Rodapé"
      className="superficie-escura mt-2 bg-superficie-inversa text-texto-inverso"
    >
      <div className="mx-auto max-w-loja px-5">
        {trust.length > 0 ? (
          <div
            data-slot="footer-trust"
            className="flex flex-col gap-3 border-b border-borda-sobre-inverso py-5.5 text-sm lg:flex-row lg:items-center lg:gap-4"
          >
            <ul className="flex flex-col gap-3 lg:flex-1 lg:flex-row lg:flex-wrap lg:justify-between lg:gap-4">
              {trust.map((item, index) => (
                <li key={item.id ?? index} className="flex items-center gap-2">
                  <Icon
                    name={item.icon}
                    size="md"
                    className="shrink-0 text-destaque-texto-inverso"
                  />
                  {item.text}
                </li>
              ))}
            </ul>
            <ExampleSeal
              show={hasExample(trust)}
              className={cn(SEAL, 'self-start lg:self-center')}
            />
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-x-5 gap-y-7 pt-10 pb-8 lg:grid-cols-[1.4fr_repeat(4,1fr)] lg:gap-8">
          <div>
            <Link
              href="/"
              aria-label={brand.name}
              className="inline-flex min-h-11 items-center rounded-controle"
            >
              <Logo tone="inverse" tagline={false} className="w-32" />
            </Link>
            {footer.about ? (
              <p className="mt-3 max-w-70 text-sm leading-texto">{footer.about}</p>
            ) : null}
            {payments.length > 0 ? (
              <div className="mt-4.5 flex flex-wrap items-center gap-2">
                <ul aria-label="Formas de pagamento" className="flex flex-wrap gap-2">
                  {payments.map((item, index) => (
                    <li
                      key={item.id ?? index}
                      className="rounded-miudo border border-borda-sobre-inverso px-2.5 py-1.25 text-xs font-semiforte leading-compacta"
                    >
                      {item.label}
                    </li>
                  ))}
                </ul>
                <ExampleSeal show={hasExample(payments)} className={SEAL} />
              </div>
            ) : null}
          </div>

          {categories.length > 0 ? (
            <Column title="Categorias" showSeal={false}>
              {categories.map((category) => (
                <li key={category.id}>
                  <Link href={category.href} className={columnLink}>
                    {category.title}
                  </Link>
                </li>
              ))}
            </Column>
          ) : null}

          <Column title={ACCOUNT_COLUMN.title} showSeal={false}>
            {ACCOUNT_COLUMN.links.map(({ href, label }) => (
              <li key={href}>
                <a href={href} className={columnLink}>
                  {label}
                </a>
              </li>
            ))}
          </Column>

          {columns.map((column, index) => (
            <Column
              key={column.id ?? index}
              title={column.title}
              showSeal={hasExample(column.links)}
            >
              {column.links.map(({ link, id }, linkIndex) => (
                <li key={id ?? linkIndex}>
                  <CMSLink {...link} className={columnLink} />
                </li>
              ))}
            </Column>
          ))}
        </div>

        {seo ? (
          <div className="border-t border-borda-sobre-inverso py-6 text-xs leading-texto">
            <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              {seo.title ? <h2 className="font-semiforte">{seo.title}</h2> : null}
              <ExampleSeal show={seo.isExample === true} className={SEAL} />
            </div>
            <p>{seo.text}</p>
          </div>
        ) : null}

        <LegalLine
          legal={footer.legal}
          isProduction={isProduction}
          sealClassName={SEAL}
          className="justify-between border-t border-borda-sobre-inverso pt-4.5 pb-6.5 text-xs"
        />
      </div>
    </footer>
  )
}
