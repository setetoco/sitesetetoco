import type { Page } from '@playwright/test'
import type { Payload } from 'payload'

import { base } from './checkoutE2e'
import { createPaidOrder } from './paidOrder'

const context = { disableRevalidate: true }

/**
 * A conta de uma cliente com tudo o que a loja guarda dela: nome, e-mail, endereço, carrinho e pedido pago.
 * Devolve o código do pedido.
 */
export async function createFullAccount(
  payload: Payload,
  data: { email: string; password: string; name: string; street?: string; reference?: string },
): Promise<string> {
  const { email, password, name, street, reference } = data
  const { id: customer } = await payload.create({
    collection: 'users',
    data: { email, password, name, roles: ['customer'] },
    // Como no cadastro da loja: num banco sem contas (o da CI), a 1ª viraria admin (`ensureFirstUserIsAdmin`).
    context: { ...context, publicSignup: true },
  })
  const { docs } = await payload.find({
    collection: 'products',
    where: { slug: { equals: 'e2e-catalogo-02' } },
    depth: 0,
    limit: 1,
  })
  const product = docs[0]!.id
  await payload.create({
    collection: 'carts',
    data: { customer, currency: 'BRL', items: [{ product, quantity: 2 }] },
    context,
  })
  if (street)
    await payload.create({
      collection: 'addresses',
      data: { customer, addressLine1: street, country: 'BR' },
      context,
    })
  return createPaidOrder(payload, { customer, product, reference })
}

/** Pelo e-mail: apaga também a conta que ficou pela metade. */
export async function deleteFullAccount(payload: Payload, email: string): Promise<void> {
  const found = await payload.find({
    collection: 'users',
    where: { email: { equals: email } },
    depth: 0,
    limit: 1,
  })
  const customer = found.docs[0]?.id
  if (!customer) return
  const mine = { where: { customer: { equals: customer } }, context }
  const { docs } = await payload.find({
    collection: 'transactions',
    where: mine.where,
    depth: 0,
    pagination: false,
  })
  const transaction = { in: docs.map(({ id }) => id) }
  await payload.delete({ collection: 'paymentEvents', where: { transaction }, context })
  for (const collection of ['transactions', 'orders', 'carts', 'addresses'] as const)
    await payload.delete({ collection, ...mine })
  await payload.delete({ collection: 'users', id: customer, context })
}

/** Entra pela rota do login, cada vez de um IP de documentação sorteado (a produção limita por IP). */
export async function signInFromNewIp(page: Page, email: string, password: string) {
  const block = () => Math.floor(Math.random() * 0xffff).toString(16)
  return page.request.post(`${base}/api/users/login`, {
    data: { email, password },
    headers: { 'x-forwarded-for': `2001:db8:${block()}:${block()}::1` },
  })
}
