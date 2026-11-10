import { Fragment } from 'react'

import type { SpecRow } from '@/lib/product/specs'

type Props = { rows: SpecRow[] }

/**
 * "Ficha do produto" (a `.ficha` de produto.html): cartão com o rótulo à
 * esquerda e o valor à direita, divisória entre as linhas. Sem linhas, nada.
 * `wrap-anywhere`: um SKU ou material comprido quebra em vez de empurrar a
 * página para o lado em 320 px.
 */
export function ProductSpecs({ rows }: Props) {
  if (rows.length === 0) return null
  return (
    <div className="overflow-hidden rounded-cartao border border-borda-padrao bg-superficie-cartao">
      <h2 className="px-4.5 pt-3.5 font-display text-base font-semiforte leading-titulo text-texto-primario">
        Ficha do produto
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-5 px-4.5 pt-2.5 pb-4">
        {rows.map(({ label, value }) => (
          <Fragment key={label}>
            <dt className="border-b border-borda-padrao py-1.75 text-xs text-texto-secundario last-of-type:border-b-0">
              {label}
            </dt>
            <dd className="border-b border-borda-padrao py-1.75 text-right text-sm font-medio text-texto-primario tabular-nums wrap-anywhere last-of-type:border-b-0">
              {value}
            </dd>
          </Fragment>
        ))}
      </dl>
    </div>
  )
}
