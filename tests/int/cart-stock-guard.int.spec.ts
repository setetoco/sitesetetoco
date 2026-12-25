import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { CART_ITEMS_LOCKED } from '@/collections/Carts/lockCartEdits'
import config from '@/payload.config'
import type { Cart, User } from '@/payload-types'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * O servidor confere o estoque quando o cliente mexe no carrinho pela API
 * (`guardCartStock`): por item de estoque (variação, senão produto), somando as
 * linhas iguais, só o que subiu, e o item que sobe precisa estar à venda. Local API
 * (seed, scripts), admin e a junção do login pulam; o pagamento confere de novo.
 * Pelas mesmas portas, toda linha gravada precisa de quantidade inteira, de 1
 * para cima (o campo do plugin só tem `min: 1`: 1,5 passaria).
 */
let payload: Payload
const startedAt = new Date()
const OVER_STOCK = 'Quantidade acima do estoque disponível.'
const UNAVAILABLE = 'Este produto não está disponível.'
const BAD_QUANTITY = 'Quantidade inválida.'
const ids = {} as {
  simple: number
  draft: number
  trashed: number
  withVariants: number
  variant: number
  variantOut: number
  variantDraft: number
}
let customer: User
let admin: User

beforeAll(async () => {
  payload = await getPayload({ config })
  const base = { gallery: [{ image: await fakeMedia(payload) }], priceInBRLEnabled: true }
  const product = async (title: string, data: Record<string, unknown>) =>
    (
      await payload.create({
        collection: 'products',
        data: {
          ...base,
          ...shippingData(),
          title,
          slug: `${title}-${startedAt.getTime()}`,
          ...data,
        },
      })
    ).id
  ids.simple = await product('vela', { _status: 'published', inventory: 3, priceInBRL: 1290 })
  ids.draft = await product('rascunho', { _status: 'draft', inventory: 5, priceInBRL: 990 })
  ids.trashed = await product('lixeira', { _status: 'published', inventory: 5, priceInBRL: 990 })
  await payload.update({
    collection: 'products',
    id: ids.trashed,
    data: { deletedAt: new Date().toISOString() },
    context: { disableRevalidate: true },
  })
  const type = await payload.create({
    collection: 'variantTypes',
    data: { name: `cor-${startedAt.getTime()}`, label: 'Cor' },
  })
  const option = (label: string) =>
    payload.create({
      collection: 'variantOptions',
      data: { variantType: type.id, label, value: label.toLowerCase() },
    })
  ids.withVariants = await product('guia', {
    _status: 'published',
    enableVariants: true,
    variantTypes: [type.id],
    priceInBRL: 5000,
  })
  const variant = async (label: string, inventory: number, extra: Record<string, unknown> = {}) =>
    (
      await payload.create({
        collection: 'variants',
        data: {
          product: ids.withVariants,
          options: [(await option(label)).id],
          inventory,
          priceInBRLEnabled: true,
          priceInBRL: 4500,
          _status: 'published',
          ...shippingData(),
          ...extra,
        },
      })
    ).id
  ids.variant = await variant('Azul', 3)
  ids.variantOut = await variant('Verde', 0)
  // Rascunho com preço que nunca foi público.
  ids.variantDraft = await variant('Roxo', 5, { _status: 'draft', priceInBRL: 7777 })
  const user = (roles: User['roles']) =>
    payload.create({
      collection: 'users',
      data: {
        email: `estoque-${Date.now()}-${Math.random()}@exemplo.com.br`,
        password: 'senha-de-teste',
        roles,
      },
    })
  // O admin nasce antes da cliente: ele pula a conferência, ela não.
  admin = await user(['admin'])
  customer = await user(['customer'])
  expect(customer.roles).toEqual(['customer'])
})
afterAll(async () => {
  // A limpeza não vê a lixeira: o produto apagado sai aqui.
  await payload.delete({ collection: 'products', id: ids.trashed, trash: true })
  await deleteDocsCreatedSince(startedAt)
})

type Item = { product: number; variant?: number; quantity: number }

/** `req` de um pedido HTTP do cliente: os endpoints do plugin repassam o dele, `REST`. */
async function restReq(user: User | null = customer, context = {}): Promise<PayloadRequest> {
  const req = await createLocalReq({ user: user ?? undefined, context }, payload)
  req.payloadAPI = 'REST'
  return req
}

/** Carrinho do cliente gravado pela Local API (sem conferência), como o seed grava. */
const storedCart = (items: Item[]) =>
  payload.create({
    collection: 'carts',
    data: { customer: customer.id, currency: 'BRL', items },
  })

