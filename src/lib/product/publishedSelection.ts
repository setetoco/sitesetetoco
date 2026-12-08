import type { Product } from '@/payload-types'

type Selected = { value: number | string | Product } | null | undefined

/**
 * Os produtos escolhidos à mão num bloco (Carrossel, Arquivo), só os publicados. A página lê
 * como o público: o escolhido que virou rascunho chega só como id (sem acesso) ou como
 * documento não publicado, e nenhum dos dois vira cartão.
 */
export function publishedSelection(selected: Selected[] | null | undefined): Product[] {
  return (selected ?? []).flatMap((item) => {
    const value = item?.value
    return typeof value === 'object' && value?._status === 'published' ? [value] : []
  })
}
