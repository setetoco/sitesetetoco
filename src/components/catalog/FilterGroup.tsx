import React from 'react'

import { formatCount } from '@/lib/locale'
import { cn } from '@/utilities/cn'

/**
 * Grupo de filtro: `fieldset` + `legend` (`.f-group` de categoria.html).
 * `min-w-0`: o `fieldset` nasce com `min-width: min-content`, e um nome
 * longo empurraria a coluna para fora da tela de 320 px.
 */
export function FilterGroup({ legend, children }: { legend: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2.5 font-display text-base font-semiforte leading-titulo text-texto-primario">
        {legend}
      </legend>
      {children}
    </fieldset>
  )
}

/** "1 produto", "8 produtos", "1.234 produtos" (`formatCount`, como o `h1` da busca). */
export const products = (count: number) =>
  `${formatCount(count)} ${count === 1 ? 'produto' : 'produtos'}`

/**
 * Texto da opção com a contagem (`.f-opt .n`): o olho vê "Ogum (8)"; o leitor
 * de tela ouve "Ogum, 8 produtos", nunca "Ogum parêntese 8".
 */
export function OptionText({
  title,
  count,
  disabled = false,
}: {
  title: string
  count?: number
  disabled?: boolean
}) {
  return (
    <>
      <span className="min-w-0 break-words">
        {title}
        {count === undefined ? null : <span className="sr-only">, {products(count)}</span>}
      </span>
      {count === undefined ? null : (
        <span
          aria-hidden="true"
          className={cn(
            'ml-auto text-xs tnum',
            disabled ? 'text-texto-desabilitado' : 'text-texto-secundario',
          )}
        >
          ({count})
        </span>
      )}
    </>
  )
}
