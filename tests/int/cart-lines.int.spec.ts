// @vitest-environment node
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import {
  cartCount,
  cartFetchQuery,
  cartSummary,
  toCartLines,
  type CartLineData,
} from '@/lib/cart/lines'
import type { Cart } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Etapa 9, tarefa 4: as linhas do carrinho e o resumo (página `/carrinho` e,
 * depois, o mini-carrinho), da regra única de preço e estoque
 * (`src/lib/cart/rules.ts`). Puro, sobre o carrinho como o plugin entrega
 * (`cartFetchQuery`); um bloco no banco de teste prova que esse pedido traz o
 * que as linhas leem.
 */

const forSale = {
  _status: 'published' as const,
  deletedAt: null,
  priceInBRLEnabled: true,
  priceInBRL: 2490,
}
const media = (id: number, publicId: string) => ({
  id,
  cloudinaryPublicId: publicId,
  alt: `Foto ${id}`,
})
const cor = { id: 1, label: 'Cor', name: 'cor' }
const tamanho = { id: 2, label: 'Tamanho', name: 'tamanho' }
const branca = { id: 11, variantType: cor.id, label: 'Branca', value: 'branca' }
const grande = { id: 21, variantType: tamanho.id, label: 'Grande', value: 'grande' }

const product = (overrides: Record<string, unknown> = {}) => ({
  ...forSale,
  id: 3,
  title: 'Vela de sete dias',
  slug: 'vela',
  enableVariants: false,
  inventory: 5,
  categories: [{ id: 40, title: 'Velas', slug: 'velas', icon: 'candle' }],
  gallery: [{ image: media(50, 'vela-1') }, { image: media(51, 'vela-2') }],
  ...overrides,
})
const withVariants = (overrides: Record<string, unknown> = {}) =>
  product({
    enableVariants: true,
    inventory: 0,
    variantTypes: [cor, tamanho],
    gallery: [
      { image: media(50, 'vela-1') },
      { image: media(52, 'vela-branca'), variantOption: branca.id },
    ],
    ...overrides,
  })
const variant = (overrides: Record<string, unknown> = {}) => ({
  ...forSale,
  id: 9,
  product: 3,
  priceInBRL: 1990,
  inventory: 4,
  // fora da ordem dos tipos do produto: a ordem vem do produto (Cor, Tamanho)
  options: [grande, branca],
  ...overrides,
})

type Item = { id?: string; product?: unknown; variant?: unknown; quantity: number }
const cartOf = (...items: Item[]) => ({ id: 1, items }) as unknown as Cart
const item = (overrides: Partial<Item> = {}): Item => ({
  id: 'linha-1',
  product: product(),
  quantity: 1,
  ...overrides,
})
const lineOf = (...args: Parameters<typeof toCartLines>) => {
  const [line] = toCartLines(...args)
  return line
}

