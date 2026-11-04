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
