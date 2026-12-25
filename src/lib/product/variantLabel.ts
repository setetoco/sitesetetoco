import type { PayloadRequest } from 'payload'

import { idOf } from '@/lib/product/stock'
import type { Product, Variant, VariantOption, VariantType } from '@/payload-types'

/**
 * A variação tem uma opção para cada tipo do produto (Cor e Tamanho)? Sem uma delas não se sabe o que
 * enviar, e ela não é vendida: a página não a oferece, a linha do carrinho fica "Indisponível" e o
 * pagamento a recusa. `options`: só as que quem chama consegue ler. A apagada e a que está na lixeira
 * faltam; restaurada, a variação volta a vender.
 */
export function hasEveryOption(
  product: Pick<Product, 'variantTypes'>,
  options: readonly Pick<VariantOption, 'variantType'>[],
): boolean {
  const types = (product.variantTypes ?? []).flatMap((type) => idOf(type) ?? [])
  const filled = new Set(options.map((option) => idOf(option.variantType)))
  return types.length > 0 && types.every((type) => filled.has(type))
}

/**
 * As variações que a página do produto oferece: uma opção para cada tipo (`hasEveryOption`) e nenhuma
 * fora deles. Só elas contam no preço e na disponibilidade que a loja mostra (página, catálogo, busca,
 * home e Google). Variações lidas com `offeredVariantsQuery` (src/lib/product/stock.ts).
 */
export function offeredVariants<V extends Pick<Variant, 'options'>>(
  product: Pick<Product, 'variantTypes'>,
  variants: readonly V[],
): V[] {
  return variants.filter(({ options }) => {
    const readable = (options ?? []).flatMap((option) =>
      typeof option === 'object' && option && typeof option.variantType === 'object' ? option : [],
    )
    return options?.length === product.variantTypes?.length && hasEveryOption(product, readable)
  })
}

type ReadOption = Pick<VariantOption, 'id' | 'label' | 'variantType'>

/**
 * As opções das variações, lidas do banco numa consulta só, cada uma com o tipo dela: a apagada e a
 * que está na lixeira não vêm.
 */
export async function readOptions(
  req: PayloadRequest,
  variants: readonly Pick<Variant, 'options'>[],
): Promise<ReadOption[]> {
  const ids = [
    ...new Set(variants.flatMap(({ options }) => (options ?? []).flatMap((o) => idOf(o) ?? []))),
  ]
  if (ids.length === 0) return []
  const { docs } = await req.payload.find({
    collection: 'variantOptions',
    where: { id: { in: ids } },
    depth: 1,
    limit: ids.length,
    pagination: false,
    select: { label: true, variantType: true },
    // Quem chama já decide pela regra da venda; nada disto vai ao navegador.
    overrideAccess: true,
    req,
  })
  return docs as ReadOption[]
}

/** A variação tem uma opção para cada tipo do produto (`hasEveryOption`), entre as de `readOptions`? */
export function isComplete(
  product: Pick<Product, 'variantTypes'>,
  variant: Pick<Variant, 'options'>,
  read: readonly ReadOption[],
): boolean {
  const own = new Set((variant.options ?? []).map((option) => idOf(option)))
  return hasEveryOption(
    product,
    read.filter((option) => own.has(option.id)),
  )
}

/**
 * O nome da variação como o carrinho o mostra ("Cor: Branca · Tamanho: Grande"), na ordem dos
 * tipos do produto, lido do banco (produto e variação podem vir sem nada populado). Para o
 * retrato da compra (decisão 4 da parte 5): gravado no item, a compra continua dizendo qual
 * variação foi, mesmo se a opção mudar de nome ou for apagada. Falta a opção de um tipo
 * (`hasEveryOption`): `null`, e quem cobra recusa.
 */
export async function variantLabelOf(
  req: PayloadRequest,
  product: Pick<Product, 'variantTypes'>,
  variant: Pick<Variant, 'options'>,
): Promise<string | null> {
  const options = await readOptions(req, [variant])
  if (!hasEveryOption(product, options)) return null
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
