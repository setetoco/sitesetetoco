// @vitest-environment node
import { revalidatePath, revalidateTag } from 'next/cache'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { CART_ITEMS_LOCKED } from '@/collections/Carts/lockCartEdits'
import { cartFetchQuery, toCartLines } from '@/lib/cart/lines'
import { mergeGuestCart } from '@/lib/cart/mergeGuestCart'
import { loadCatalog } from '@/lib/catalog/load'
import { loadProductPage } from '@/lib/product/load'
import { defaultVariant, isAvailable, selectableChoices } from '@/lib/product/selection'
import { productJsonLd } from '@/lib/product/seo'
import { loadShowcase } from '@/lib/showcase'
import config from '@/payload.config'
import { cartCharge } from '@/payments/mercadopago/amount'
import type { PaymentResponse } from '@/payments/mercadopago/client'
import { settlePayment } from '@/payments/mercadopago/settle'
import type { Cart, User } from '@/payload-types'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { clearPaymentJobs } from '../helpers/paymentQueue'
import { shippingData } from '../helpers/shippingData'

vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: vi.fn() }))

/**
 * Só vende a variação com uma opção para cada tipo do produto (`hasEveryOption`; decisão do dono,
 * 24/12/2026): a página, o carrinho da cliente e o pagamento respondem igual, com o banco de verdade.
 */
let payload: Payload
let customer: User
let photo: number
const startedAt = new Date()
const context = { disableRevalidate: true }
const GONE =
  'A opção escolhida de "Guia de Ogum" não está mais disponível. Volte ao carrinho e remova o item para continuar.'
let seq = 0
const stamp = () => `${startedAt.getTime()}-${++seq}`

beforeAll(async () => {
  payload = await getPayload({ config })
  photo = await fakeMedia(payload)
  // O admin nasce antes da cliente: ele pula a conferência do carrinho, ela não.
  await payload.create({
    collection: 'users',
    data: {
      email: `opcao-admin-${stamp()}@exemplo.com.br`,
      password: 'senha-de-teste',
      roles: ['admin'],
    },
  })
  customer = await payload.create({
    collection: 'users',
    data: {
      email: `opcao-${stamp()}@exemplo.com.br`,
      password: 'senha-de-teste',
      roles: ['customer'],
    },
  })
  expect(customer.roles).toEqual(['customer'])
})
beforeEach(() => clearPaymentJobs(payload))
afterAll(() => deleteDocsCreatedSince(startedAt))

const product = async (data: object) =>
  payload.create({
    collection: 'products',
    data: {
      title: 'Guia de Ogum',
      slug: `guia-opcao-${stamp()}`,
      gallery: [{ image: photo }],
      priceInBRLEnabled: true,
      priceInBRL: 5000,
      inventory: 3,
      _status: 'published',
      ...shippingData(),
      ...data,
    },
    context,
  })
const cartOf = (item: { product: number; variant?: number }) =>
  payload.create({
    collection: 'carts',
    data: { customer: customer.id, currency: 'BRL', items: [{ ...item, quantity: 1 }] },
  })

/** Um produto com Cor e Tamanho, uma variação de cada cor, e o carrinho da cliente com a 1ª. */
async function guide(colors: string[]) {
  const s = stamp()
  const type = async (label: string) =>
    (
      await payload.create({
        collection: 'variantTypes',
        data: { name: `${label}-${s}`, label },
        context,
      })
    ).id
  const [color, size] = [await type('Cor'), await type('Tamanho')]
  const option = async (variantType: number, label: string) =>
    (
      await payload.create({
        collection: 'variantOptions',
        data: { variantType, label, value: label.toLowerCase() },
        context,
      })
    ).id
  const big = await option(size, 'Grande')
  const { id, slug } = await product({
    enableVariants: true,
    variantTypes: [color, size],
    inventory: 0,
  })
  const made: { option: number; variant: number }[] = []
  for (const label of colors) {
    const own = await option(color, label)
    const variant = await payload.create({
      collection: 'variants',
      data: {
        product: id,
        options: [own, big],
        inventory: 3,
        priceInBRLEnabled: true,
        priceInBRL: 4500,
        _status: 'published',
        ...shippingData(),
      },
      context,
    })
    made.push({ option: own, variant: variant.id })
  }
  const [first, ...rest] = made
  const cart = await cartOf({ product: id, variant: first!.variant })
  return {
    id,
    slug: slug!,
    color,
    option: first!.option,
    variant: first!.variant,
    others: rest.map(({ variant }) => variant),
    cart,
  }
}

const trash = (
  collection: 'variantOptions' | 'variantTypes',
  id: number,
  deletedAt: string | null,
) => payload.update({ collection, id, data: { deletedAt }, trash: true, context })
const now = () => new Date().toISOString()

