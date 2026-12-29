import { ValidationError, type CollectionBeforeChangeHook } from 'payload'

import { orderDeliveryFields } from '@/fields/checkoutData'
import { stripCepMask } from '@/lib/brFields'
import { deliverySchema } from '@/lib/checkout/contract'
import type { Order } from '@/payload-types'

/** Os campos da entrega na ordem do contrato, com o vazio sempre igual. */
const fieldsOf = (delivery: Order['delivery']) =>
  Object.fromEntries(
    Object.keys(deliverySchema.shape).map((key) => [
      key,
      delivery?.[key as keyof typeof deliverySchema.shape] ?? '',
    ]),
  )

/** O nome do campo no painel, para a recusa dizer "CEP", e não o nome técnico. */
const labelOf = (key: string): string => {
  const field = orderDeliveryFields.fields.find((f) => 'name' in f && f.name === key)
  return field && 'label' in field && typeof field.label === 'string' ? field.label : key
}

/**
 * O endereço que o dono corrige no pedido (D-0100) segue a regra do checkout: sem rua, cidade ou estado, a
 * cliente deixaria de ver a entrega. Só quando ele muda: o pedido antigo sem endereço segue salvando o
 * andamento. A loja (sem conta) grava o que o checkout já conferiu.
 */
export const checkDeliveryEdit: CollectionBeforeChangeHook<Order> = ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (operation !== 'update' || !req.user) return data
  const typed = fieldsOf(data.delivery)
  if (JSON.stringify(typed) === JSON.stringify(fieldsOf(originalDoc?.delivery))) return data
  const { data: delivery, error } = deliverySchema.safeParse({
    ...typed,
    // O painel não tem a máscara da tela da Entrega: o traço do CEP sai aqui.
    postalCode: stripCepMask(String(typed.postalCode)),
  })
  if (error) {
    // Um aviso por campo: o vazio também falha no formato.
    const byField = new Map(
      error.issues.toReversed().map(({ message, path }) => [String(path[0]), message]),
    )
    throw new ValidationError(
      {
        collection: 'orders',
        errors: Object.keys(deliverySchema.shape)
          .filter((key) => byField.has(key))
          .map((key) => ({
            label: labelOf(key),
            message: byField.get(key)!,
            path: `delivery.${key}`,
          })),
        req,
      },
      req.t,
    )
  }
  const saved = Object.fromEntries(
    Object.entries(delivery).map(([key, value]) => [key, value || null]),
  )
  return { ...data, delivery: saved as Order['delivery'] }
}
