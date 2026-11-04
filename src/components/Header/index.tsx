import { getCategories } from '@/utilities/getCategories'
import { getCachedGlobal } from '@/utilities/getGlobals'

import { HeaderClient } from './index.client'

/** Cabeçalho da loja: conteúdo do global `header` e categorias, ambiente decidido aqui. */
export async function Header() {
  const [header, categories] = await Promise.all([
    getCachedGlobal('header', 1)(),
    getCategories(),
  ])
  const isProduction = process.env.NODE_ENV === 'production'

  return <HeaderClient header={header} categories={categories} isProduction={isProduction} />
}
