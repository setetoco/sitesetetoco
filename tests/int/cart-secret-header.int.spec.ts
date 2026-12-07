// @vitest-environment node
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import type { Cart } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * O segredo do carrinho de convidado fora da URL (decisão do dono, 07/12/2026): o provider do
 * plugin, com o patch da loja, manda o segredo no cabeçalho `X-Cart-Secret`; a API de verdade
 * (`/api/carts/<id>`) o aceita por ali (`cartSecretFromHeader`, nos carrinhos), como aceitava
 * pela URL. Segredo errado ou ausente: o carrinho não é lido.
 */

let payload: Payload
const startedAt = new Date()
let cart: Cart
let secret: string
let other: string

beforeAll(async () => {
  payload = await getPayload({ config })
  const photo = await fakeMedia(payload, 'Foto do segredo do carrinho')
  const product = await payload.create({
    collection: 'products',
    data: {
      title: `Vela do segredo ${startedAt.getTime()}`,
      slug: `vela-do-segredo-${startedAt.getTime()}`,
      gallery: [{ image: photo }],
      priceInBRLEnabled: true,
      priceInBRL: 5000,
      inventory: 5,
      _status: 'published',
      ...shippingData(),
    },
    context: { disableRevalidate: true },
  })
  const secretOf = async (created: Cart) =>
    created.secret ??
    (await payload.db.findOne<Cart>({
      collection: 'carts',
      where: { id: { equals: created.id } },
    }))!.secret!
  cart = await payload.create({
    collection: 'carts',
    data: { items: [{ product: product.id, quantity: 1 }], currency: 'BRL' },
  })
  secret = await secretOf(cart)
  other = await secretOf(
    await payload.create({
      collection: 'carts',
      data: { items: [{ product: product.id, quantity: 1 }], currency: 'BRL' },
    }),
  )
})

afterAll(async () => {
  await deleteDocsCreatedSince(startedAt)
})

const read = (headers: Record<string, string> = {}) =>
  handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/carts/${cart.id}`, { method: 'GET', headers }),
  })

describe('GET /api/carts/<id> com o segredo no cabeçalho', () => {
  test('o segredo certo no cabeçalho `X-Cart-Secret` → o carrinho', async () => {
    const response = await read({ 'X-Cart-Secret': secret })
    expect(response.status).toBe(200)
    expect((await response.json()).id).toBe(cart.id)
  })

  test.each([
    ['sem segredo', {}],
    ['o segredo de outro carrinho', () => ({ 'X-Cart-Secret': other })],
    ['segredo inventado', { 'X-Cart-Secret': 'nao-e-o-segredo' }],
  ])('%s → o carrinho não é lido', async (_, headers) => {
    const response = await read(typeof headers === 'function' ? headers() : headers)
    expect(response.status).not.toBe(200)
  })
})
