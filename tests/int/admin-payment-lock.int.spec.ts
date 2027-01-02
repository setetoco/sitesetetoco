// @vitest-environment node
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'

import { CART_ITEMS_LOCKED } from '@/collections/Carts/lockCartEdits'
import { PAYMENT_ISSUES } from '@/lib/orderIssue'
import config from '@/payload.config'
import type { Cart, Order, Transaction, User } from '@/payload-types'

import { storedCheckoutData } from '../helpers/checkoutData'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'
import { sessionToken } from '../helpers/session'

/**
 * O que decide cobrança nunca é mudado à mão (D-0100): a tentativa de pagamento e o carrinho são só para
 * olhar no painel, e do pedido o dono muda só o andamento e o endereço de entrega. A trava é do servidor:
 * os testes falam com a API, que é a que o painel usa. A loja (Local API) e a cliente seguem.
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-de-teste-longa'
let productID: number
let admin: { user: User; token: string }
let customer: { user: User; token: string }

let seq = 0
async function account(roles: User['roles']) {
  const email = `trava-${Date.now()}-${++seq}@exemplo.com.br`
  const user = await payload.create({
    collection: 'users',
    data: { email, password: PASSWORD, roles },
  })
  const token = await sessionToken(payload, { email, password: PASSWORD })
  return { user, token: token }
}

async function rest(method: string, path: string, body?: unknown, token = admin.token) {
  const response = await handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `JWT ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  })
  const text = await response.text()
  return { status: response.status, body: (text ? JSON.parse(text) : {}) as Record<string, never> }
}

const items = () => [{ product: productID, quantity: 1 }]
const newCart = (owner: User) =>
  payload.create({
    collection: 'carts',
    data: { customer: owner.id, items: items(), currency: 'BRL' },
  })

let cart: Cart
let tx: Transaction
let order: Order

/** Os 3 registros como estão gravados, para provar que nada mudou. */
const stored = async () => {
  const [savedCart, savedTx, savedOrder] = await Promise.all([
    payload.findByID({ collection: 'carts', id: cart.id, depth: 0 }),
    payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 }),
    payload.findByID({ collection: 'orders', id: order.id, depth: 0 }),
  ])
  return { cart: savedCart, tx: savedTx, order: savedOrder }
}

beforeAll(async () => {
  payload = await getPayload({ config })
  productID = (
    await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image: await fakeMedia(payload) }],
        title: 'Vela da trava',
        slug: `vela-trava-${Date.now()}`,
        _status: 'published',
        ...shippingData(),
        inventory: 50,
        priceInBRLEnabled: true,
        priceInBRL: 5000,
      },
    })
  ).id
  admin = await account(['admin'])
  customer = await account(['customer'])
})

