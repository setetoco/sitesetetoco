import { formatBRLWhole } from '@/lib/locale'

/**
 * Regras do global "Catálogo" (faixas de preço e sinônimos da busca), sem
 * banco: o global valida com elas ao salvar e a loja monta as faixas.
 */

/** Faixa do filtro de preço: `minCents` excluído, `maxCents` incluído (`null` = sem teto), como diz o rótulo. */
export type PriceRange = { id: string; label: string; minCents: number; maxCents: number | null }

/** Limites do protótipo, em reais: "Até R$ 50", "R$ 50 a R$ 100", "R$ 100 a R$ 200", "Acima de R$ 200". */
export const DEFAULT_PRICE_LIMITS = [50, 100, 200]

const MAX_PRICE_LIMITS = 5

/** Limites em reais (já válidos) → faixas com id para o endereço e rótulo em pt-BR. */
export function priceRanges(limits: number[]): PriceRange[] {
  return [0, ...limits].map((min, i) => {
    const max = limits[i]
    if (max === undefined) {
      return {
        id: `${min}-mais`,
        label: `Acima de ${formatBRLWhole(min)}`,
        minCents: min * 100,
        maxCents: null,
      }
    }
    return i === 0
      ? { id: `ate-${max}`, label: `Até ${formatBRLWhole(max)}`, minCents: 0, maxCents: max * 100 }
      : {
          id: `${min}-${max}`,
          label: `${formatBRLWhole(min)} a ${formatBRLWhole(max)}`,
          minCents: min * 100,
          maxCents: max * 100,
        }
  })
}

/** De 1 a 5 limites, inteiros maiores que zero, em ordem crescente: sem buraco nem sobreposição. */
export function validatePriceLimits(limits: unknown): true | string {
  if (!Array.isArray(limits) || limits.length < 1 || limits.length > MAX_PRICE_LIMITS) {
    return `Informe de 1 a ${MAX_PRICE_LIMITS} limites.`
  }
  if (!limits.every((limit) => Number.isInteger(limit) && limit > 0)) {
    return 'Cada limite deve ser um valor inteiro em reais, maior que zero.'
  }
  if (limits.some((limit, i) => i > 0 && limit <= limits[i - 1])) {
    return 'Os limites devem estar em ordem crescente, sem repetir.'
  }
  return true
}

/** Termo para comparar: minúsculas, sem acento, espaços colapsados ("Iemanjá" = "iemanja"). */
export function normalizeTerm(term: string): string {
  return term.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Tudo que não é letra nem número separa palavras (espaço, pontuação, `%`, `_`, `\`). */
export const WORD_SEPARATOR = /[^\p{L}\p{N}]+/u

/**
 * Frase pronta para comparar com o texto do produto: minúsculas, sem acento,
 * e cada sequência de pontuação ou espaço vira um espaço só ("Pomba-gira" →
 * "pomba gira"). As palavras vazias ficam, porque o texto do produto as tem
 * ("fio de contas"). A busca e o índice usam a mesma função (`src/lib/search`).
 */
export function normalizePhrase(text: string): string {
  return normalizeTerm(text).split(WORD_SEPARATOR).filter(Boolean).join(' ')
}

/**
 * Cada grupo com 2 ou mais termos, nenhum vazio, nenhum repetido no grupo ou em
 * outro grupo. Repetido como a busca vê (`normalizePhrase`): "Pomba-gira" e
 * "Pomba Gira" são o mesmo termo.
 */
export function validateSynonymGroups(groups: { terms: { term: string }[] }[]): true | string {
  const seen = new Set<string>()
  for (const { terms } of groups) {
    if (terms.length < 2) return 'Cada grupo de sinônimos precisa de pelo menos 2 termos.'
    for (const { term } of terms) {
      const normalized = normalizePhrase(term)
      if (!normalized) return 'Os termos dos sinônimos não podem ficar vazios.'
      if (seen.has(normalized))
        return `O termo "${term.trim()}" aparece mais de uma vez nos sinônimos.`
      seen.add(normalized)
    }
  }
  return true
}