const quantities = async (cart: Cart) =>
  (await payload.findByID({ collection: 'carts', id: cart.id, depth: 0 })).items?.map(
    (i) => i.quantity,
  )

const addItemEndpoint = () =>
  (payload.collections.carts.config.endpoints || []).find(
    (e) => e.path === '/:id/add-item' && e.method === 'post',
  )!

/** POST /api/carts/:id/add-item como o provider do navegador faz (dados já lidos). */
async function addItem(cart: Cart, item: Omit<Item, 'quantity'>, quantity: number) {
  const req = Object.assign(await restReq(), {
    routeParams: { id: String(cart.id) },
    data: { item, quantity },
  })
  return addItemEndpoint().handler(req)
}

/**
 * A regravação da lista de itens que uma das 4 rotas de item faz, com a linha travada e a marca
 * no contexto (`lockCartEdits`): fora delas, a API não muda `items` (`guardCartUpdate.ts`).
 */
const itemsRoute = { [CART_ITEMS_LOCKED]: true }

const updateItems = async (cart: Cart, items: Item[], req?: PayloadRequest) =>
  payload.update({
    collection: 'carts',
    id: cart.id,
    data: { items },
    req: req ?? (await restReq(customer, itemsRoute)),
  })

const refusedWith = (message: string) => ({ status: 400, message })

describe('estoque do carrinho conferido no servidor', () => {
  test('add-item dentro do estoque → passa', async () => {
    const cart = await storedCart([{ product: ids.simple, quantity: 1 }])
    const res = await addItem(cart, { product: ids.simple }, 2)
    expect(res.status).toBe(200)
    expect(await quantities(cart)).toEqual([3])
  })

  test('add-item acima do estoque → 400 com a mensagem, carrinho como estava', async () => {
    const cart = await storedCart([{ product: ids.simple, quantity: 2 }])
    await expect(addItem(cart, { product: ids.simple }, 2)).rejects.toMatchObject(
      refusedWith(OVER_STOCK),
    )
    expect(await quantities(cart)).toEqual([2])
  })

  test('diminuir quando já está acima do estoque → passa (o cliente nunca fica preso)', async () => {
    const cart = await storedCart([{ product: ids.simple, quantity: 5 }])
    await updateItems(cart, [{ product: ids.simple, quantity: 4 }])
    expect(await quantities(cart)).toEqual([4])
  })

  test('duas linhas da mesma variação somam no estoque', async () => {
    const cart = await storedCart([
      { product: ids.withVariants, variant: ids.variant, quantity: 2 },
    ])
    await expect(
      updateItems(cart, [
        { product: ids.withVariants, variant: ids.variant, quantity: 2 },
        { product: ids.withVariants, variant: ids.variant, quantity: 2 },
      ]),
    ).rejects.toMatchObject(refusedWith(OVER_STOCK))
    expect(await quantities(cart)).toEqual([2])
  })

  test('create com o 1º item acima do estoque → 400', async () => {
    await expect(
      payload.create({
        collection: 'carts',
        data: { currency: 'BRL', items: [{ product: ids.simple, quantity: 4 }] },
        req: await restReq(null),
      }),
    ).rejects.toMatchObject(refusedWith(OVER_STOCK))
  })

  test.each([
    ['rascunho', () => ids.draft],
    ['na lixeira', () => ids.trashed],
  ])('item %s → 400 "Este produto não está disponível."', async (_, id) => {
    const cart = await storedCart([{ product: ids.simple, quantity: 1 }])
    await expect(addItem(cart, { product: id() }, 1)).rejects.toMatchObject(
      refusedWith(UNAVAILABLE),
    )
  })

  test('produto com variações sem a variação → 400 "Este produto não está disponível."', async () => {
    const cart = await storedCart([{ product: ids.simple, quantity: 1 }])
    await expect(addItem(cart, { product: ids.withVariants }, 1)).rejects.toMatchObject(
      refusedWith(UNAVAILABLE),
    )
  })

  test('variação que não existe → 400 "Este produto não está disponível." (não vale o produto)', async () => {
    const cart = await storedCart([{ product: ids.simple, quantity: 1 }])
    await expect(
      addItem(cart, { product: ids.simple, variant: 2_000_000_000 }, 1),
    ).rejects.toMatchObject(refusedWith(UNAVAILABLE))
  })

  describe('variação de outro produto: a venda se confere por produto + variação', () => {
    const right = () => ({ product: ids.withVariants, variant: ids.variant })
    const wrong = () => ({ product: ids.simple, variant: ids.variant })
    const lines = async (cart: Cart) =>
      (await payload.findByID({ collection: 'carts', id: cart.id, depth: 0 })).items?.map(
        ({ product, variant, quantity }) => ({ product, variant, quantity }),
      )

    test('com a variação certa já no carrinho → 400, carrinho como estava', async () => {
      const cart = await storedCart([{ ...right(), quantity: 1 }])
      await expect(addItem(cart, wrong(), 1)).rejects.toMatchObject(refusedWith(UNAVAILABLE))
      expect(await lines(cart)).toEqual([{ ...right(), quantity: 1 }])
    })

    test('no lugar da certa, sem aumentar o total da variação → 400, carrinho como estava', async () => {
      const cart = await storedCart([{ ...right(), quantity: 2 }])
      await expect(updateItems(cart, [{ ...wrong(), quantity: 1 }])).rejects.toMatchObject(
        refusedWith(UNAVAILABLE),
      )
      expect(await lines(cart)).toEqual([{ ...right(), quantity: 2 }])
    })

    test('já gravada: soma no estoque da variação', async () => {
      const cart = await storedCart([{ ...wrong(), quantity: 2 }])
      await expect(addItem(cart, right(), 2)).rejects.toMatchObject(refusedWith(OVER_STOCK))
      expect(await lines(cart)).toEqual([{ ...wrong(), quantity: 2 }])
    })

    test('já gravada: não prende a certa, e diminuir passa', async () => {
      const cart = await storedCart([{ ...wrong(), quantity: 2 }])
      await addItem(cart, right(), 1)
      await updateItems(cart, [
        { ...wrong(), quantity: 1 },
        { ...right(), quantity: 1 },
      ])
      expect(await lines(cart)).toEqual([
        { ...wrong(), quantity: 1 },
        { ...right(), quantity: 1 },
      ])
    })
  })

  test('Local API (payloadAPI "local") pula a conferência', async () => {
    const cart = await storedCart([{ product: ids.simple, quantity: 1 }])
    await updateItems(
      cart,
      [{ product: ids.simple, quantity: 10 }],
      await createLocalReq({ user: customer }, payload),
    )
    expect(await quantities(cart)).toEqual([10])
  })

  test('admin pula a conferência', async () => {
    const cart = await storedCart([{ product: ids.simple, quantity: 1 }])
    await updateItems(
      cart,
      [{ product: ids.simple, quantity: 10 }],
      await restReq(admin, itemsRoute),
    )
    expect(await quantities(cart)).toEqual([10])
  })

  test('carrinho com variação de estoque 0 gravado pela Local API (como o seed) → passa', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: {
        currency: 'BRL',
        items: [{ product: ids.withVariants, variant: ids.variantOut, quantity: 1 }],
      },
      req: await createLocalReq({}, payload),
    })
    expect(await quantities(cart)).toEqual([1])
  })
})

