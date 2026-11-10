import { slugifyPt } from '@/fields/slug'

import type { PageVariant, ProductPageData, VariantGroup } from './types'

/** `?variacao=verde_grande`: um slug por grupo, na ordem dos grupos. */
export const VARIANT_PARAM = 'variacao'
/** Endereço antigo do exemplo (`?variant=<id>`): aceito e trocado pelo novo. */
export const LEGACY_VARIANT_PARAM = 'variant'

/** O `slugifyPt` nunca gera `_`, então ele separa os grupos sem ambiguidade. */
const SEPARATOR = '_'
/** Acima disso o valor nem é lido (link adulterado): página na escolha padrão. */
const MAX_PARAM_LENGTH = 200

/** Opção da variação em cada grupo, na ordem dos grupos (`undefined` onde falta). */
const choicesOf = (groups: VariantGroup[], variant: PageVariant) =>
  groups.map((group) => group.options.find((option) => variant.optionIds.includes(option.id)))

/**
 * Variação que a página pode mostrar: uma opção em cada grupo e nenhuma opção
 * fora deles (opção apagada no painel tira a variação da escolha).
 */
const isSelectable = (groups: VariantGroup[], variant: PageVariant): boolean =>
  variant.optionIds.length === groups.length &&
  choicesOf(groups, variant).every((choice) => choice !== undefined)

/** O que a escolha da variação precisa: a página inteira ou só a parte que vai ao navegador. */
type Selection = Pick<ProductPageData, 'hasVariants' | 'groups' | 'variants'>

const selectable = (data: Selection): PageVariant[] =>
  data.hasVariants ? data.variants.filter((variant) => isSelectable(data.groups, variant)) : []

/** Valor do `?variacao`: slugs das opções na ordem dos grupos, unidos por `_`. */
export const variantValue = (groups: VariantGroup[], variant: PageVariant): string =>
  choicesOf(groups, variant)
    .flatMap((choice) => choice?.slug ?? [])
    .join(SEPARATOR)

/** Comprável: com preço vendável e estoque. */
export const isBuyable = (variant: PageVariant): boolean =>
  variant.cents !== null && variant.inventory > 0

/** A mais barata (empate → a primeira, ordem do cadastro). */
const cheapest = (variants: PageVariant[]): PageVariant | null =>
  variants.reduce<PageVariant | null>(
    (best, variant) =>
      variant.cents !== null && (best?.cents == null || variant.cents < best.cents)
        ? variant
        : best,
    null,
  )

/**
 * Escolha sem parâmetro: a mais barata comprável, para a página abrir no preço
 * do "a partir de"; nenhuma comprável → a mais barata com preço ("Esgotado");
 * nenhuma com preço (ou nenhuma publicada) → `null`.
 */
export const defaultVariant = (data: ProductPageData): PageVariant | null => {
  const variants = selectable(data)
  return cheapest(variants.filter(isBuyable)) ?? cheapest(variants)
}

/**
 * Lê `?variacao` (do `searchParams` da página ou do `useSearchParams` no
 * navegador); repetido, vazio, gigante, desconhecido ou antigo → `null` (nunca erro).
 */
export const variantFromParam = (
  data: Selection,
  raw: string | string[] | null | undefined,
): PageVariant | null => {
  if (typeof raw !== 'string' || raw === '' || raw.length > MAX_PARAM_LENGTH) return null
  const value = raw.split(SEPARATOR).map(slugifyPt).join(SEPARATOR)
  return selectable(data).find((variant) => variantValue(data.groups, variant) === value) ?? null
}

/** Lê o antigo `?variant=<id>`; não numérico ou desconhecido → `null`. */
export const variantFromLegacyId = (
  data: ProductPageData,
  raw: string | string[] | undefined,
): PageVariant | null => {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null
  const id = Number(raw)
  return selectable(data).find((variant) => variant.id === id) ?? null
}