describe('toCartLines', () => {
  test('sem carrinho, nenhuma linha', () => {
    expect(toCartLines(undefined)).toEqual([])
    expect(toCartLines(cartOf())).toEqual([])
  })

  test('linha normal: o que a página mostra, do produto populado', () => {
    expect(lineOf(cartOf(item()))).toEqual({
      id: 'linha-1',
      status: 'ok',
      productId: 3,
      title: 'Vela de sete dias',
      category: 'Velas',
      // o desenho da categoria: o substituto da miniatura quando falta foto
      categoryIcon: 'candle',
      variantLabel: null,
      href: '/produto/vela',
      photo: { publicId: 'vela-1', alt: 'Foto 50' },
      unitCents: 2490,
      quantity: 1,
      max: 5,
      itemStock: 5,
      lineCents: 2490,
    } satisfies CartLineData)
  })

  test('quantidade 2: o preço da linha é 2 × a unidade', () => {
    const line = lineOf(cartOf(item({ quantity: 2 })))
    expect(line.unitCents).toBe(2490)
    expect(line.lineCents).toBe(4980)
  })

  test('estoque abaixo da quantidade → overStock, com o estoque em `max`', () => {
    const line = lineOf(cartOf(item({ product: product({ inventory: 2 }), quantity: 3 })))
    expect(line.status).toBe('overStock')
    expect(line.max).toBe(2)
    expect(line.itemStock).toBe(2)
    expect(line.lineCents).toBe(7470)
  })

  test('quantidade igual ao estoque: ok', () => {
    expect(lineOf(cartOf(item({ product: product({ inventory: 3 }), quantity: 3 }))).status).toBe(
      'ok',
    )
  })

  test('estoque 0 → unavailable (não overStock)', () => {
    const line = lineOf(cartOf(item({ product: product({ inventory: 0 }), quantity: 2 })))
    expect(line.status).toBe('unavailable')
    expect(line.max).toBe(0)
  })

  test.each([1.5, 0, -1])(
    'quantidade %s (não inteira ou abaixo de 1) → unavailable, mesmo à venda e com estoque',
    (quantity) => {
      expect(lineOf(cartOf(item({ quantity }))).status).toBe('unavailable')
    },
  )

  test('sem preço ligado → unavailable, sem preço', () => {
    const line = lineOf(cartOf(item({ product: product({ priceInBRLEnabled: false }) })))
    expect(line.status).toBe('unavailable')
    expect(line.unitCents).toBeNull()
    expect(line.lineCents).toBeNull()
  })

  test('rascunho → unavailable', () => {
    expect(lineOf(cartOf(item({ product: product({ _status: 'draft' }) }))).status).toBe(
      'unavailable',
    )
  })

  test('produto só como id (despublicado, na lixeira) → unreadable, sem nome nem foto', () => {
    expect(lineOf(cartOf(item({ product: 3, quantity: 2 })))).toEqual({
      id: 'linha-1',
      status: 'unreadable',
      productId: 3,
      title: null,
      category: null,
      categoryIcon: null,
      variantLabel: null,
      href: null,
      photo: null,
      unitCents: null,
      quantity: 2,
      max: 0,
      itemStock: 0,
      lineCents: null,
    } satisfies CartLineData)
  })

  test('variação só como id → unreadable, com o id dela', () => {
    const line = lineOf(cartOf(item({ product: withVariants(), variant: 9 })))
    expect(line.status).toBe('unreadable')
    expect(line.variantId).toBe(9)
    expect(line.title).toBeNull()
  })

  test('produto apagado de vez (o banco deixa null) → unreadable, nunca some', () => {
    const line = lineOf(cartOf(item({ product: null })))
    expect(line.status).toBe('unreadable')
    expect(line.productId).toBeNull()
  })

  describe('com variação', () => {
    const line = () =>
      lineOf(cartOf(item({ product: withVariants(), variant: variant(), quantity: 2 })))

    test('href pela regra da página de produto, na ordem dos tipos do produto', () => {
      expect(line().href).toBe('/produto/vela?variacao=branca_grande')
    })

    test('variantLabel "Cor: Branca · Tamanho: Grande"', () => {
      expect(line().variantLabel).toBe('Cor: Branca · Tamanho: Grande')
    })

    test('preço e estoque da variação', () => {
      expect(line()).toMatchObject({
        status: 'ok',
        variantId: 9,
        unitCents: 1990,
        lineCents: 3980,
        max: 4,
      })
    })

    // O pagamento não vende a variação sem nome (`cartCharge`): a linha trava antes, com o selo.
    test('variação que perdeu todas as opções (apagadas): indisponível, fora do subtotal e trava', () => {
      const lines = toCartLines(
        cartOf(item({ product: withVariants(), variant: variant({ options: [] }) })),
      )
      expect(lines[0]).toMatchObject({ status: 'unavailable', title: 'Vela de sete dias' })
      expect(cartSummary(lines)).toMatchObject({ subtotalCents: 0, canCheckout: false })
    })

    test('opções que o navegador não lê (na lixeira, só o id): segue à venda, como no pagamento', () => {
      const other = lineOf(
        cartOf(item({ product: withVariants(), variant: variant({ options: [11, 21] }) })),
      )
      expect(other.status).toBe('ok')
    })

    test('foto da opção da variação na galeria; sem ela, a primeira', () => {
      expect(line().photo).toEqual({ publicId: 'vela-branca', alt: 'Foto 52' })
      const preta = { ...branca, id: 12, label: 'Preta', value: 'preta' }
      const other = lineOf(
        cartOf(item({ product: withVariants(), variant: variant({ options: [preta, grande] }) })),
      )
      expect(other.photo).toEqual({ publicId: 'vela-1', alt: 'Foto 50' })
    })

    test('opção sem tipo no produto: link sem `?variacao` (a página abre na escolha padrão)', () => {
      const avulsa = { id: 31, variantType: 99, label: 'Avulsa', value: 'avulsa' }
      const other = lineOf(
        cartOf(item({ product: withVariants(), variant: variant({ options: [branca, avulsa] }) })),
      )
      expect(other.href).toBe('/produto/vela')
      expect(other.variantLabel).toBe('Cor: Branca')
    })

    test('variação incompleta (falta a opção de um tipo do produto): link sem `?variacao`', () => {
      const other = lineOf(
        cartOf(item({ product: withVariants(), variant: variant({ options: [branca] }) })),
      )
      expect(other.href).toBe('/produto/vela')
      expect(other.variantLabel).toBe('Cor: Branca')
    })

    test.each([
      ['fora dos tipos do produto', { id: 31, variantType: 99, label: 'Avulsa', value: 'avulsa' }],
      ['a 2ª do mesmo tipo', { ...branca, id: 12, label: 'Preta', value: 'preta' }],
    ])('uma opção em cada tipo e mais uma (%s): link sem `?variacao`', (_, extra) => {
      const other = lineOf(
        cartOf(
          item({ product: withVariants(), variant: variant({ options: [branca, grande, extra] }) }),
        ),
      )
      expect(other.href).toBe('/produto/vela')
      expect(other.variantLabel).toBe('Cor: Branca · Tamanho: Grande')
    })

    // A regra é a da página (`selectableChoices`): a opção que o navegador não lê
    // ainda conta como opção da variação, que deixa de ser "uma em cada tipo".
    test('uma opção em cada tipo e mais uma só como id (não lida): link sem `?variacao`', () => {
      const other = lineOf(
        cartOf(
          item({ product: withVariants(), variant: variant({ options: [branca, grande, 31] }) }),
        ),
      )
      expect(other.href).toBe('/produto/vela')
      expect(other.variantLabel).toBe('Cor: Branca · Tamanho: Grande')
    })

    test('variação em rascunho → unavailable', () => {
      const other = lineOf(
        cartOf(item({ product: withVariants(), variant: variant({ _status: 'draft' }) })),
      )
      expect(other.status).toBe('unavailable')
    })
  })

  describe('estoque da rota (`StockSnapshot`) vence o populado', () => {
    const cart = cartOf(item({ product: withVariants(), variant: variant(), quantity: 2 }))

    test('variação com 1 no estoque atual → overStock, max 1', () => {
      const line = lineOf(cart, { produtos: {}, variacoes: { 9: 1 } })
      expect(line.status).toBe('overStock')
      expect(line.max).toBe(1)
      expect(line.itemStock).toBe(1)
    })

    test('produto sem variação: o número de `produtos`', () => {
      const line = lineOf(cartOf(item()), { produtos: { 3: 0 }, variacoes: {} })
      expect(line.status).toBe('unavailable')
    })

    test('id fora do retrato (ainda não buscado): fica o populado', () => {
      const line = lineOf(cart, { produtos: {}, variacoes: {} })
      expect(line.max).toBe(4)
      expect(line.itemStock).toBe(4)
    })
  })

  describe('duas linhas do mesmo item somam no estoque (como o pagamento)', () => {
    /** Duas linhas do mesmo produto (estoque 3) → `[status, max]` de cada uma. */
    const pair = (first: number, second: number, stock?: Parameters<typeof toCartLines>[1]) =>
      toCartLines(
        cartOf(
          item({ id: 'a', product: product({ inventory: 3 }), quantity: first }),
          item({ id: 'b', product: product({ inventory: 3 }), quantity: second }),
        ),
        stock,
      ).map((line) => [line.status, line.max])

    test('2 + 2 com estoque 3: as duas overStock, cada uma cabe até 1', () => {
      expect(pair(2, 2)).toEqual([
        ['overStock', 1],
        ['overStock', 1],
      ])
    })

    test('1 + 2 com estoque 3: as duas ok, `max` = o que sobra das outras', () => {
      expect(pair(1, 2)).toEqual([
        ['ok', 1],
        ['ok', 2],
      ])
    })

    test('3 + 1 com estoque 3: a 2ª não cabe (max 0) e é overStock, não unavailable', () => {
      expect(pair(3, 1)).toEqual([
        ['overStock', 2],
        ['overStock', 0],
      ])
    })

    test('as outras linhas já passam do estoque: `max` 0, nunca negativo', () => {
      expect(pair(5, 1)).toEqual([
        ['overStock', 2],
        ['overStock', 0],
      ])
    })

    test('com o estoque da rota: o limite sai dele', () => {
      expect(pair(2, 2, { produtos: { 3: 5 }, variacoes: {} })).toEqual([
        ['ok', 3],
        ['ok', 3],
      ])
    })

    // O texto da linha acima do estoque diz o estoque do item, não o `max` da linha.
    test.each([
      [5, 1, [4, 0]],
      [3, 3, [2, 2]],
    ])(
      '%i + %i com estoque 5 (o da rota): `itemStock` 5 nas duas, `max` só o que cabe em cada uma',
      (first, second, max) => {
        const lines = toCartLines(
          cartOf(
            item({ id: 'a', product: product({ inventory: 3 }), quantity: first }),
            item({ id: 'b', product: product({ inventory: 3 }), quantity: second }),
          ),
          { produtos: { 3: 5 }, variacoes: {} },
        )
        expect(lines.map((line) => line.itemStock)).toEqual([5, 5])
        expect(lines.map((line) => line.max)).toEqual(max)
        expect(lines.map((line) => line.status)).toEqual(['overStock', 'overStock'])
      },
    )

    test('linha de outro item não entra na conta', () => {
      const lines = toCartLines(
        cartOf(
          item({ id: 'a', product: product({ inventory: 3 }), quantity: 2 }),
          item({ id: 'b', product: product({ id: 4, inventory: 3 }), quantity: 2 }),
        ),
      )
      expect(lines.map((line) => [line.status, line.max])).toEqual([
        ['ok', 3],
        ['ok', 3],
      ])
    })
  })
})

