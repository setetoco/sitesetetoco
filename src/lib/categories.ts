/** As 8 categorias da loja, na ordem do cadastro. Seed e vitrine leem daqui. */
export const CATEGORIES = [
  'Firmas',
  'Pingentes',
  'Aromaterapia',
  'Pedrarias',
  'Naturais',
  'Chaveiros',
  'Velas',
  'Guias',
] as const

export type Category = (typeof CATEGORIES)[number]
