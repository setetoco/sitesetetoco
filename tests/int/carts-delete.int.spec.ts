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

/**
 * Carrinho com transação (qualquer status) não pode ser apagado: sem ele, um pagamento
 * em dobro viraria pedido normal (settle.ts). A mescla de carrinho de convidado no login
 * (mergeCart do plugin) apaga o carrinho de origem e engole o erro: a mescla segue.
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
        layout: [],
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

describe('mescla do carrinho de convidado no login (mergeCart do plugin)', () => {
  test('carrinho de convidado com transação → itens mesclados, sem erro, carrinho de origem continua', async () => {
    const user = await payload.create({
      collection: 'users',
      data: {
        email: `cliente-${startedAt.getTime()}@exemplo.com.br`,
        password: 'senha-de-teste',
        roles: ['customer'],
      },
    })
    const target = await cart({ customer: user.id, items: [{ product: productID, quantity: 1 }] })
    const source = await cart()
    const tx = await transactionOn(source.id)
    // O segredo do convidado só sai na criação (afterRead do plugin) ou direto do banco.
    const secret =
      source.secret ??
      (
        await payload.db.findOne<Cart>({
          collection: 'carts',
          where: { id: { equals: source.id } },
        })
      )?.secret
    expect(secret).toBeTruthy()

    const endpoints = payload.collections.carts.config.endpoints || []
    const merge = endpoints.find((e) => e.path === '/:id/merge')!
    const req = Object.assign(await createLocalReq({ user }, payload), {
      routeParams: { id: String(target.id) },
      data: { sourceCartID: source.id, sourceSecret: secret },
    })
    const res = await merge.handler(req)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ success: true })

    const merged = await payload.findByID({ collection: 'carts', id: target.id, depth: 0 })
    expect(merged.items?.map((i) => [i.product, i.quantity])).toEqual([[productID, 3]])
    expect(await cartExists(source.id)).toBe(true)
    expect((await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })).cart).toBe(
      source.id,
    )
  })
})