describe('cartSummary', () => {
  const ok = item({ id: 'ok', quantity: 2 })
  const over = item({ id: 'over', product: product({ id: 4, inventory: 1 }), quantity: 3 })
  const unavailable = item({ id: 'off', product: product({ id: 5, inventory: 0 }), quantity: 1 })
  const unreadable = item({ id: 'id', product: 6, quantity: 4 })

  test('tudo ok: conta, subtotal e pode finalizar', () => {
    expect(cartSummary(toCartLines(cartOf(ok)))).toEqual({
      count: 2,
      subtotalCents: 4980,
      canCheckout: true,
    })
  })

  test('linha unavailable: count conta todas, fica fora do subtotal, não finaliza', () => {
    expect(cartSummary(toCartLines(cartOf(ok, unavailable, unreadable)))).toEqual({
      count: 7,
      subtotalCents: 4980,
      canCheckout: false,
    })
  })

  test('linha com quantidade quebrada: fora do subtotal (sem centavo quebrado), não finaliza', () => {
    const half = item({ id: 'meia', product: product({ id: 7 }), quantity: 1.5 })
    expect(cartSummary(toCartLines(cartOf(ok, half)))).toEqual({
      count: 3.5,
      subtotalCents: 4980,
      canCheckout: false,
    })
    expect(cartSummary(toCartLines(cartOf(half))).canCheckout).toBe(false)
  })

  // Decisão do dono (03/12/2026): o Subtotal soma só o que dá para comprar agora, como a
  // cotação do frete (`useShippingQuoteFor`); a contagem segue mostrando o que está no carrinho.
  test('linha overStock: count conta, fica fora do subtotal, não finaliza', () => {
    expect(cartSummary(toCartLines(cartOf(ok, over)))).toEqual({
      count: 5,
      subtotalCents: 4980,
      canCheckout: false,
    })
  })

  test('ok + overStock + unavailable juntas: count soma as três, o subtotal só a ok', () => {
    expect(cartSummary(toCartLines(cartOf(ok, over, unavailable)))).toEqual({
      count: 6,
      subtotalCents: 4980,
      canCheckout: false,
    })
  })

  test('a linha overStock volta ao subtotal quando a quantidade cabe no estoque', () => {
    const lines = toCartLines(cartOf(ok, { ...over, quantity: 1 }))
    expect(lines.map((line) => line.status)).toEqual(['ok', 'ok'])
    expect(cartSummary(lines)).toEqual({
      count: 3,
      subtotalCents: 4980 + 2490,
      canCheckout: true,
    })
  })

  // G11b: as linhas do mesmo item somam no estoque (`toCartLines`); juntas acima dele, as duas
  // ficam fora do subtotal, mesmo cada uma cabendo sozinha.
  test('duas linhas do mesmo item, 2 + 2 com estoque 3: as duas fora do subtotal, count conta todas, não finaliza', () => {
    const twin = (id: string) =>
      item({ id, product: product({ id: 8, inventory: 3 }), quantity: 2 })
    const lines = toCartLines(cartOf(ok, twin('a'), twin('b')))
    expect(lines.map((line) => line.status)).toEqual(['ok', 'overStock', 'overStock'])
    expect(cartSummary(lines)).toEqual({
      count: 6,
      subtotalCents: 4980,
      canCheckout: false,
    })
  })

  test('sem linhas: não finaliza', () => {
    expect(cartSummary([])).toEqual({ count: 0, subtotalCents: 0, canCheckout: false })
  })
})

