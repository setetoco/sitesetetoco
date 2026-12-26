// @vitest-environment node
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import type { PaymentResponse } from '@/payments/mercadopago/client'
import { settlePayment } from '@/payments/mercadopago/settle'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Apagar a conta (P-2106, decisão 5 da parte 6): os endereços e os carrinhos abertos dela saem
 * junto (nome, telefone e endereço não ficam soltos no banco). Fica o que é da compra: o pedido,
 * a tentativa, o carrinho comprado e todo carrinho com tentativa, em qualquer situação (um Pix
 * pago depois vira pedido, como sempre).
 */
let payload: Payload
const startedAt = new Date()
let productID: number

beforeAll(async () => {
  payload = await getPayload({ config })
  productID = (
    await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image: await fakeMedia(payload) }],
        title: 'Vela de sete dias',
        slug: `vela-apagar-conta-${Date.now()}`,
        _status: 'published',
        ...shippingData(),
        inventory: 50,
        priceInBRLEnabled: true,
        priceInBRL: 5000,
      },
    })
  ).id
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => deleteDocsCreatedSince(startedAt))

let seq = 0
const customer = () =>
  payload.create({
    collection: 'users',
    data: {
      email: `apagar-conta-${Date.now()}-${++seq}@exemplo.com.br`,
      password: 'senha-de-teste-123',
      roles: ['customer'],
    },
    // Num banco sem contas, a 1ª viraria admin.
    context: { publicSignup: true },
  })

const address = (id: number) =>
  payload.create({
    collection: 'addresses',
    data: {
      customer: id,
      firstName: 'Maria',
      lastName: 'da Silva',
      phone: '11987654321',
      addressLine1: 'Rua das Flores, 10',
      city: 'São Paulo',
      state: 'SP',
      postalCode: '01001000',
      country: 'BR',
    },
  })

const cart = (id: number, extra: Record<string, unknown> = {}) =>
  payload.create({
    collection: 'carts',
    data: { customer: id, items: [{ product: productID, quantity: 1 }], currency: 'BRL', ...extra },
  })

const exists = async (collection: 'addresses' | 'carts' | 'transactions', id: number) =>
  (await payload.db.findOne({ collection, where: { id: { equals: id } } })) !== null

