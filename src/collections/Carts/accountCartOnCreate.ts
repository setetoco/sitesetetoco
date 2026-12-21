import type { CollectionBeforeOperationHook } from 'payload'

import { checkRole } from '@/access/utilities'
import type { User } from '@/payload-types'

/**
 * O carrinho criado sem dono pela cliente logada é da conta dela, não de convidado (D-0036: só
 * compra quem tem conta, e o carrinho da conta não tem segredo). O provider do plugin cria o
 * carrinho com a conta que ELE leu (`customer: user?.id`), numa leitura do `/api/users/me` à
 * parte da do `useAuth`, que libera o "Adicionar" (`useCartState`). Quando a dele volta depois do
 * clique, o pedido chega sem `customer`: sem isto, o carrinho nascia de convidado, com segredo,
 * fora da conta, e o Pagamento o recusava ("Este carrinho não é o da sua conta"), também depois de
 * recarregar (o plugin restaura o de convidado do navegador).
 *
 * Só na criação, só sem dono no pedido e só para quem tem o papel de cliente, a mesma regra de
 * quem paga (`buyerOf`, src/payments/mercadopago/initiate/attempt.ts): a conta que também é
 * admin compra como cliente; o admin só admin, no painel, segue como antes. O dono enviado
 * continua passando pela regra do campo (`ownCustomer`, src/fields/cartServerFields.ts), que
 * aceita a própria conta. Antes da regra do campo e do segredo do convidado (`cartSubtotal`, que
 * só gera o segredo para o carrinho sem dono).
 */
export const accountCartOnCreate: CollectionBeforeOperationHook = ({ args, operation, req }) => {
  if (operation !== 'create') return args
  const user = req.user as (User & { collection?: string }) | null | undefined
  if (!user || user.collection !== 'users') return args
  if (!checkRole(['customer'], user)) return args
  const data = args.data as Record<string, unknown> | undefined
  if (!data || Array.isArray(data) || data.customer != null) return args
  return { ...args, data: { ...data, customer: user.id } }
}
