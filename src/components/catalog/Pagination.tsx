import Link from 'next/link'
import React from 'react'

import { cn } from '@/utilities/cn'

type Props = {
  page: number
  pageCount: number
  /** Endereço de cada página (o `catalogHref` com `pagina`). */
  hrefFor: (page: number) => string
}

/** Caixa de 44 px (alvo de toque); o protótipo usa 38. */
const BOX =
  'inline-flex h-11 min-w-11 items-center justify-center rounded-controle border px-2.5 text-sm font-medio tnum'
const LINK = cn(
  BOX,
  'border-borda-padrao bg-superficie-cartao text-texto-primario transicao-suave hover:border-acao-primaria',
)
const CURRENT = 'border-acao-primaria bg-acao-primaria text-texto-sobre-acao'
/** Ponta sem destino: estilo de indisponível do design (nunca opacidade). */
const OFF = cn(
  BOX,
  'border-dashed border-borda-padrao bg-superficie-elevada text-texto-desabilitado',
)

/**
 * Paginação (`.pager` de categoria.html), com links de verdade: funciona sem
 * JavaScript e cada página tem endereço. Todas as páginas numeradas (com 12
 * por página, a lista é curta; quebra linha em tela estreita). Na ponta,
 * "anterior"/"próxima" viram só desenho, fora do leitor de tela: não há para
 * onde ir.
 */
export function Pagination({ page, pageCount, hrefFor }: Props) {
  if (pageCount <= 1) return null
  const pages = Array.from({ length: pageCount }, (_, i) => i + 1)

  const end = (target: number, label: string, glyph: string) =>
    target < 1 || target > pageCount ? (
      <span aria-hidden="true" className={OFF}>
        {glyph}
      </span>
    ) : (
      <Link href={hrefFor(target)} aria-label={label} className={LINK}>
        <span aria-hidden="true">{glyph}</span>
      </Link>
    )

  return (
    <nav aria-label="Paginação" className="mt-7 flex flex-wrap items-center justify-center gap-1.5">
      {end(page - 1, 'Página anterior', '‹')}
      {pages.map((n) => (
        <Link
          key={n}
          href={hrefFor(n)}
          aria-current={n === page ? 'page' : undefined}
          className={cn(LINK, n === page && CURRENT)}
        >
          {n}
        </Link>
      ))}
      {end(page + 1, 'Próxima página', '›')}
    </nav>
  )
}
