import Link from 'next/link'
import React from 'react'

import { getServerSideURL } from '@/utilities/getURL'

export type Crumb = { name: string; href: string }

/**
 * Caminho "Você está aqui" (`.crumb` de categoria.html): links até a página
 * atual, que fica marcada (`aria-current`) e sem link. Junto, os dados
 * estruturados do caminho (`BreadcrumbList`) para o Google.
 */
export function Breadcrumb({ items }: { items: Crumb[] }) {
  const base = getServerSideURL()
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(({ name, href }, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name,
      item: new URL(href, base).toString(),
    })),
  }

  return (
    <>
      <nav aria-label="Você está aqui" className="mt-1 mb-4.5 text-sm text-texto-secundario">
        <ol className="flex flex-wrap items-center">
          {items.map(({ name, href }, index) =>
            index === items.length - 1 ? (
              <li key={href}>
                <span aria-current="page" className="font-medio text-texto-primario">
                  {name}
                </span>
              </li>
            ) : (
              <li key={href} className="flex items-center">
                {/* Área de toque de 44 px em volta do texto, sem mudar a altura da linha. */}
                <Link
                  href={href}
                  className="relative transicao-suave after:absolute after:-inset-x-1 after:-inset-y-3 after:content-[''] hover:text-destaque-texto"
                >
                  {name}
                </Link>
                <span aria-hidden="true" className="mx-1.75">
                  /
                </span>
              </li>
            ),
          )}
        </ol>
      </nav>
      <script
        type="application/ld+json"
        // `<` escapado: um nome com "</script>" não fecha a tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
    </>
  )
}