/** O que a loja diz do item: a página o oferece, a linha do carrinho da cliente e o pagamento. */
async function sells(slug: string, cart: Pick<Cart, 'id'>, variantID?: number) {
  const page = (await loadProductPage(payload, slug, { draft: false }))!
  const variant = page.variants.find(({ id }) => id === variantID)
  const read = await payload.findByID({
    collection: 'carts',
    id: cart.id,
    ...cartFetchQuery,
    overrideAccess: false,
    user: customer,
  })
  const stored = await payload.findByID({ collection: 'carts', id: cart.id, depth: 0 })
  return {
    page: variantID
      ? !!variant && selectableChoices(page.groups, variant) !== null
      : isAvailable(page, defaultVariant(page)),
    line: toCartLines(read)[0]!.status,
    payment: await cartCharge(await createLocalReq({}, payload), stored).then(
      ({ items }) => items[0]!.variantTitle ?? 'sem variação',
      (error: Error) => error.message,
    ),
  }
}
const SOLD = { page: true, line: 'ok', payment: 'Cor: Branca · Tamanho: Grande' }
const REFUSED = { page: false, line: 'unavailable', payment: GONE }

describe('a página, o carrinho e o pagamento dizem o mesmo', () => {
  test('completa → vende', async () => {
    const { slug, cart, variant } = await guide(['Branca', 'Preta'])
    expect(await sells(slug, cart, variant)).toEqual(SOLD)
  })

  test.each([
    ['com outra cor no produto', ['Branca', 'Preta']],
    ['que era a única cor', ['Branca']],
  ])('uma opção apagada, %s → não vende', async (_, colors) => {
    const { slug, cart, variant, option } = await guide(colors)
    await payload.delete({ collection: 'variantOptions', id: option, trash: true, context })
    expect(await sells(slug, cart, variant)).toEqual(REFUSED)
  })

  test.each(['variantOptions', 'variantTypes'] as const)(
    '%s na lixeira → não vende; restaurado, volta a vender',
    async (collection) => {
      const { slug, cart, variant, option, color } = await guide(['Branca'])
      const id = collection === 'variantOptions' ? option : color
      await trash(collection, id, now())
      expect(await sells(slug, cart, variant)).toEqual(REFUSED)
      await trash(collection, id, null)
      expect(await sells(slug, cart, variant)).toEqual(SOLD)
    },
  )

  test('a única variação sem uma opção → a página abre "Esgotado", sem escolha pela metade', async () => {
    const { slug, option } = await guide(['Branca'])
    await payload.delete({ collection: 'variantOptions', id: option, trash: true, context })
    const page = (await loadProductPage(payload, slug, { draft: false }))!
    expect(page.groups).toEqual([])
    expect(isAvailable(page, defaultVariant(page))).toBe(false)
  })

  test('produto sem variação → vende igual', async () => {
    const { id, slug } = await product({})
    const cart = await cartOf({ product: id })
    expect(await sells(slug!, cart)).toEqual({ page: true, line: 'ok', payment: 'sem variação' })
  })
})

const UNAVAILABLE = 'Este produto não está disponível.'
type Item = { product: number; variant?: number; quantity: number }
const itemsOf = async (id: number) =>
  ((await payload.findByID({ collection: 'carts', id, depth: 0 })).items ?? []).map(
    ({ variant, quantity }) => [variant ?? null, quantity],
  )
/** As linhas gravadas como as rotas de item da API as gravam, com a cliente logada: `ok`, ou a recusa. */
async function saveItems(id: number, items: Item[]) {
  const context = { [CART_ITEMS_LOCKED]: true }
  const req = await createLocalReq({ user: customer, context }, payload)
  req.payloadAPI = 'REST'
  return payload.update({ collection: 'carts', id, data: { items }, req }).then(
    () => 'ok',
    (error: Error) => error.message,
  )
}
const emptyCart = async () =>
  (
    await payload.create({
      collection: 'carts',
      data: { customer: customer.id, currency: 'BRL', items: [] },
    })
  ).id

