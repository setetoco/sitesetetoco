import type { IconName } from '@/components/ui/icon'

/**
 * Ícone de cada categoria inicial (nome em `CATEGORIES`), como a fileira de
 * categorias de docs/prototypes/home.html. Vira as opções do campo `icon` da
 * coleção `categories` e o ícone que o seed grava.
 */
export const CATEGORY_ICONS = {
  Firmas: 'goblet',
  Pingentes: 'pendant',
  Aromaterapia: 'droplet',
  Pedrarias: 'gem',
  Naturais: 'leaf',
  Chaveiros: 'key',
  Velas: 'candle',
  Guias: 'beads',
} as const satisfies Record<string, IconName>

/** Categoria sem ícone escolhido usa o heptagrama da marca. */
export const DEFAULT_CATEGORY_ICON: IconName = 'heptagram'

/**
 * O desenho de uma categoria (o ícone escolhido no painel, ou o heptagrama): a
 * fileira e o menu o mostram, e o substituto da foto do produto também.
 */
export const categoryIcon = (icon: IconName | null | undefined): IconName =>
  icon ?? DEFAULT_CATEGORY_ICON
