import { getCategories } from '@/utilities/getCategories'
import { getCachedGlobal } from '@/utilities/getGlobals'

import { FooterContent } from './FooterContent'

/** Rodapé da loja: conteúdo do global `footer` e categorias, ambiente decidido aqui. */
export async function Footer() {
  const [footer, categories] = await Promise.all([getCachedGlobal('footer', 1)(), getCategories()])
  const isProduction = process.env.NODE_ENV === 'production'

  return <FooterContent footer={footer} categories={categories} isProduction={isProduction} />
}