describe('pôr no carrinho: a mesma regra', () => {
  test.each(['variantOptions', 'variantTypes'] as const)(
    '%s na lixeira → recusa, nada gravado; restaurado, entra',
    async (collection) => {
      const { id, variant, option, color } = await guide(['Branca'])
      const cart = await emptyCart()
      const items = [{ product: id, variant, quantity: 1 }]
      const gone = collection === 'variantOptions' ? option : color
      await trash(collection, gone, now())
      expect(await saveItems(cart, items)).toBe(UNAVAILABLE)
      expect(await itemsOf(cart)).toEqual([])
      await trash(collection, gone, null)
      expect(await saveItems(cart, items)).toBe('ok')
      expect(await itemsOf(cart)).toEqual([[variant, 1]])
    },
  )

  test('a opção apagada, junto da variação completa do mesmo produto → recusa; só a completa entra', async () => {
    const { id, variant, option, others } = await guide(['Branca', 'Preta'])
    await payload.delete({ collection: 'variantOptions', id: option, trash: true, context })
    const cart = await emptyCart()
    const full = { product: id, variant: others[0]!, quantity: 1 }
    expect(await saveItems(cart, [full, { product: id, variant, quantity: 1 }])).toBe(UNAVAILABLE)
    expect(await itemsOf(cart)).toEqual([])
    expect(await saveItems(cart, [full])).toBe('ok')
  })

  test('já no carrinho → não aumenta, mas diminui, e não prende as outras linhas', async () => {
    const { id, variant, option, others } = await guide(['Branca', 'Preta'])
    const cart = await emptyCart()
    const line = (quantity: number) => ({ product: id, variant, quantity })
    const full = { product: id, variant: others[0]!, quantity: 1 }
    expect(await saveItems(cart, [line(2)])).toBe('ok')
    await trash('variantOptions', option, now())
    expect(await saveItems(cart, [line(3)])).toBe(UNAVAILABLE)
    expect(await itemsOf(cart)).toEqual([[variant, 2]])
    expect(await saveItems(cart, [line(2), full])).toBe('ok')
    expect(await saveItems(cart, [line(1), full])).toBe('ok')
    expect(await saveItems(cart, [full])).toBe('ok')
    expect(await itemsOf(cart)).toEqual([[others[0], 1]])
  })
})

describe('juntar o carrinho no login: a mesma regra', () => {
  /** Uma conta nova e o carrinho de convidado, com o segredo dele. */
  async function guest(items: Item[], accountItems?: Item[]) {
    const user = await payload.create({
      collection: 'users',
      data: {
        email: `juncao-${stamp()}@exemplo.com.br`,
        password: 'senha-de-teste',
        roles: ['customer'],
      },
    })
    if (accountItems)
      await payload.create({
        collection: 'carts',
        data: { customer: user.id, currency: 'BRL', items: accountItems },
      })
    const { id } = await payload.create({ collection: 'carts', data: { currency: 'BRL', items } })
    const stored = await payload.db.findOne<Cart>({
      collection: 'carts',
      where: { id: { equals: id } },
    })
    return () => mergeGuestCart(payload, user, id, stored!.secret!)
  }

  test.each(['variantOptions', 'variantTypes'] as const)(
    '%s na lixeira → a variação fica de fora, a completa entra, e a resposta avisa',
    async (collection) => {
      const { id, variant, option, color } = await guide(['Branca'])
      const other = await guide(['Azul'])
      const join = await guest([
        { product: id, variant, quantity: 1 },
        { product: other.id, variant: other.variant, quantity: 1 },
      ])
      await trash(collection, collection === 'variantOptions' ? option : color, now())
      const result = await join()
      expect(result).toMatchObject({ status: 'ok', adjusted: true })
      expect(await itemsOf((result as { cartID: number }).cartID)).toEqual([[other.variant, 1]])
    },
  )

  test('já no carrinho da conta → fica como estava, sem somar a do convidado', async () => {
    const { id, variant, option } = await guide(['Branca'])
    const line = { product: id, variant, quantity: 1 }
    const join = await guest([line], [line])
    await trash('variantOptions', option, now())
    const result = await join()
    expect(result).toMatchObject({ status: 'ok', adjusted: true })
    expect(await itemsOf((result as { cartID: number }).cartID)).toEqual([[variant, 1]])
  })
})

/** O que os cartões (catálogo e busca, vitrine da home), a página e o Google dizem do produto. */
async function shown(slug: string) {
  const page = (await loadProductPage(payload, slug, { draft: false }))!
  const card = (await loadCatalog(payload)).items.find((item) => item.slug === slug)!
  const showcase = (await loadShowcase(payload, new Date())).products.get(page.id)!
  const { price, availability } = productJsonLd(page).offers
  return {
    catalog: [card.cents, card.inStock],
    home: [showcase.cents, showcase.inStock],
    page: [page.cents, isAvailable(page, defaultVariant(page))],
    google: [Math.round(Number(price) * 100), availability === 'https://schema.org/InStock'],
  }
}
const everywhere = (cents: number, inStock: boolean) => ({
  catalog: [cents, inStock],
  home: [cents, inStock],
  page: [cents, inStock],
  google: [cents, inStock],
})

