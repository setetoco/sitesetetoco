import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { PURCHASED_CART } from '@/components/Cart/purchasedCart'
import { idOf } from '@/lib/product/stock'
import config from '@/payload.config'
import {
  cartCharge,
  chargeFor,
  INSTALLMENTS_UNAVAILABLE,
  PaymentError,
  PURCHASED,
} from '@/payments/mercadopago/amount'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * O valor cobrado sai do banco (preço e estoque de produto e variante), nunca do
 * carrinho enviado pelo navegador. Pix e parcelas só de src/lib/payment.ts.
 */
let payload: Payload
let req: PayloadRequest
const startedAt = new Date()
const ids = {} as {
  simple: number
  draft: number
  withVariants: number
  variant: number
  variant5: number
  variantsOff: number
  variantOff: number
  type: number
}

beforeAll(async () => {
  payload = await getPayload({ config })
  req = await createLocalReq({}, payload)
  const base = {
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
        ...shippingData(),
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
  ids.type = type.id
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
        ...shippingData(),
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
        ...shippingData(),
      },
    })
  ).id
  const option5 = await payload.create({
    collection: 'variantOptions',
    data: { variantType: type.id, label: 'Verde', value: 'verde' },
  })
  ids.variant5 = (
    await payload.create({
      collection: 'variants',
      data: {
        product: ids.withVariants,
        options: [option5.id],
        inventory: 5,
        priceInBRLEnabled: true,
        priceInBRL: 4500,
        _status: 'published',
        ...shippingData(),
      },
    })
  ).id
  // Produto que já teve variações e depois as desligou: a variação continua publicada no banco.
  ids.variantsOff = (
    await payload.create({
      collection: 'products',
      data: {
        ...base,
        title: 'Pemba',
        slug: `pemba-${startedAt.getTime()}`,
        _status: 'published',
        ...shippingData(),
        enableVariants: true,
        variantTypes: [type.id],
        inventory: 5,
        priceInBRL: 800,
      },
    })
  ).id
  ids.variantOff = (
    await payload.create({
      collection: 'variants',
      data: {
        product: ids.variantsOff,
        options: [option.id],
        inventory: 5,
        priceInBRLEnabled: true,
        priceInBRL: 100,
        _status: 'published',
        ...shippingData(),
      },
    })
  ).id
  await payload.update({
    collection: 'products',
    id: ids.variantsOff,
    data: { enableVariants: false },
  })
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

/**
 * Carrinho recebido com uma linha que pede uma variação que não existe mais (apagada
 * ou na lixeira). O banco não grava um id de variação inexistente, então a linha vai
 * só no objeto recebido, que é de onde o `cartCharge` lê os itens.
 */
