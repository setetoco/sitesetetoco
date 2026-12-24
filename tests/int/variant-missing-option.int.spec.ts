// @vitest-environment node
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { cartFetchQuery, toCartLines } from '@/lib/cart/lines'
import { loadProductPage } from '@/lib/product/load'
import { defaultVariant, isAvailable, selectableChoices } from '@/lib/product/selection'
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
  customer = await payload.create({
    collection: 'users',
    data: {
      email: `opcao-${stamp()}@exemplo.com.br`,
      password: 'senha-de-teste',
      roles: ['customer'],
    },
  })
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
  const [first] = made
  const cart = await cartOf({ product: id, variant: first!.variant })
  return { slug: slug!, color, option: first!.option, variant: first!.variant, cart }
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