describe('o cartão, a página e o Google dizem o mesmo preço e a mesma disponibilidade', () => {
  test('a única variação sem uma opção → esgotado, no preço do produto; restaurada, volta', async () => {
    const { slug, option } = await guide(['Branca'])
    expect(await shown(slug)).toEqual(everywhere(4500, true))
    await trash('variantOptions', option, now())
    expect(await shown(slug)).toEqual(everywhere(5000, false))
    await trash('variantOptions', option, null)
    expect(await shown(slug)).toEqual(everywhere(4500, true))
  })

  test('o tipo na lixeira → esgotado, no preço do produto', async () => {
    const { slug, color } = await guide(['Branca'])
    await trash('variantTypes', color, now())
    expect(await shown(slug)).toEqual(everywhere(5000, false))
  })

  test('uma opção apagada de vez e o tipo dela na lixeira → esgotado, no preço do produto', async () => {
    const { slug, option, color } = await guide(['Branca'])
    await payload.delete({ collection: 'variantOptions', id: option, trash: true, context })
    await trash('variantTypes', color, now())
    expect(await shown(slug)).toEqual(everywhere(5000, false))
  })

  test('a mais barata sem uma opção → o preço é o da que está à venda', async () => {
    const { slug, option, variant } = await guide(['Branca', 'Preta'])
    await payload.update({
      collection: 'variants',
      id: variant,
      data: { priceInBRL: 1000 },
      context,
    })
    expect(await shown(slug)).toEqual(everywhere(1000, true))
    await payload.delete({ collection: 'variantOptions', id: option, trash: true, context })
    expect(await shown(slug)).toEqual(everywhere(4500, true))
  })

  test('o tipo saiu do produto → a página não oferece a variação antiga, e o cartão também não', async () => {
    const { id, slug, color } = await guide(['Branca'])
    const { variantTypes } = await payload.findByID({ collection: 'products', id, depth: 0 })
    await payload.update({
      collection: 'products',
      id,
      data: { variantTypes: (variantTypes as number[]).filter((type) => type !== color) },
      context,
    })
    expect(await shown(slug)).toEqual(everywhere(5000, false))
  })

  test.each(['variantOptions', 'variantTypes'] as const)(
    '%s mudou no painel → a home e o catálogo leem de novo',
    async (collection) => {
      // Soltos, sem produto: apagar de vez não esbarra em quem os usa.
      const s = stamp()
      const type = await payload.create({
        collection: 'variantTypes',
        data: { name: `solto-${s}`, label: 'Solto' },
        context,
      })
      const id =
        collection === 'variantTypes'
          ? type.id
          : (
              await payload.create({
                collection,
                data: { variantType: type.id, label: 'Solta', value: 'solta' },
                context,
              })
            ).id
      const cleared = () => {
        const tags = vi.mocked(revalidateTag).mock.calls.map(([tag]) => tag)
        const paths = vi.mocked(revalidatePath).mock.calls.map(([path]) => path)
        vi.mocked(revalidateTag).mockClear()
        vi.mocked(revalidatePath).mockClear()
        return { tags: [...new Set(tags)].sort(), home: paths.includes('/') }
      }
      cleared()
      await payload.update({
        collection,
        id,
        data: { deletedAt: now() },
        trash: true,
      })
      expect(cleared()).toEqual({ tags: ['catalog', 'home-showcase'], home: true })
      await payload.delete({ collection, id, trash: true })
      expect(cleared()).toEqual({ tags: ['catalog', 'home-showcase'], home: true })
    },
  )
})

test('Pix gerado antes de a opção sumir, pago depois → o pedido nasce com o nome inteiro e baixa o estoque da variação', async () => {
  const { cart, variant, option } = await guide(['Branca'])
  const req = () => createLocalReq({}, payload)
  const { items, totalCents } = await cartCharge(await req(), cart)
  const reference = crypto.randomUUID()
  const paymentId = `${Date.now()}44`
  const tx = await payload.create({
    collection: 'transactions',
    data: {
      customer: customer.id,
      amount: totalCents,
      currency: 'BRL',
      cart: cart.id,
      paymentMethod: 'mercadopago',
      status: 'pending',
      // O retrato da compra, como o `initiatePayment` o grava.
      items: items.map(({ unitCents, ...item }) => ({ ...item, unitPrice: unitCents })),
      mercadopago: { reference, paymentId, paymentMethodId: 'pix' },
    },
  })
  await payload.delete({ collection: 'variantOptions', id: option, trash: true, context })
  const result = await settlePayment(await req(), {
    id: paymentId,
    status: 'approved',
    status_detail: 'accredited',
    transaction_amount: totalCents / 100,
    currency_id: 'BRL',
    external_reference: reference,
    payment_method_id: 'pix',
  } as unknown as PaymentResponse)
  expect(result).toBe('order-created')
  const { docs } = await payload.find({
    collection: 'orders',
    depth: 0,
    where: { transactions: { equals: tx.id } },
  })
  expect(docs[0]!.stockIssue ?? null).toBeNull()
  expect(docs[0]!.items!.map((item) => item.variantTitle)).toEqual([
    'Cor: Branca · Tamanho: Grande',
  ])
  expect(
    (await payload.findByID({ collection: 'variants', id: variant, depth: 0 })).inventory,
  ).toBe(2)
})
