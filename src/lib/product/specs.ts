import { formatMeasure } from '@/lib/locale'
import type { PageVariant, ProductPageData } from '@/lib/product/types'

/** Uma linha da ficha do produto: "Peso" → "700 g". */
export type SpecRow = { label: string; value: string }

/** Peso e medidas do pacote. */
type Package = Pick<PageVariant, 'weightGrams' | 'dimensionsCm'>

type SpecData = Pick<ProductPageData, 'materials' | 'origin' | 'sku'> & Package

/** O que a ficha lê da variação. */
type SpecVariant = Pick<PageVariant, 'sku'> & Package

/**
 * Peso e medidas que a página mostra: os da variação (a escolhida ou, antes da
 * escolha, a padrão), nunca misturados com os do produto; sem variação, os do produto.
 */
export const packageOf = (data: Package, variant: Package | null): Package => variant ?? data

/**
 * Ficha do produto, montada do cadastro (a `.ficha` de produto.html): Material,
 * Peso, Dimensões (A × L × C), Origem e SKU, nessa ordem; o que não foi
 * preenchido não vira linha. Peso e medidas: `packageOf`. SKU: o da variação; sem ele, o do produto.
 */
export function specRows(data: SpecData, variant: SpecVariant | null): SpecRow[] {
  const { weightGrams, dimensionsCm: size } = packageOf(data, variant)
  const rows: [string, string | null][] = [
    ['Material', data.materials.length > 0 ? data.materials.join(', ') : null],
    ['Peso', weightGrams !== null ? `${formatMeasure(weightGrams)} g` : null],
    [
      'Dimensões',
      size ? `${[size.height, size.width, size.length].map(formatMeasure).join(' × ')} cm` : null,
    ],
    ['Origem', data.origin],
    ['SKU', variant?.sku ?? data.sku],
  ]
  return rows.flatMap(([label, value]) => (value ? [{ label, value }] : []))
}