describe('apagar a conta', () => {
  test('apaga os endereços e os carrinhos abertos dela; os de outra conta ficam', async () => {
    const [ana, bia] = [await customer(), await customer()]
    const [anaAddress, biaAddress] = [await address(ana.id), await address(bia.id)]
    const [anaCart, biaCart] = [await cart(ana.id), await cart(bia.id)]
    await payload.delete({ collection: 'users', id: ana.id })
    expect(await exists('addresses', anaAddress.id)).toBe(false)
    expect(await exists('carts', anaCart.id)).toBe(false)
    expect(await exists('addresses', biaAddress.id)).toBe(true)
    expect(await exists('carts', biaCart.id)).toBe(true)
  })

  test('fica o carrinho comprado', async () => {
    const ana = await customer()
    const bought = await cart(ana.id, { purchasedAt: new Date().toISOString() })
    await payload.delete({ collection: 'users', id: ana.id })
    expect(await exists('carts', bought.id)).toBe(true)
  })

  test('um carrinho que não sai (o Payload devolve o erro): nada sai, a conta fica', async () => {
    const ana = await customer()
    const anaAddress = await address(ana.id)
    await cart(ana.id)
    const original = payload.delete.bind(payload)
    vi.spyOn(payload, 'delete').mockImplementation(((args: { collection: string }) =>
      args.collection === 'carts'
        ? Promise.resolve({ docs: [], errors: [{ id: 0, message: 'recusado' }] })
        : original(args as Parameters<typeof original>[0])) as typeof payload.delete)
    await expect(payload.delete({ collection: 'users', id: ana.id })).rejects.toThrow()
    vi.restoreAllMocks()
    expect(
      await payload.db.findOne({ collection: 'users', where: { id: { equals: ana.id } } }),
    ).not.toBeNull()
    expect(await exists('addresses', anaAddress.id)).toBe(true)
  })

  test('fica o carrinho de uma tentativa recusada (a tentativa aponta para ele)', async () => {
    const ana = await customer()
    const refused = await cart(ana.id)
    const tx = await payload.create({
      collection: 'transactions',
      data: {
        customer: ana.id,
        amount: 5000,
        currency: 'BRL',
        cart: refused.id,
        items: [{ product: productID, quantity: 1, title: 'Vela de sete dias', unitPrice: 5000 }],
        paymentMethod: 'mercadopago',
        status: 'failed',
        mercadopago: { reference: crypto.randomUUID() },
      },
    })
    await payload.delete({ collection: 'users', id: ana.id })
    expect(await exists('carts', refused.id)).toBe(true)
    expect(await exists('transactions', tx.id)).toBe(true)
  })

  test('o admin apaga uma conta de cada vez: o lote é recusado e nada sai', async () => {
    const admin = await payload.create({
      collection: 'users',
      data: {
        email: `apagar-conta-admin-${Date.now()}@exemplo.com.br`,
        password: 'senha-de-teste-123',
        roles: ['admin'],
      },
    })
    const ana = await customer()
    const anaAddress = await address(ana.id)
    await expect(
      payload.delete({
        collection: 'users',
        where: { id: { equals: ana.id } },
        overrideAccess: false,
        user: admin,
      }),
    ).rejects.toMatchObject({ status: 403 })
    expect(
      await payload.db.findOne({ collection: 'users', where: { id: { equals: ana.id } } }),
    ).not.toBeNull()
    expect(await exists('addresses', anaAddress.id)).toBe(true)
    // Uma por vez, pelo id, o admin apaga.
    await payload.delete({ collection: 'users', id: ana.id, overrideAccess: false, user: admin })
    expect(await exists('addresses', anaAddress.id)).toBe(false)
  })

  test('a lista de contas do painel avisa o que sai junto (D-0058)', () => {
    const users = payload.collections.users.config
    expect(users.admin.description).toBe(
      'Apagar uma conta apaga também os endereços salvos e os carrinhos abertos dela. Pedidos e pagamentos ficam.',
    )
  })

  test('Pix aberto: o carrinho dele fica, e o pagamento que chega depois vira pedido', async () => {
    const ana = await customer()
    const open = await cart(ana.id)
    const reference = crypto.randomUUID()
    const tx = await payload.create({
      collection: 'transactions',
      data: {
        customer: ana.id,
        amount: 5000,
        currency: 'BRL',
        cart: open.id,
        items: [{ product: productID, quantity: 1, title: 'Vela de sete dias', unitPrice: 5000 }],
        paymentMethod: 'mercadopago',
        status: 'pending',
        mercadopago: { reference },
        contact: { name: 'Maria da Silva', phone: '11987654321', cpf: '52998224725' },
      },
    })
    await payload.delete({ collection: 'users', id: ana.id })
    expect(await exists('carts', open.id)).toBe(true)
    expect(await exists('transactions', tx.id)).toBe(true)

    const payment = {
      id: `ORDTSTAPAGAR${Date.now()}`,
      status: 'approved',
      status_detail: 'accredited',
      transaction_amount: 50,
      currency_id: 'BRL',
      external_reference: reference,
      payment_method_id: 'pix',
      installments: 1,
      date_last_updated: new Date().toISOString(),
    } as PaymentResponse
    await settlePayment(await createLocalReq({}, payload), payment)
    const settled = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
    expect(settled.status).toBe('succeeded')
    const { docs } = await payload.find({
      collection: 'orders',
      where: { transactions: { contains: tx.id } },
      depth: 0,
    })
    expect(docs).toHaveLength(1)
  })
})
