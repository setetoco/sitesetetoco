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
      {/* Cada linha do caminho tem 44 px, a altura da área de toque: quando o nome quebra
          para a 2ª linha (320 px), a área de "Início" não a cobre. O `ol` desconta os 12 px
          a mais em cima e embaixo (`-my-3`), e a `nav` é flex para a margem negativa não se
          fundir com a dela: numa linha só, a página fica igual à de antes. */}
      <nav aria-label="Você está aqui" className="mt-1 mb-4.5 flex text-sm text-texto-secundario">
        <ol className="-my-3 flex flex-wrap items-center">
          {items.map(({ name, href }, index) =>
            index === items.length - 1 ? (
              <li key={href} className="flex min-h-11 items-center">
                <span aria-current="page" className="font-medio text-texto-primario">
                  {name}
                </span>
              </li>
            ) : (
              <li key={href} className="flex min-h-11 items-center">
                {/* Área de toque de 44 × 44 px centrada no texto (texto curto não encolhe
                    a área), do tamanho exato da linha. */}
                <Link
                  href={href}
                  className="relative transicao-suave after:absolute after:top-1/2 after:left-1/2 after:h-11 after:w-[calc(100%+0.5rem)] after:min-w-11 after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] hover:text-destaque-texto"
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
