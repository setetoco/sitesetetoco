import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import config from '@/payload.config'
import { cartCharge, chargeFor, PaymentError } from '@/payments/mercadopago/amount'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'

/**
 * O valor cobrado sai do banco (preço e estoque de produto e variante), nunca do
 * carrinho enviado pelo navegador. Pix e parcelas só de src/lib/payment.ts.
 */
let payload: Payload
let req: PayloadRequest
const startedAt = new Date()
const ids = {} as { simple: number; draft: number; withVariants: number; variant: number }

beforeAll(async () => {
  payload = await getPayload({ config })
  req = await createLocalReq({}, payload)
  const base = {
    layout: [] as [],
    priceInBRLEnabled: true,
    gallery: [{ image: await fakeMedia(payload) }],
  }
  ids.simple = (
    await payload.create({
      collection: 'products',
      data: {
        ...base,
        title: 'Vela branca',
        slug: `vela-${startedAt.getTime()}`,
        _status: 'published',
        inventory: 5,
        priceInBRL: 1290,
      },
    })
  ).id
  ids.draft = (
    await payload.create({
      collection: 'products',
      data: {
        ...base,
        title: 'Rascunho',
        slug: `rascunho-${startedAt.getTime()}`,
        _status: 'draft',
        inventory: 5,
        priceInBRL: 990,
      },
    })
  ).id
  const type = await payload.create({
    collection: 'variantTypes',
    data: { name: `cor-${startedAt.getTime()}`, label: 'Cor' },
  })
  const option = await payload.create({
    collection: 'variantOptions',
    data: { variantType: type.id, label: 'Azul', value: 'azul' },
  })
  ids.withVariants = (
    await payload.create({
      collection: 'products',
      data: {
        ...base,
        title: 'Guia',
        slug: `guia-${startedAt.getTime()}`,
        _status: 'published',
        enableVariants: true,
        variantTypes: [type.id],
        priceInBRL: 5000,
      },
    })
  ).id
  ids.variant = (
    await payload.create({
      collection: 'variants',
      data: {
        product: ids.withVariants,
        options: [option.id],
        inventory: 1,
        priceInBRLEnabled: true,
        priceInBRL: 4500,
        _status: 'published',
      },
    })
  ).id
})

afterAll(() => deleteDocsCreatedSince(startedAt))

/** Carrinho de verdade no banco (o `cartCharge` relê o carrinho pelo id), devolvido como o plugin manda: sem `purchasedAt`, com subtotal adulterado. */
const cart = async (
  items: { product: number; variant?: number; quantity: number }[],
  extra = {},
) => {
  const created = await payload.create({
    collection: 'carts',
    data: { items, currency: 'BRL', ...extra },
  })
  return { id: created.id, items, subtotal: 1 } as never
}

describe('cartCharge: valor e estoque pelo banco', () => {
  test('preço do banco, mesmo com o subtotal do carrinho adulterado', async () => {
    const r = await cartCharge(req, await cart([{ product: ids.simple, quantity: 2 }]))
    expect(r.totalCents).toBe(2580)
    expect(r.items).toEqual([
      { product: ids.simple, title: 'Vela branca', quantity: 2, unitCents: 1290 },
    ])
  })

  test('variante usa o preço da variante', async () => {
    const r = await cartCharge(
      req,
      await cart([{ product: ids.withVariants, variant: ids.variant, quantity: 1 }]),
    )
    expect(r.totalCents).toBe(4500)
  })

  test('quantidade acima do estoque da variante reprova', async () => {
    await expect(
      cartCharge(
        req,
        await cart([{ product: ids.withVariants, variant: ids.variant, quantity: 2 }]),
      ),
    ).rejects.toThrow(PaymentError)
  })

  test('quantidade acima do estoque do produto reprova', async () => {
    await expect(
      cartCharge(req, await cart([{ product: ids.simple, quantity: 6 }])),
    ).rejects.toThrow('Estoque insuficiente')
  })

  test('produto com variações exige a variação', async () => {
    await expect(
      cartCharge(req, await cart([{ product: ids.withVariants, quantity: 1 }])),
    ).rejects.toThrow('Escolha a variação')
  })

  test('produto em rascunho não é vendido', async () => {
    await expect(
      cartCharge(req, await cart([{ product: ids.draft, quantity: 1 }])),
    ).rejects.toThrow(PaymentError)
  })

  test('carrinho já comprado reprova', async () => {
    await expect(
      cartCharge(
        req,
        await cart([{ product: ids.simple, quantity: 1 }], {
          purchasedAt: new Date().toISOString(),
        }),
      ),
    ).rejects.toThrow('já foi')
  })

  test('carrinho comprado no banco reprova mesmo que o objeto recebido não traga purchasedAt (o plugin busca o carrinho sem esse campo)', async () => {
    const bought = await cart([{ product: ids.simple, quantity: 1 }], {
      purchasedAt: new Date().toISOString(),
    })
    await expect(cartCharge(req, bought)).rejects.toThrow('já foi')
  })

  test('carrinho que não existe no banco reprova', async () => {
    await expect(
      cartCharge(req, { id: 999_999_999, items: [{ product: ids.simple, quantity: 1 }] } as never),
    ).rejects.toThrow(PaymentError)
  })

  test('carrinho vazio reprova', async () => {
    await expect(cartCharge(req, await cart([]))).rejects.toThrow(PaymentError)
  })
})

describe('chargeFor: Pix e parcelas de src/lib/payment.ts', () => {
  test('Pix tem desconto e 1 parcela', () => {
    expect(chargeFor('pix', 10000)).toEqual({ amountCents: 9500, installments: 1 })
  })

  test('cartão cobra o total nas parcelas pedidas', () => {
    expect(chargeFor('card', 10000, 3)).toEqual({ amountCents: 10000, installments: 3 })
    expect(chargeFor('card', 10000, 1)).toEqual({ amountCents: 10000, installments: 1 })
  })

  test('parcelas acima do permitido reprovam', () => {
    expect(() => chargeFor('card', 10000, 4)).toThrow(PaymentError)
    expect(() => chargeFor('card', 900, 2)).toThrow(PaymentError) // parcela < R$ 5
    expect(() => chargeFor('card', 10000, 0)).toThrow(PaymentError)
  })
})
