import {
  commitTransaction,
  createLocalReq,
  getPayload,
  initTransaction,
  type Payload,
  type PayloadRequest,
} from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import config from '@/payload.config'
import type { Cart, Transaction } from '@/payload-types'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Carrinho com transação (qualquer status) não pode ser apagado: sem ele, um pagamento
 * em dobro viraria pedido normal (settle.ts). A junção do carrinho de convidado no login
 * está em account-cart.int.spec.ts.
 */
let payload: Payload
const startedAt = new Date()
let productID: number
const REFUSED = 'Este carrinho tem pagamento registrado e não pode ser apagado.'

beforeAll(async () => {
  payload = await getPayload({ config })
  productID = (
    await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image: await fakeMedia(payload) }],
        title: 'Defumador',
        slug: `defumador-${startedAt.getTime()}`,
        _status: 'published',
        ...shippingData(),
        inventory: 10,
        priceInBRLEnabled: true,
        priceInBRL: 2000,
      },
    })
  ).id
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => deleteDocsCreatedSince(startedAt))

const cart = (data: Partial<Cart> = {}) =>
  payload.create({
    collection: 'carts',
    data: { items: [{ product: productID, quantity: 2 }], currency: 'BRL', ...data },
  })

const transactionOn = (
  cartID: number,
  status: Transaction['status'] = 'pending',
  req?: PayloadRequest,
) =>
  payload.create({
    collection: 'transactions',
    req,
    data: {
      customerEmail: 'cliente@exemplo.com.br',
      amount: 4000,
      currency: 'BRL',
      cart: cartID,
      items: [{ product: productID, quantity: 2, title: 'Defumador', unitPrice: 2000 }],
      paymentMethod: 'mercadopago',
      status,
      mercadopago: { reference: crypto.randomUUID() },
    },
  })

const cartExists = async (id: number) =>
  (await payload.find({ collection: 'carts', depth: 0, where: { id: { equals: id } } }))
    .totalDocs === 1

describe('apagar carrinho', () => {
  test.each([['pending'], ['failed'], ['succeeded']] as const)(
    'com transação %s → recusado em pt-BR, carrinho e transação continuam',
    async (status) => {
      const { id } = await cart()
      const tx = await transactionOn(id, status)
      await expect(payload.delete({ collection: 'carts', id })).rejects.toThrow(REFUSED)
      expect(await cartExists(id)).toBe(true)
      expect(
        (await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })).cart,
      ).toBe(id)
    },
  )

  test('sem transação → apaga', async () => {
    const { id } = await cart()
    await payload.delete({ collection: 'carts', id })
    expect(await cartExists(id)).toBe(false)
  })

  test('apagar enquanto uma tentativa de pagamento está sendo criada (linha travada) → espera o commit e recusa', async () => {
    const { id } = await cart()
    // Conexão A, como o createAttempt: trava a linha do carrinho e cria a transação; commit só depois.
    const reqA = await createLocalReq({}, payload)
    await initTransaction(reqA)
    await payload.db.updateOne({
      collection: 'carts',
      where: { and: [{ id: { equals: id } }, { purchasedAt: { exists: false } }] },
      data: { purchasedAt: null, updatedAt: null },
      options: { atomic: true },
      req: reqA,
    })
    const tx = await transactionOn(id, 'pending', reqA)
    // Conexão B: o delete começa agora, com a linha ainda travada por A.
    const deletion = payload.delete({ collection: 'carts', id }).then(
      () => 'apagado',
      (error: Error) => error.message,
    )
    // espera fixa de propósito: dá tempo de o `delete` chegar à trava e ficar parado nela
    // antes do commit; trocar por um sinal (a espera da trava no banco): P-2044
    await new Promise((resolve) => setTimeout(resolve, 300))
    await commitTransaction(reqA)
    expect(await deletion).toBe(REFUSED)
    expect(await cartExists(id)).toBe(true)
    expect((await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })).cart).toBe(
      id,
    )
  })

  test('o hook trava a linha do carrinho antes de contar, na transação de banco do delete', async () => {
    const { id } = await cart()
    const order: string[] = []
    const updateOne = payload.db.updateOne.bind(payload.db)
    const count = payload.db.count.bind(payload.db)
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if (args.collection === 'carts') order.push(`trava:${!!args.req?.transactionID}`)
      return updateOne(args)
    })
    vi.spyOn(payload.db, 'count').mockImplementation(async (args) => {
      if (args.collection === 'transactions') order.push(`contagem:${!!args.req?.transactionID}`)
      return count(args)
    })
    await payload.delete({ collection: 'carts', id })
    expect(order).toEqual(['trava:true', 'contagem:true'])
  })
})
