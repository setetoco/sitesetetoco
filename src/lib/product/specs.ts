import { formatMeasure } from '@/lib/locale'
import type { ProductPageData } from '@/lib/product/types'

/** Uma linha da ficha do produto: "Peso" → "700 g". */
export type SpecRow = { label: string; value: string }

type SpecData = Pick<
  ProductPageData,
  'materials' | 'weightGrams' | 'dimensionsCm' | 'origin' | 'sku'
>

/**
 * Ficha do produto, montada do cadastro (a `.ficha` de produto.html): Material,
 * Peso, Dimensões (A × L × C), Origem e SKU, nessa ordem; o que não foi
 * preenchido não vira linha. `sku` = o da variação escolhida; sem ele, o do produto.
 */
export function specRows(data: SpecData, sku: string | null): SpecRow[] {
  const size = data.dimensionsCm
  const rows: [string, string | null][] = [
    ['Material', data.materials.length > 0 ? data.materials.join(', ') : null],
    ['Peso', data.weightGrams !== null ? `${formatMeasure(data.weightGrams)} g` : null],
    [
      'Dimensões',
      size ? `${[size.height, size.width, size.length].map(formatMeasure).join(' × ')} cm` : null,
    ],
    ['Origem', data.origin],
    ['SKU', sku ?? data.sku],
  ]
  return rows.flatMap(([label, value]) => (value ? [{ label, value }] : []))
}
