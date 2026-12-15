import type { Field, FieldAccess } from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { idOf } from '@/lib/product/stock'

/**
 * Dono do carrinho ao criar pela API: o admin, ou a conta logada pondo a si mesma (o provider
 * faz isso ao criar o carrinho). Outra conta ou convidado: o valor enviado é ignorado. Sem
 * isto, um convidado criaria um carrinho "da" conta de outra pessoa, que o veria como dela
 * (achado F5 do Claude Security). Trocar o dono de um carrinho que já existe é só do admin: o
 * de convidado passa para a conta só pela junção do login (`/conta/carrinho`), com as recusas
 * dela; o `PATCH` com o segredo (o `onLogin` do plugin) não passa mais.
 */
const ownCustomer: FieldAccess = ({ req, data }) =>
  isAdmin({ req }) || (!!req.user && idOf(data?.customer) === req.user.id)

/**
 * `customer` e `purchasedAt` do carrinho só pelo servidor (a Local API, que não confere
 * acesso: `settlePayment`, o seed) e pelo admin. A data da compra marca o carrinho como
 * comprado, e o cliente não a grava (achado F13). Para na subida se o plugin mudar os campos.
 */
export function withCartServerFields(fields: Field[]): Field[] {
  const access: Record<string, { create: FieldAccess; update: FieldAccess }> = {
    customer: { create: ownCustomer, update: isAdmin },
    purchasedAt: { create: isAdmin, update: isAdmin },
  }
  const found = new Set<string>()
  const result = fields.map((field): Field => {
    if (!('name' in field) || !(field.name in access) || field.type === 'ui') return field
    found.add(field.name)
    return { ...field, access: { ...field.access, ...access[field.name] } } as Field
  })
  for (const name of Object.keys(access)) {
    if (!found.has(name)) {
      throw new Error(`withCartServerFields: campo "${name}" não encontrado em carts.`)
    }
  }
  return result
}
