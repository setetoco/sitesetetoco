import { type PostgresAdapter, sql } from '@payloadcms/db-postgres'
import type { PayloadRequest } from 'payload'

import type { Cart } from '@/payload-types'

/**
 * Trava a linha do carrinho até o commit da transação de banco do `req`: um UPDATE
 * sem efeito (não muda nem o `updatedAt`), atômico, só em carrinho ainda não
 * comprado. Quem mais mexe nesse carrinho ao mesmo tempo (criar tentativa de
 * pagamento, apagar) espera aqui e vê o que foi gravado. Devolve o carrinho travado
 * ou `null` se ele não existe ou já foi comprado (`purchasedAt`).
 */
export const lockCart = (req: PayloadRequest, id: number | string): Promise<Cart | null> =>
  req.payload.db.updateOne({
    collection: 'carts',
    where: { and: [{ id: { equals: id } }, { purchasedAt: { exists: false } }] },
    data: { purchasedAt: null, updatedAt: null },
    options: { atomic: true },
    req,
  })

/**
 * Quanto as escritas do cliente esperam a linha travada por outra transação. Quem espera segura
 * uma conexão do banco: sem prazo, uns poucos pedidos no mesmo carrinho ocupavam o pool inteiro e
 * a loja toda parava (P-1728). Passou do prazo: 409 "um de cada vez", e a tela relê o carrinho.
 * - `edit`: as rotas de item. Elas já esperam a vez numa fila sem conexão (`cartQueue.ts`), então
 *   só 1 por carrinho em cada processo chega aqui: dá para esperar uma edição de outro processo,
 *   a liquidação ou a junção do login.
 * - `api`: o `PATCH` e o `DELETE` pela API (o painel; a loja não os usa para editar). O Payload
 *   abre a transação antes do hook: cada um já tem a conexão, e esperar por ela em fila voltaria a
 *   ocupar o pool. Linha ocupada: desiste quase na hora.
 */
export const CART_LOCK_WAIT_MS = { edit: 2_000, api: 50 } as const

/** A resposta para a escrita que desistiu de esperar a trava: o carrinho está sendo mexido. */
export const CART_BUSY = 'Carrinho: altere um de cada vez.'

/** A espera pela trava passou do `lock_timeout` (SQLSTATE 55P03), na causa ou no próprio erro. */
function isLockTimeout(error: unknown): boolean {
  for (let e = error, depth = 0; e && depth < 5; depth++) {
    if ((e as { code?: unknown }).code === '55P03') return true
    e = (e as { cause?: unknown }).cause
  }
  return false
}

/**
 * `lockCart` para a escrita do cliente: espera a linha no máximo `CART_LOCK_WAIT_MS[wait]`.
 * Passou do prazo → `'busy'`, e a transação do `req` fica inválida (quem chama a desfaz). Travou →
 * o prazo volta ao padrão para o resto da transação. Precisa da transação do `req`: sem ela não há
 * trava que dure, e é erro.
 */
export async function lockCartForClient(
  req: PayloadRequest,
  id: number | string,
  wait: keyof typeof CART_LOCK_WAIT_MS,
): Promise<Cart | null | 'busy'> {
  const adapter = req.payload.db as unknown as PostgresAdapter
  const session = req.transactionID ? adapter.sessions?.[await req.transactionID] : undefined
  if (!session) throw new Error('Trava do carrinho sem transação do banco')
  await session.db.execute(sql.raw(`set local lock_timeout = ${CART_LOCK_WAIT_MS[wait]}`))
  let cart: Cart | null
  try {
    cart = await lockCart(req, id)
  } catch (error) {
    if (isLockTimeout(error)) return 'busy'
    throw error
  }
  await session.db.execute(sql.raw('set local lock_timeout to default'))
  return cart
}
