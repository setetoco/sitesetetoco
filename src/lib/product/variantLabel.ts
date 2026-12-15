import type { PayloadRequest } from 'payload'

import { idOf } from '@/lib/product/stock'
import type { Product, Variant, VariantOption, VariantType } from '@/payload-types'

/**
 * O nome da variação como o carrinho o mostra ("Cor: Branca · Tamanho: Grande"), na ordem dos
 * tipos do produto, lido do banco (produto e variação podem vir sem nada populado). Para o
 * retrato da compra (decisão 4 da parte 5): gravado no item, a compra continua dizendo qual
 * variação foi, mesmo se a opção mudar de nome ou for apagada. Sem opção legível: `null`.
 */
export async function variantLabelOf(
  req: PayloadRequest,
  product: Pick<Product, 'variantTypes'>,
  variant: Pick<Variant, 'options'>,
): Promise<string | null> {
  const optionIds = (variant.options ?? []).flatMap((option) => idOf(option) ?? [])
  if (optionIds.length === 0) return null
  const { docs } = await req.payload.find({
    collection: 'variantOptions',
    where: { id: { in: optionIds } },
    depth: 1,
    limit: optionIds.length,
    pagination: false,
    select: { label: true, variantType: true },
    // Opção na lixeira ainda é a que a variação tem: o nome entra inteiro na compra.
    trash: true,
    req,
  })
  const options = docs as Pick<VariantOption, 'label' | 'variantType'>[]
  const typeOrder = (product.variantTypes ?? []).flatMap((rel) => idOf(rel) ?? [])
  const rank = (option: Pick<VariantOption, 'variantType'>) => {
    const at = typeOrder.indexOf(idOf(option.variantType) ?? -1)
    return at === -1 ? typeOrder.length : at
  }
  const label = [...options]
    .sort((a, b) => rank(a) - rank(b))
    .map((option) => {
      const type = option.variantType as VariantType | number
      return typeof type === 'object' && type?.label
        ? `${type.label}: ${option.label}`
        : option.label
    })
    .join(' · ')
  return label || null
}