describe('linha sem produto e preço que não está à venda (P-1730)', () => {
  test('convidado criando carrinho com linha só de variação → 400, nada gravado', async () => {
    const before = await payload.count({ collection: 'carts' })
    await expect(
      payload.create({
        collection: 'carts',
        data: { currency: 'BRL', items: [{ variant: ids.variantDraft, quantity: 1 }] as never },
        req: await restReq(null),
      }),
    ).rejects.toMatchObject(refusedWith(UNAVAILABLE))
    expect((await payload.count({ collection: 'carts' })).totalDocs).toBe(before.totalDocs)
  })

  test('linha sem produto que já estava gravada (produto apagado de vez) não prende o carrinho: mexer nas outras passa', async () => {
    const cart = await storedCart([{ product: ids.simple, quantity: 1 }])
    // Como fica quando o produto é apagado de vez: o banco põe `null` na linha.
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: cart.id } },
      data: {
        items: [
          { id: `linha-${Date.now()}-a`, product: ids.simple, quantity: 1 },
          { id: `linha-${Date.now()}-b`, product: null, quantity: 1 },
        ],
      },
    })
    await updateItems(cart, [
      { product: ids.simple, quantity: 2 },
      { product: null, quantity: 1 } as never,
    ])
    expect(await quantities(cart)).toEqual([2, 1])
  })

  test.each([
    ['produto em rascunho', () => [{ product: ids.draft, quantity: 1 }]],
    [
      'variação em rascunho',
      () => [{ product: ids.withVariants, variant: ids.variantDraft, quantity: 1 }],
    ],
  ])('subtotal não conta o preço de %s', async (_, items) => {
    const cart = await storedCart(items())
    expect((await payload.findByID({ collection: 'carts', id: cart.id, depth: 0 })).subtotal).toBe(
      0,
    )
  })

  test('subtotal conta o preço publicado', async () => {
    const cart = await storedCart([
      { product: ids.simple, quantity: 2 },
      { product: ids.withVariants, variant: ids.variant, quantity: 1 },
    ])
    expect((await payload.findByID({ collection: 'carts', id: cart.id, depth: 0 })).subtotal).toBe(
      2 * 1290 + 4500,
    )
  })
})