beforeEach(async () => {
  cart = await newCart(customer.user)
  tx = await payload.create({
    collection: 'transactions',
    data: {
      customer: customer.user.id,
      cart: cart.id,
      amount: 5000,
      currency: 'BRL',
      paymentMethod: 'mercadopago',
      status: 'failed',
      mercadopago: { reference: crypto.randomUUID(), paymentMethodId: 'pix' },
    },
  })
  order = await payload.create({
    collection: 'orders',
    data: {
      customer: customer.user.id,
      amount: 5000,
      currency: 'BRL',
      status: 'processing',
      transactions: [tx.id],
      items: [{ product: productID, quantity: 1, title: 'Vela', unitPrice: 5000 }],
      ...storedCheckoutData(),
    },
  })
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('a tentativa de pagamento é só para olhar', () => {
  test('o admin não a cria, não a muda e não a apaga; segue lendo', async () => {
    const before = (await stored()).tx
    const created = await rest('POST', 'transactions', {
      customer: customer.user.id,
      amount: 5000,
      currency: 'BRL',
      paymentMethod: 'mercadopago',
      status: 'succeeded',
    })
    expect(created.status).toBe(403)
    const change = { status: 'succeeded', order: order.id }
    expect((await rest('PATCH', `transactions/${tx.id}`, change)).status).toBe(403)
    expect((await rest('PATCH', `transactions?where[id][equals]=${tx.id}`, change)).status).toBe(
      403,
    )
    expect((await rest('DELETE', `transactions/${tx.id}`)).status).toBe(403)
    expect((await rest('DELETE', `transactions?where[id][equals]=${tx.id}`)).status).toBe(403)
    expect((await stored()).tx).toEqual(before)
    expect((await rest('GET', `transactions/${tx.id}?depth=0`)).status).toBe(200)
  })
})

describe('o carrinho da cliente é só para olhar', () => {
  test('o admin não o muda e não o apaga, nem pelas rotas de item; segue lendo', async () => {
    const open = await newCart(customer.user)
    const before = await payload.findByID({ collection: 'carts', id: open.id, depth: 0 })
    const line = before.items![0]!.id
    for (const change of [
      { purchasedAt: new Date().toISOString() },
      { customer: admin.user.id },
      { subtotal: 1 },
    ]) {
      expect((await rest('PATCH', `carts/${open.id}`, change)).status).toBe(403)
    }
    expect((await rest('DELETE', `carts/${open.id}`)).status).toBe(403)
    for (const [route, body] of [
      ['add-item', { item: { product: productID }, quantity: 1 }],
      ['update-item', { itemID: line, quantity: 5 }],
      ['remove-item', { itemID: line }],
      ['clear', {}],
    ] as const) {
      const res = await rest('POST', `carts/${open.id}/${route}`, body)
      expect(res.status, route).toBeGreaterThanOrEqual(400)
      expect(res.status, route).toBeLessThan(500)
    }
    expect(await payload.findByID({ collection: 'carts', id: open.id, depth: 0 })).toEqual(before)
    expect((await rest('GET', `carts/${open.id}?depth=0`)).status).toBe(200)
  })

  // As rotas de item já o recusam antes (`canEditCart`): esta é a regra da coleção, sozinha.
  test('nem com a marca das rotas de item o admin muda o carrinho de outra pessoa', async () => {
    const open = await newCart(customer.user)
    await expect(
      payload.update({
        collection: 'carts',
        id: open.id,
        data: { items: [] },
        overrideAccess: false,
        user: admin.user,
        context: { [CART_ITEMS_LOCKED]: true },
      }),
    ).rejects.toMatchObject({ status: 403 })
  })

  test('o admin não cria um carrinho em nome de uma cliente', async () => {
    const res = await rest('POST', 'carts', {
      customer: customer.user.id,
      items: items(),
      currency: 'BRL',
    })
    expect(res.status).toBe(403)
  })

  test('nem no próprio carrinho o admin grava a data da compra', async () => {
    const created = await rest('POST', 'carts', {
      customer: admin.user.id,
      items: items(),
      currency: 'BRL',
      purchasedAt: new Date().toISOString(),
    })
    expect(created.status).toBe(201)
    const own = (created.body.doc as Cart).id
    expect((await rest('PATCH', `carts/${own}`, { subtotal: 1 })).status).toBe(403)
    const saved = await payload.findByID({ collection: 'carts', id: own, depth: 0 })
    expect(saved.purchasedAt ?? null).toBeNull()
  })

  test('a conta de admin segue comprando na loja: cria o carrinho dela e mexe nos itens', async () => {
    const created = await rest('POST', 'carts', {
      customer: admin.user.id,
      items: [],
      currency: 'BRL',
    })
    const own = (created.body.doc as Cart).id
    const added = await rest('POST', `carts/${own}/add-item`, {
      item: { product: productID },
      quantity: 2,
    })
    expect(added.status).toBe(200)
    const saved = await payload.findByID({ collection: 'carts', id: own, depth: 0 })
    expect(saved.items).toMatchObject([{ product: productID, quantity: 2 }])
  })

  test('o carrinho de convidado do admin: só com o segredo dele', async () => {
    const created = await rest('POST', 'carts', { items: [], currency: 'BRL' })
    expect(created.status).toBe(201)
    const own = (created.body.doc as Cart).id
    const { secret } = (await payload.db.findOne<Cart>({
      collection: 'carts',
      where: { id: { equals: own } },
    }))!
    const add = (sent: string) =>
      rest('POST', `carts/${own}/add-item`, {
        item: { product: productID },
        quantity: 1,
        secret: sent,
      })
    expect((await add('outro')).status).toBe(403)
    expect((await add(secret!)).status).toBe(200)
  })

  test('a cliente segue mexendo no carrinho dela', async () => {
    const created = await rest(
      'POST',
      'carts',
      { customer: customer.user.id, items: items(), currency: 'BRL' },
      customer.token,
    )
    expect(created.status).toBe(201)
    const own = (created.body.doc as Cart).id
    const added = await rest(
      'POST',
      `carts/${own}/add-item`,
      { item: { product: productID }, quantity: 1 },
      customer.token,
    )
    expect(added.status).toBe(200)
    expect((await rest('DELETE', `carts/${own}`, undefined, customer.token)).status).toBe(200)
  })
})

describe('do pedido, o dono muda só o andamento e o endereço de entrega', () => {
  test('o admin não cria nem apaga um pedido', async () => {
    const created = await rest('POST', 'orders', {
      customer: customer.user.id,
      amount: 100,
      currency: 'BRL',
    })
    expect(created.status).toBe(403)
    expect((await rest('DELETE', `orders/${order.id}`)).status).toBe(403)
    expect((await rest('DELETE', `orders?where[id][equals]=${order.id}`)).status).toBe(403)
    expect((await stored()).order.id).toBe(order.id)
  })

  test('o andamento e o endereço mudam; o resto do que ele mandar fica como estava', async () => {
    const before = (await stored()).order
    const delivery = { ...before.delivery, street: 'Rua Nova', number: '20', complement: null }
    const res = await rest('PATCH', `orders/${order.id}`, {
      status: 'completed',
      delivery,
      // Nada daqui para baixo é dele.
      amount: 1,
      currency: 'BRL',
      items: [],
      customer: admin.user.id,
      customerEmail: 'outra@exemplo.com.br',
      transactions: [],
      shipping: { ...before.shipping, cents: 1 },
      contact: { name: 'Outra', phone: '0', cpf: '0' },
      code: 'OUTRO-000',
      stockIssue: 'sem estoque — reembolsar',
      paymentIssue: PAYMENT_ISSUES.refunded,
      withdrawalRequestedAt: new Date().toISOString(),
      withdrawalReason: 'comprei-errado',
      shippingAddress: { city: 'Outra' },
      createdAt: '2020-01-01T00:00:00.000Z',
    })
    expect(res.status).toBe(200)
    const after = (await stored()).order
    expect(after).toEqual({ ...before, status: 'completed', delivery, updatedAt: after.updatedAt })
  })

  // Sem rua, cidade ou estado, a cliente deixaria de ver a entrega do pedido.
  test.each([
    ['sem rua', { street: '' }, 'delivery.street'],
    ['sem número', { number: null }, 'delivery.number'],
    ['sem bairro', { district: '  ' }, 'delivery.district'],
    ['sem cidade', { city: null }, 'delivery.city'],
    ['sem estado', { state: null }, 'delivery.state'],
    ['com o CEP errado', { postalCode: '123' }, 'delivery.postalCode'],
    ['com o CEP que nem é texto', { postalCode: 1310 }, 'delivery.postalCode'],
    // a máscara sai; a letra fica e reprova, em vez de sumir calada
    ['com letra no CEP', { postalCode: '01310-100a' }, 'delivery.postalCode'],
  ])('o endereço %s é recusado, com o campo apontado', async (_name, change, path) => {
    const before = (await stored()).order
    const res = await rest('PATCH', `orders/${order.id}`, {
      delivery: { ...before.delivery, ...change },
    })
    expect(res.status).toBe(400)
    expect(JSON.stringify(res.body)).toContain(`"path":"${path}"`)
    expect((await stored()).order.delivery).toEqual(before.delivery)
  })

  test('a recusa diz ao dono o nome dos campos, um de cada, sem nome técnico', async () => {
    const { delivery } = (await stored()).order
    const res = await rest('PATCH', `orders/${order.id}`, {
      delivery: { ...delivery, postalCode: '', city: '' },
    })
    const [error] = res.body.errors as { message: string }[]
    expect(error!.message).toBe('Os campos a seguir estão inválidos: CEP, Cidade')
  })

  test('o endereço é guardado como o checkout guarda: o CEP só com números, sem espaços sobrando', async () => {
    const { delivery } = (await stored()).order
    const res = await rest('PATCH', `orders/${order.id}`, {
      delivery: { ...delivery, postalCode: '01310-100', city: ' Campinas ', complement: '' },
    })
    expect(res.status).toBe(200)
    expect((await stored()).order.delivery).toMatchObject({
      postalCode: '01310100',
      city: 'Campinas',
      complement: null,
    })
  })

  test('pedido sem endereço gravado (antigo): o andamento ainda muda', async () => {
    const bare = await payload.create({
      collection: 'orders',
      data: { customer: customer.user.id, amount: 5000, currency: 'BRL' },
    })
    expect((await rest('PATCH', `orders/${bare.id}`, { status: 'completed' })).status).toBe(200)
  })

  test('"devolvido" não é um andamento que ele escolhe: só o Mercado Pago diz isso', async () => {
    const res = await rest('PATCH', `orders/${order.id}`, { status: 'refunded' })
    expect(res.status).toBe(400)
    expect((await stored()).order.status).toBe('processing')
    for (const status of ['completed', 'cancelled', 'processing']) {
      expect((await rest('PATCH', `orders/${order.id}`, { status })).status, status).toBe(200)
      expect((await stored()).order.status).toBe(status)
    }
  })
})

describe('o andamento nunca fica vazio', () => {
  // Vazio, o pedido cancelado voltaria a dizer "Pagamento aprovado" à cliente.
  test.each([
    ['null', null],
    ['texto vazio', ''],
  ])(
    'o dono limpa o campo (%s) → recusado, com o motivo, e o pedido segue cancelado',
    async (_n, status) => {
      expect((await rest('PATCH', `orders/${order.id}`, { status: 'cancelled' })).status).toBe(200)
      const res = await rest('PATCH', `orders/${order.id}`, { status })
      expect(res.status).toBe(400)
      expect(JSON.stringify(res.body)).toContain('Escolha o andamento do pedido.')
      expect((await stored()).order.status).toBe('cancelled')
    },
  )

  test('nem pelo servidor', async () => {
    await expect(
      payload.update({ collection: 'orders', id: order.id, data: { status: null } }),
    ).rejects.toMatchObject({ status: 400 })
    expect((await stored()).order.status).toBe('processing')
  })

  test('salvar só o endereço não mexe no andamento; o pedido novo nasce "processando"', async () => {
    const { delivery } = (await stored()).order
    const res = await rest('PATCH', `orders/${order.id}`, {
      delivery: { ...delivery, street: 'Rua Nova' },
    })
    expect(res.status).toBe(200)
    expect((await stored()).order.status).toBe('processing')
    const born = await payload.create({
      collection: 'orders',
      data: { customer: customer.user.id, amount: 5000, currency: 'BRL' },
    })
    expect(born.status).toBe('processing')
  })
})

describe('o painel mostra a mesma trava', () => {
  type Permissions = {
    create?: boolean
    update?: boolean
    delete?: boolean
    fields: true | Record<string, true | { update?: boolean }>
  }
  /** As permissões que o painel lê para desenhar a tela do registro e os botões. */
  const collections = async () =>
    (await rest('GET', 'access')).body.collections as Record<string, Permissions>
  const doc = async (slug: string, id: number) =>
    (await rest('POST', `${slug}/access/${id}`, {})).body as unknown as Permissions

  test('sem os botões de criar e de apagar nas 3 telas', async () => {
    const all = await collections()
    for (const slug of ['transactions', 'carts', 'orders']) {
      expect(all[slug], slug).toBeDefined()
      expect(all[slug]!.create, `${slug}: criar`).toBeFalsy()
      expect(all[slug]!.delete, `${slug}: apagar`).toBeFalsy()
    }
  })

  // A tela do registro pergunta com os dados dele e um `_status` (`getDocumentPermissions` do Payload).
  test('nem pelo endereço da tela de criar carrinho', async () => {
    for (const data of [
      { _status: 'draft' },
      { ...(await stored()).cart, customer: null, _status: 'draft' },
    ]) {
      const { body } = await rest('POST', `carts/access/${cart.id}`, data)
      expect((body as unknown as Permissions).create).toBeFalsy()
    }
  })

  test('a tentativa e o carrinho abrem sem nada para salvar', async () => {
    expect((await doc('transactions', tx.id)).update).toBeFalsy()
    expect((await doc('carts', cart.id)).update).toBeFalsy()
  })

  test('no pedido, só o andamento, o endereço e a liberação do alerta de fraude abrem para mudar', async () => {
    const { update, fields } = await doc('orders', order.id)
    expect(update).toBe(true)
    // As 2 datas o Payload não mostra para editar, e o servidor não aceita as que vierem.
    const open = Object.entries(fields)
      .filter(([name]) => name !== 'createdAt' && name !== 'updatedAt')
      .filter(([, permission]) => permission === true || permission.update)
      .map(([name]) => name)
    // Liberar o alerta de fraude não muda cobrança, tentativa nem estoque (D-0100, D-0115).
    expect(open.sort()).toEqual(['delivery', 'fraudRelease', 'status'])
    const collection = (await config).collections.find(({ slug }) => slug === 'orders')!
    const find = (name: string) =>
      collection.flattenedFields.find((field) => field.name === name) as {
        admin?: { readOnly?: boolean }
        filterOptions?: (args: { options: { value: string }[] }) => unknown[]
        options?: { value: string }[]
      }
    expect(find('delivery').admin?.readOnly ?? false).toBe(false)
    const status = find('status')
    expect(status.admin).toMatchObject({
      isClearable: false,
      description: 'Cancelar não devolve o dinheiro. Reembolse no Mercado Pago.',
    })
    // Só os valores: o rótulo do plugin é função, e a tela do pedido quebraria ao recebê-lo.
    expect(status.filterOptions!({ options: status.options! })).toEqual([
      'processing',
      'completed',
      'cancelled',
    ])
  })
})

describe('a trava não barra a loja', () => {
  test('o admin apaga a conta da cliente: o carrinho aberto sai, o pedido e a tentativa ficam', async () => {
    const other = await account(['customer'])
    const open = await newCart(other.user)
    const bought = await payload.create({
      collection: 'orders',
      data: { customer: other.user.id, amount: 5000, currency: 'BRL', transactions: [tx.id] },
    })
    expect((await rest('DELETE', `users/${other.user.id}`)).status).toBe(200)
    expect(
      await payload.db.findOne({ collection: 'carts', where: { id: { equals: open.id } } }),
    ).toBeNull()
    expect(
      (await payload.findByID({ collection: 'orders', id: bought.id, depth: 0 })).transactions,
    ).toEqual([tx.id])
  })
})
