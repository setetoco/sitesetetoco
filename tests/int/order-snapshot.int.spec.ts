// @vitest-environment node
import { createLocalReq, getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { ORDER_CODE_PATTERN } from '@/lib/orderCode'
import { variantLabelOf } from '@/lib/product/variantLabel'
import type { Order, User } from '@/payload-types'
import config from '@/payload.config'
import { cartCharge } from '@/payments/mercadopago/amount'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Retrato da compra completo (parte 5 do checkout, passo 4; decisões 4 e 7): a compra grava o
 * nome da variação ("Cor: Branca") e o pedido nasce com um código curto, não sequencial, que a
 * cliente vê no lugar do número do banco.
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-de-teste-longa'
let admin: User
let customer: User
let photo: number

const user = (role: 'admin' | 'customer') =>
  payload.create({
    collection: 'users',
    data: {
      email: `${role}-${Date.now()}-${Math.random()}@exemplo.com.br`,
      password: PASSWORD,
      roles: [role],
    },
  })

async function rest(path: string, as?: User, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  if (as) {
    const { token } = await payload.login({
      collection: 'users',
      data: { email: as.email, password: PASSWORD },
    })
    headers.set('Authorization', `JWT ${token}`)
  }
  if (init.body) headers.set('Content-Type', 'application/json')
  const response = await handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api${path}`, { ...init, headers }),
  })
  const text = await response.text()
  return { status: response.status, json: () => JSON.parse(text) }
}

const stamp = () => `${Date.now()}-${Math.random()}`.replace('.', '')

/** Produto com 2 tipos de variação (Cor, Tamanho) e uma variação publicada. */
async function variantProduct() {
  const s = stamp()
  const [cor, tamanho] = await Promise.all(
    [
      ['cor', 'Cor'],
      ['tamanho', 'Tamanho'],
    ].map(([name, label]) =>
      payload.create({
        collection: 'variantTypes',
        data: { name: `${name}-${s}`, label: label! },
        context: { disableRevalidate: true },
      }),
    ),
  )
  const branca = await payload.create({
    collection: 'variantOptions',
    data: { variantType: cor!.id, label: 'Branca', value: `branca-${s}` },
    context: { disableRevalidate: true },
  })
  const grande = await payload.create({
    collection: 'variantOptions',
    data: { variantType: tamanho!.id, label: 'Grande', value: `grande-${s}` },
    context: { disableRevalidate: true },
  })
  const product = await payload.create({
    collection: 'products',
    data: {
      title: 'Vela de sete dias',
      slug: `vela-variacao-${s}`,
      gallery: [{ image: photo }],
      enableVariants: true,
      variantTypes: [cor!.id, tamanho!.id],
      priceInBRLEnabled: true,
      priceInBRL: 1290,
      _status: 'published',
      ...shippingData(),
    },
    context: { disableRevalidate: true },
  })
  // As opções gravadas fora da ordem dos tipos: o rótulo segue a ordem do produto.
  const variant = await payload.create({
    collection: 'variants',
    data: {
      product: product.id,
      options: [grande.id, branca.id],
      inventory: 5,
      priceInBRLEnabled: true,
      priceInBRL: 990,
      _status: 'published',
      ...shippingData(),
    },
    context: { disableRevalidate: true },
  })
  return { product, variant }
}

beforeAll(async () => {
  payload = await getPayload({ config })
  admin = await user('admin')
  customer = await user('customer')
  photo = await fakeMedia(payload)
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('nome da variação na compra (decisão 4)', () => {
  test('o rótulo segue a ordem dos tipos do produto: "Cor: Branca · Tamanho: Grande"', async () => {
    const { product, variant } = await variantProduct()
    const req = await createLocalReq({}, payload)
    expect(await variantLabelOf(req, product, variant)).toBe('Cor: Branca · Tamanho: Grande')
  })

  test('o valor da compra grava o nome da variação em cada item; produto sem variação, nenhum', async () => {
    const { product, variant } = await variantProduct()
    const plain = await payload.create({
      collection: 'products',
      data: {
        title: 'Guia de miçangas',
        slug: `guia-${stamp()}`,
        gallery: [{ image: photo }],
        priceInBRLEnabled: true,
        priceInBRL: 5000,
        inventory: 3,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
    const cart = await payload.create({
      collection: 'carts',
      data: {
        customer: customer.id,
        currency: 'BRL',
        items: [
          { product: product.id, variant: variant.id, quantity: 1 },
          { product: plain.id, quantity: 2 },
        ],
      },
    })
    const { items } = await cartCharge(await createLocalReq({}, payload), cart)
    expect(items.map((i) => ({ title: i.title, variantTitle: i.variantTitle }))).toEqual([
      { title: 'Vela de sete dias', variantTitle: 'Cor: Branca · Tamanho: Grande' },
      { title: 'Guia de miçangas', variantTitle: undefined },
    ])
  })

  // Decisão do dono (24/12/2026): sem uma das opções, a variação não é vendida pela metade.
  test('opção na lixeira: sem nome (quem cobra recusa); restaurada, o nome inteiro de novo', async () => {
    const { product, variant } = await variantProduct()
    const [, branca] = variant.options.map((o) => (typeof o === 'object' ? o.id : o))
    const trash = (deletedAt: string | null) =>
      payload.update({
        collection: 'variantOptions',
        id: branca!,
        data: { deletedAt },
        trash: true,
        context: { disableRevalidate: true },
      })
    const req = await createLocalReq({}, payload)
    await trash(new Date().toISOString())
    expect(await variantLabelOf(req, product, variant)).toBeNull()
    await trash(null)
    expect(await variantLabelOf(req, product, variant)).toBe('Cor: Branca · Tamanho: Grande')
  })

  test('o pedido guarda o nome da variação; renomear ou apagar a opção depois não muda o pedido', async () => {
    const { product, variant } = await variantProduct()
    const cart = await payload.create({
      collection: 'carts',
      data: {
        customer: customer.id,
        currency: 'BRL',
        items: [{ product: product.id, variant: variant.id, quantity: 1 }],
      },
    })
    const { items } = await cartCharge(await createLocalReq({}, payload), cart)
    // Como a liquidação copia o retrato da tentativa para o pedido (`approve` em settle.ts).
    const order = await payload.create({
      collection: 'orders',
      data: {
        customer: customer.id,
        amount: 990,
        currency: 'BRL',
        items: items.map((i) => ({
          product: i.product,
          variant: i.variant,
          quantity: i.quantity,
          title: i.title,
          variantTitle: i.variantTitle,
          unitPrice: i.unitCents,
        })),
      },
    })
    const [grande, branca] = variant.options.map((o) => (typeof o === 'object' ? o.id : o))
    await payload.update({
      collection: 'variantOptions',
      id: branca!,
      data: { label: 'Branca pérola' },
      context: { disableRevalidate: true },
    })
    await payload.delete({
      collection: 'variantOptions',
      id: grande!,
      context: { disableRevalidate: true },
    })
    const saved = await payload.findByID({ collection: 'orders', id: order.id, depth: 0 })
    expect(saved.items?.[0]?.variantTitle).toBe('Cor: Branca · Tamanho: Grande')
  })
})

describe('código do pedido (decisão 7)', () => {
  const newOrder = () =>
    payload.create({
      collection: 'orders',
      data: { customer: customer.id, amount: 100, currency: 'BRL' },
    })

  test('nasce com o pedido: curto, sem letras que confundem, não sequencial', async () => {
    const orders = await Promise.all(Array.from({ length: 20 }, newOrder))
    const codes = orders.map((o) => o.code)
    for (const code of codes) expect(code).toMatch(ORDER_CODE_PATTERN)
    expect(new Set(codes).size).toBe(codes.length)
    // Nada de I, L, O, 0 nem 1.
    for (const code of codes) expect(code).not.toMatch(/[ILO01]/)
  })

  test('a cliente dona lê o código; o admin não troca nem escolhe o código pela API', async () => {
    const order = await newOrder()
    const mine = await rest(`/orders/${order.id}?depth=0`, customer)
    expect(mine.status).toBe(200)
    expect(mine.json().code).toBe(order.code)

    const saved = await rest(`/orders/${order.id}?depth=0`, admin, {
      method: 'PATCH',
      body: JSON.stringify({ code: 'AAA-AAAA' }),
    })
    expect(saved.status).toBe(200)
    expect((await payload.findByID({ collection: 'orders', id: order.id })).code).toBe(order.code)

    const created = await rest('/orders?depth=0', admin, {
      method: 'POST',
      body: JSON.stringify({
        customer: customer.id,
        amount: 100,
        currency: 'BRL',
        code: 'AAA-AAAA',
      }),
    })
    expect(created.status).toBe(201)
    const doc = created.json().doc as Order
    expect(doc.code).toMatch(ORDER_CODE_PATTERN)
    expect(doc.code).not.toBe('AAA-AAAA')
  })

  test('o código é único no banco', async () => {
    const a = await newOrder()
    await expect(
      payload.db.updateOne({
        collection: 'orders',
        where: { id: { equals: (await newOrder()).id } },
        data: { code: a.code },
      }),
    ).rejects.toThrow()
  })
})