describe('quantidade da linha conferida no servidor', () => {
  test.each([1.5, 0, -1])(
    'create com quantidade %s → 400 "Quantidade inválida."',
    async (quantity) => {
      await expect(
        payload.create({
          collection: 'carts',
          data: { currency: 'BRL', items: [{ product: ids.simple, quantity }] },
          req: await restReq(null),
        }),
      ).rejects.toMatchObject(refusedWith(BAD_QUANTITY))
    },
  )

  test('add-item que deixa a linha com quantidade quebrada → 400, carrinho como estava', async () => {
    const cart = await storedCart([{ product: ids.simple, quantity: 1 }])
    await expect(addItem(cart, { product: ids.simple }, 0.5)).rejects.toMatchObject(
      refusedWith(BAD_QUANTITY),
    )
    expect(await quantities(cart)).toEqual([1])
  })

  test('diminuir para uma quantidade quebrada → 400 (não é só o que sobe)', async () => {
    const cart = await storedCart([{ product: ids.simple, quantity: 2 }])
    await expect(updateItems(cart, [{ product: ids.simple, quantity: 1.5 }])).rejects.toMatchObject(
      refusedWith(BAD_QUANTITY),
    )
    expect(await quantities(cart)).toEqual([2])
  })

  test('vem antes do estoque: quebrada e acima do estoque → "Quantidade inválida."', async () => {
    const cart = await storedCart([{ product: ids.simple, quantity: 1 }])
    await expect(updateItems(cart, [{ product: ids.simple, quantity: 9.5 }])).rejects.toMatchObject(
      refusedWith(BAD_QUANTITY),
    )
  })

  test.each([
    ['Local API', async () => createLocalReq({ user: customer }, payload)],
    ['admin', async () => restReq(admin, itemsRoute)],
  ])('%s pula a conferência da quantidade', async (_, req) => {
    const cart = await storedCart([{ product: ids.simple, quantity: 1 }])
    await updateItems(cart, [{ product: ids.simple, quantity: 1.5 }], await req())
    expect(await quantities(cart)).toEqual([1.5])
  })
})

describe('limite de produtos diferentes no carrinho', () => {
  const CART_FULL = 'Seu carrinho já tem 50 produtos diferentes, o máximo permitido.'
  /** 51 produtos publicados, à venda: 50 enchem o carrinho, o 51º passa do limite. */
  const many: number[] = []

  beforeAll(async () => {
    const image = await fakeMedia(payload)
    for (let i = 0; i < 51; i++) {
      const doc = await payload.create({
        collection: 'products',
        data: {
          gallery: [{ image }],
          ...shippingData(),
          title: `limite-${i}`,
          slug: `limite-${i}-${startedAt.getTime()}`,
          _status: 'published',
          priceInBRLEnabled: true,
          priceInBRL: 100,
          inventory: 5,
        },
        context: { disableRevalidate: true },
      })
      many.push(doc.id)
    }
  })

  const full = () => storedCart(many.slice(0, 50).map((product) => ({ product, quantity: 1 })))

  test('o 51º produto diferente → 400 com a mensagem, carrinho como estava', async () => {
    const cart = await full()
    await expect(addItem(cart, { product: many[50]! }, 1)).rejects.toMatchObject(
      refusedWith(CART_FULL),
    )
    expect(await quantities(cart)).toHaveLength(50)
  })

  test('com 50, mais unidades de um produto que já está no carrinho → passa', async () => {
    const cart = await full()
    const res = await addItem(cart, { product: many[0]! }, 1)
    expect(res.status).toBe(200)
  })

  test('carrinho já acima do limite (junção do login): tirar ou mexer na quantidade passa', async () => {
    const cart = await storedCart(many.map((product) => ({ product, quantity: 1 })))
    const res = await addItem(cart, { product: many[0]! }, 1)
    expect(res.status).toBe(200)
    await updateItems(
      cart,
      many.slice(1).map((product) => ({ product, quantity: 1 })),
    )
    expect(await quantities(cart)).toHaveLength(50)
  })
})
