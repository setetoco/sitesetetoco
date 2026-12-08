import type { Metadata } from 'next'

import { CartPage } from '@/components/Cart/CartPage.client'
import { Breadcrumb } from '@/components/catalog/Breadcrumb'
import { NOINDEX } from '@/lib/catalog/pageSetup'
import { getCategories } from '@/lib/catalog/getCategories'

/**
 * `/carrinho` (spec "A página `/carrinho`"). O carrinho só existe no navegador
 * (o do convidado fica no `localStorage` do plugin): aqui vêm só o caminho e as
 * categorias do carrinho vazio; o resto é o `CartPage`.
 */
export default async function CartRoute() {
  const categories = await getCategories()
  return (
    <div className="mx-auto w-full max-w-loja px-5 pt-6 pb-14">
      <Breadcrumb
        items={[
          { name: 'Início', href: '/' },
          { name: 'Carrinho', href: '/carrinho' },
        ]}
      />
      <CartPage categories={categories.map(({ title, href }) => ({ title, href }))} />
    </div>
  )
}

export const metadata: Metadata = {
  title: 'Carrinho',
  // Página pessoal: fora do Google.
  robots: NOINDEX,
}
