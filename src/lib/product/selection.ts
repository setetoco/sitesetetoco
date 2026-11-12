import { slugifyPt } from '@/fields/slug'

import { hasStock } from './stock'
import type { PageVariant, ProductPageData, VariantChoice, VariantGroup } from './types'

/** `?variacao=verde_grande`: um slug por grupo, na ordem dos grupos. */
export const VARIANT_PARAM = 'variacao'
/** Endereço antigo do exemplo (`?variant=<id>`): aceito e trocado pelo novo. */
export const LEGACY_VARIANT_PARAM = 'variant'

/** O `slugifyPt` nunca gera `_`, então ele separa os grupos sem ambiguidade. */
const SEPARATOR = '_'
/** Acima disso o valor nem é lido (link adulterado): página na escolha padrão. */
const MAX_PARAM_LENGTH = 200

/** Opção da variação em cada grupo, na ordem dos grupos (`undefined` onde falta). */
const choicesOf = (groups: VariantGroup[], variant: Pick<PageVariant, 'optionIds'>) =>
  groups.map((group) => group.options.find((option) => variant.optionIds.includes(option.id)))

/**
 * Variação que a página pode mostrar: uma opção em cada grupo e nenhuma opção
 * fora deles (opção apagada no painel tira a variação da escolha). Sem grupo
 * não há escolha: variação sem opção viraria um botão sem nome.
 */
const isSelectable = (groups: VariantGroup[], variant: Pick<PageVariant, 'optionIds'>): boolean =>
  groups.length > 0 &&
  variant.optionIds.length === groups.length &&
  choicesOf(groups, variant).every((choice) => choice !== undefined)

/**
 * Opções da variação, uma por grupo e na ordem dos grupos; `null` se a página
 * não pode mostrá-la (`isSelectable`). O carrinho usa a mesma regra para o
 * `?variacao=` da linha (`src/lib/cart/lines.ts`).
 */
export const selectableChoices = (
  groups: VariantGroup[],
  variant: Pick<PageVariant, 'optionIds'>,
): VariantChoice[] | null =>
  isSelectable(groups, variant)
    ? choicesOf(groups, variant).flatMap((choice) => choice ?? [])
    : null

/** O que a escolha da variação precisa: a página inteira ou só a parte que vai ao navegador. */
type Selection = Pick<ProductPageData, 'hasVariants' | 'groups' | 'variants'>

const selectable = (data: Selection): PageVariant[] =>
  data.hasVariants ? data.variants.filter((variant) => isSelectable(data.groups, variant)) : []

/** Valor do `?variacao`: slugs das opções na ordem dos grupos, unidos por `_`. */
export const variantValue = (
  groups: VariantGroup[],
  variant: Pick<PageVariant, 'optionIds'>,
): string =>
  choicesOf(groups, variant)
    .flatMap((choice) => choice?.slug ?? [])
    .join(SEPARATOR)

/** Comprável: com preço vendável e estoque (`hasStock`). */
export const isBuyable = (variant: PageVariant): boolean =>
  variant.cents !== null && hasStock(variant.inventory)

/**
 * À venda agora (o selo, o botão de compra e o "em estoque" do JSON-LD): com
 * variações, a variação dada comprável (`null` = nenhuma para mostrar); sem
 * variações, o estoque do produto.
 */
export const isAvailable = (
  data: Pick<ProductPageData, 'hasVariants' | 'inventory'>,
  variant: PageVariant | null,
): boolean => (data.hasVariants ? variant !== null && isBuyable(variant) : hasStock(data.inventory))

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

/**
 * Variação para onde vai o clique numa opção do seletor. Candidatas = as que a
 * página pode mostrar e que têm a opção.
 * 1. Entre as compráveis, a que guarda a escolha atual de cada outro grupo, na
 *    ordem dos grupos (o 1º pesa mais; guardar todas = a combinação exata);
 *    empate → a mais barata; empate → a primeira.
 * 2. Nenhuma comprável: a combinação exata, senão a primeira candidata — só
 *    para o estado "sem estoque" e o anúncio, nunca escolhida.
 * 3. Nenhuma candidata → `null` ("indisponível").
 * Por grupo e não por quantidade de escolhas guardadas: assim, clicar as opções
 * de uma comprável na ordem dos grupos sempre chega nela (cada clique guarda os
 * grupos anteriores, e ela mesma é candidata que os guarda).
 */
export const variantForChoice = (
  { groups, variants }: Pick<Selection, 'groups' | 'variants'>,
  selected: PageVariant,
  optionId: number,
): PageVariant | null => {
  const candidates = variants.filter(
    (variant) => isSelectable(groups, variant) && variant.optionIds.includes(optionId),
  )
  // No grupo da própria opção nada se guarda: ou todas as candidatas têm a escolha atual, ou nenhuma.
  const closest = choicesOf(groups, selected).reduce((remaining, current) => {
    const keeping = remaining.filter(
      (variant) => current !== undefined && variant.optionIds.includes(current.id),
    )
    return keeping.length > 0 ? keeping : remaining
  }, candidates.filter(isBuyable))
  const isExact = (variant: PageVariant) =>
    variant.optionIds.every((id) => id === optionId || selected.optionIds.includes(id))
  return cheapest(closest) ?? candidates.find(isExact) ?? candidates[0] ?? null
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