// O ícone do cabeçalho conta sem montar as linhas (`MiniCart`): a mesma conta do `cartSummary`.
describe('cartCount', () => {
  test('a contagem do `cartSummary`, sem montar as linhas (também a sem id, que não vira linha)', () => {
    const semId = { product: product({ id: 8 }), quantity: 9 }
    const cart = cartOf(
      item({ id: 'ok', quantity: 2 }),
      item({ id: 'over', product: product({ id: 4, inventory: 1 }), quantity: 3 }),
      item({ id: 'off', product: product({ id: 5, inventory: 0 }), quantity: 1 }),
      item({ id: 'id', product: 6, quantity: 4 }),
      semId,
    )
    expect(cartCount(cart)).toBe(cartSummary(toCartLines(cart)).count)
    expect(cartCount(cart)).toBe(10)
  })

  test('sem carrinho ou sem linhas: 0', () => {
    expect(cartCount(undefined)).toBe(0)
    expect(cartCount(cartOf())).toBe(0)
  })
})

/**
 * O carrinho como o provider pede (`cartFetchQuery`: profundidade 2 e
 * `populate`), lido do banco de teste: as opções chegam com `value`/`label` e o
 * tipo só como id; o rótulo e a ordem dos tipos vêm do produto.
 */
describe('cartFetchQuery no banco', () => {
  let payload: Payload
  const startedAt = new Date()
  const stamp = startedAt.getTime()
  const context = { disableRevalidate: true }
  const setPublicId = (cloudinaryPublicId: string | null) =>
    payload.db.updateOne({ collection: 'media', id: photo, data: { cloudinaryPublicId } })
  let cartId: number
  let optionIds: number[]
  let photo: number

  beforeAll(async () => {
    payload = await getPayload({ config })
    photo = await fakeMedia(payload, 'Foto das linhas do carrinho')
    // Só no banco: a linha lê o `cloudinaryPublicId` (o `afterAll` o tira antes da limpeza,
    // senão ela tentaria apagar o arquivo no Cloudinary).
    await setPublicId(`linhas-${stamp}`)
    const category = await payload.create({
      collection: 'categories',
      data: { title: `Velas linhas ${stamp}`, slug: `velas-linhas-${stamp}`, icon: 'candle' },
      context,
    })
    const type = async (label: string) =>
      payload.create({
        collection: 'variantTypes',
        data: { name: `${label.toLowerCase()}-linhas-${stamp}`, label },
        context,
      })
    const [color, size] = [await type('Cor'), await type('Tamanho')]
    const option = async (variantType: number, label: string) =>
      (
        await payload.create({
          collection: 'variantOptions',
          data: { variantType, label, value: label.toLowerCase() },
          context,
        })
      ).id
    const [white, big] = [await option(color.id, 'Branca'), await option(size.id, 'Grande')]
    optionIds = [white, big]
    const productId = (
      await payload.create({
        collection: 'products',
        data: {
          title: `Vela linhas ${stamp}`,
          slug: `vela-linhas-${stamp}`,
          gallery: [{ image: photo }],
          categories: [category.id],
          enableVariants: true,
          variantTypes: [color.id, size.id],
          inventory: 0,
          priceInBRLEnabled: true,
          priceInBRL: 2490,
          _status: 'published',
          ...shippingData(),
        },
        context,
      })
    ).id
    const variantId = (
      await payload.create({
        collection: 'variants',
        data: {
          product: productId,
          options: [big, white],
          inventory: 3,
          priceInBRLEnabled: true,
          priceInBRL: 1990,
          _status: 'published',
          ...shippingData(),
        },
        context,
      })
    ).id
    cartId = (
      await payload.create({
        collection: 'carts',
        data: { currency: 'BRL', items: [{ product: productId, variant: variantId, quantity: 2 }] },
        context,
      })
    ).id
  })

  afterAll(async () => {
    await setPublicId(null)
    await deleteDocsCreatedSince(startedAt)
  })

  test('as linhas saem completas, sem subir a profundidade', async () => {
    const cart = await payload.findByID({ collection: 'carts', id: cartId, ...cartFetchQuery })
    const [line] = toCartLines(cart)
    expect(line).toMatchObject({
      status: 'ok',
      title: `Vela linhas ${stamp}`,
      category: `Velas linhas ${stamp}`,
      categoryIcon: 'candle',
      variantLabel: 'Cor: Branca · Tamanho: Grande',
      href: `/produto/vela-linhas-${stamp}?variacao=branca_grande`,
      photo: { publicId: `linhas-${stamp}`, alt: 'Foto das linhas do carrinho' },
      unitCents: 1990,
      lineCents: 3980,
      max: 3,
    })
  })

  test('a opção na lixeira não trava a linha; apagadas todas, ela fica indisponível', async () => {
    // Com o acesso da cliente, como a loja lê: a opção na lixeira chega só como id.
    const user = await payload.create({
      collection: 'users',
      data: {
        email: `linhas-${stamp}@exemplo.com.br`,
        password: 'senha-de-teste',
        roles: ['customer'],
      },
    })
    await payload.update({ collection: 'carts', id: cartId, data: { customer: user.id } })
    const line = async () =>
      toCartLines(
        await payload.findByID({
          collection: 'carts',
          id: cartId,
          ...cartFetchQuery,
          overrideAccess: false,
          user,
        }),
      )[0]
    for (const id of optionIds) {
      await payload.update({
        collection: 'variantOptions',
        id,
        data: { deletedAt: new Date().toISOString() },
        context,
      })
    }
    expect((await line())!.status).toBe('ok')
    for (const id of optionIds) {
      await payload.delete({ collection: 'variantOptions', id, trash: true, context })
    }
    expect((await line())!.status).toBe('unavailable')
  })

  // Sem o `purchasedAt` no pedido, o navegador nunca sabe que o carrinho já foi comprado
  // (o GRAVE da revisão da rodada 11D). Fica por último: marca o carrinho do bloco.
  test('o carrinho não comprado chega sem `purchasedAt`; o comprado, com ele e com as linhas', async () => {
    const read = () => payload.findByID({ collection: 'carts', id: cartId, ...cartFetchQuery })
    expect((await read()).purchasedAt ?? null).toBeNull()

    const purchasedAt = '2026-12-01T14:59:00.000Z'
    await payload.db.updateOne({ collection: 'carts', id: cartId, data: { purchasedAt } })
    const bought = await read()
    expect(new Date(bought.purchasedAt!).toISOString()).toBe(purchasedAt)
    expect(toCartLines(bought)).toHaveLength(1)
  })
})