const MISSING_VARIANT = 999_999_999
const cartWithMissingVariant = async (product: number) => {
  const created = await payload.create({
    collection: 'carts',
    data: { items: [], currency: 'BRL' },
  })
  return { id: created.id, items: [{ product, variant: MISSING_VARIANT, quantity: 1 }] }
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

  // Sem o nome gravado na compra, a loja não saberia, depois, que o item tinha variação.
  test('variação cuja opção foi apagada no painel (sem nome) não é vendida: a recusa diz o produto, e o log leva os ids', async () => {
    const option = await payload.create({
      collection: 'variantOptions',
      data: { variantType: ids.type, label: 'Roxa', value: 'roxa' },
    })
    const { id: variantID } = await payload.create({
      collection: 'variants',
      data: {
        product: ids.withVariants,
        options: [option.id],
        inventory: 5,
        priceInBRLEnabled: true,
        priceInBRL: 4500,
        _status: 'published',
        ...shippingData(),
      },
    })
    const own = await cart([
      { product: ids.simple, quantity: 1 },
      { product: ids.withVariants, variant: variantID, quantity: 1 },
    ])
    await payload.delete({ collection: 'variantOptions', id: option.id })
    const log = vi.spyOn(payload.logger, 'error')
    try {
      await expect(cartCharge(req, own)).rejects.toMatchObject({
        status: 409,
        message:
          'A opção escolhida de "Guia" não está mais disponível. Volte ao carrinho e remova o item para continuar.',
      })
      expect(log.mock.calls.map(([entry]) => entry)).toEqual([
        {
          msg: 'Variação sem a opção de um tipo do produto: item não vendido',
          productID: ids.withVariants,
          variantID,
        },
      ])
    } finally {
      log.mockRestore()
    }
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

  test('variação de produto com as variações desligadas não é vendida', async () => {
    const attempt = cartCharge(
      req,
      await cart([{ product: ids.variantsOff, variant: ids.variantOff, quantity: 1 }]),
    )
    await expect(attempt).rejects.toThrow(PaymentError)
    await expect(attempt).rejects.toMatchObject({
      status: 409,
      message: 'Um item do carrinho não está mais disponível.',
    })
  })

  test('variação que não existe mais em produto sem variações não é cobrada como o produto', async () => {
    const attempt = cartCharge(req, await cartWithMissingVariant(ids.simple))
    await expect(attempt).rejects.toThrow(PaymentError)
    await expect(attempt).rejects.toMatchObject({
      status: 409,
      message: 'Um item do carrinho não está mais disponível.',
    })
  })

  test('variação que não existe mais em produto com variações não é vendida', async () => {
    const attempt = cartCharge(req, await cartWithMissingVariant(ids.withVariants))
    await expect(attempt).rejects.toThrow(PaymentError)
    await expect(attempt).rejects.toMatchObject({
      status: 409,
      message: 'Um item do carrinho não está mais disponível.',
    })
  })

  test('linhas repetidas do mesmo produto somam no estoque (3 + 3 > 5)', async () => {
    await expect(
      cartCharge(
        req,
        await cart([
          { product: ids.simple, quantity: 3 },
          { product: ids.simple, quantity: 3 },
        ]),
      ),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Estoque insuficiente para um item do carrinho.',
    })
  })

  test('linhas repetidas da mesma variação somam no estoque (3 + 3 > 5)', async () => {
    await expect(
      cartCharge(
        req,
        await cart([
          { product: ids.withVariants, variant: ids.variant5, quantity: 3 },
          { product: ids.withVariants, variant: ids.variant5, quantity: 3 },
        ]),
      ),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Estoque insuficiente para um item do carrinho.',
    })
  })

  test('linhas repetidas dentro do estoque (2 + 3 = 5) passam e cobram as 5 unidades', async () => {
    const r = await cartCharge(
      req,
      await cart([
        { product: ids.simple, quantity: 2 },
        { product: ids.simple, quantity: 3 },
      ]),
    )
    expect(r.totalCents).toBe(5 * 1290)
    expect(r.items).toEqual([
      { product: ids.simple, title: 'Vela branca', quantity: 2, unitCents: 1290 },
      { product: ids.simple, title: 'Vela branca', quantity: 3, unitCents: 1290 },
    ])
  })

  test('produto em rascunho não é vendido', async () => {
    await expect(
      cartCharge(req, await cart([{ product: ids.draft, quantity: 1 }])),
    ).rejects.toThrow(PaymentError)
  })

  test('produto e variação na lixeira não são vendidos (P-1719)', async () => {
    const trashedAt = { deletedAt: new Date().toISOString() }
    const product = await payload.create({
      collection: 'products',
      data: {
        title: 'Vela na lixeira',
        slug: `vela-lixeira-${startedAt.getTime()}`,
        gallery: [{ image: await fakeMedia(payload) }],
        priceInBRLEnabled: true,
        priceInBRL: 1290,
        inventory: 5,
        _status: 'published',
        ...shippingData(),
      },
    })
    // O carrinho nasce antes: o produto foi para a lixeira depois de entrar nele.
    const withProduct = await cart([{ product: product.id, quantity: 1 }])
    await payload.update({ collection: 'products', id: product.id, data: trashedAt })
    await expect(cartCharge(req, withProduct)).rejects.toMatchObject({ status: 409 })

    const type = (await payload.findByID({ collection: 'products', id: ids.withVariants }))
      .variantTypes?.[0]
    const option = await payload.create({
      collection: 'variantOptions',
      data: { variantType: idOf(type)!, label: 'Roxo', value: 'roxo' },
    })
    const variant = await payload.create({
      collection: 'variants',
      data: {
        product: ids.withVariants,
        options: [option.id],
        inventory: 5,
        priceInBRLEnabled: true,
        priceInBRL: 4500,
        _status: 'published',
        ...shippingData(),
      },
    })
    const withVariant = await cart([
      { product: ids.withVariants, variant: variant.id, quantity: 1 },
    ])
    await payload.update({ collection: 'variants', id: variant.id, data: trashedAt })
    await expect(cartCharge(req, withVariant)).rejects.toMatchObject({ status: 409 })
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

  // O navegador mostra o mesmo texto quando tira o carrinho comprado de lá
  // (`src/components/Cart/purchasedCart.ts`): um texto só para o cliente.
  test('o aviso da loja para o carrinho já comprado é o texto do servidor', () => {
    expect(PURCHASED_CART).toBe(PURCHASED)
  })

  test('carrinho que não existe no banco reprova', async () => {
    await expect(
      cartCharge(req, { id: 999_999_999, items: [{ product: ids.simple, quantity: 1 }] } as never),
    ).rejects.toThrow(PaymentError)
  })

  test.each([1.5, 0, -1])(
    'linha com quantidade %s reprova: "Quantidade inválida no carrinho.", 400',
    async (quantity) => {
      const created = await payload.create({
        collection: 'carts',
        data: { items: [], currency: 'BRL' },
      })
      const received = { id: created.id, items: [{ product: ids.simple, quantity }] }
      await expect(cartCharge(req, received)).rejects.toMatchObject({
        name: 'PaymentError',
        message: 'Quantidade inválida no carrinho.',
        status: 400,
      })
    },
  )

  test('carrinho vazio reprova', async () => {
    await expect(cartCharge(req, await cart([]))).rejects.toThrow(PaymentError)
  })
})

describe('chargeFor: produtos e frete pelas regras de src/lib/payment.ts', () => {
  test('Pix desconta só os produtos; o frete entra cheio, em 1 parcela', () => {
    expect(chargeFor('pix', 10000, 2000)).toEqual({
      amountCents: 11500,
      installments: 1,
      maxInstallments: 1,
    })
  })

  test('cartão cobra produtos + frete nas parcelas pedidas', () => {
    expect(chargeFor('card', 10000, 2000, 3)).toEqual({
      amountCents: 12000,
      installments: 3,
      maxInstallments: 3,
    })
    expect(chargeFor('card', 10000, 2000, 1)).toMatchObject({ installments: 1, maxInstallments: 3 })
  })

  test('sem frete (0), cobra igual ao de antes', () => {
    expect(chargeFor('pix', 10000, 0)).toMatchObject({ amountCents: 9500, installments: 1 })
    expect(chargeFor('card', 10000, 0, 3)).toMatchObject({ amountCents: 10000, installments: 3 })
  })

  test('o máximo sem juros é o do plano sobre o total (vai na order, P-1125)', () => {
    // R$ 12,00: R$ 4,00 em 3x fica abaixo da parcela mínima; 2x de R$ 6,00 passa.
    expect(chargeFor('card', 1200, 0, 1)).toMatchObject({ maxInstallments: 2 })
    expect(chargeFor('card', 900, 0, 1)).toMatchObject({ maxInstallments: 1 })
  })

  test('parcelas acima do permitido reprovam', () => {
    expect(() => chargeFor('card', 10000, 2000, 4)).toThrow(INSTALLMENTS_UNAVAILABLE)
    expect(() => chargeFor('card', 900, 0, 2)).toThrow(INSTALLMENTS_UNAVAILABLE) // parcela < R$ 5
    expect(() => chargeFor('card', 10000, 0, 0)).toThrow(INSTALLMENTS_UNAVAILABLE)
  })

  test('as parcelas contam o frete: 800 + 200 = R$ 10,00 aceita 2x', () => {
    expect(chargeFor('card', 800, 200, 2)).toEqual({
      amountCents: 1000,
      installments: 2,
      maxInstallments: 2,
    })
  })
})
