import type { SpecRow } from '@/lib/product/specs'

type Props = { rows: SpecRow[] }

/**
 * "Ficha do produto" (a `.ficha` de produto.html): cartão com o rótulo à
 * esquerda e o valor à direita, divisória inteira entre as linhas (melhor que o
 * protótipo, onde o vão entre as colunas a cortava). Sem linhas, nada.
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
          // uma linha por par (subgrid): a divisória atravessa as duas colunas
          // (com a borda no dt e no dd, o vão de 20 px a cortava) e o rótulo
          // menor fica na mesma linha de base do valor
          <div
            key={label}
            className="col-span-2 grid grid-cols-subgrid items-baseline border-b border-borda-padrao py-1.75 last:border-b-0"
          >
            <dt className="text-xs text-texto-secundario">{label}</dt>
            <dd className="text-right text-sm font-medio text-texto-primario tabular-nums wrap-anywhere">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
