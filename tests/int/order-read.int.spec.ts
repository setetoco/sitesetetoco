// @vitest-environment node
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { ORDER_CODE_PATTERN } from '@/lib/orderCode'
import { getMyOrder, listMyOrders, ORDERS_PER_PAGE } from '@/lib/order/read'
import { orderRefOf, parseOrderRef } from '@/lib/order/ref'
import { saoPauloDayKey } from '@/lib/locale'
import { addBusinessDays } from '@/lib/shipping/deliveryDate'
import type { Order, User } from '@/payload-types'
import config from '@/payload.config'

import { storedCheckoutData } from '../helpers/checkoutData'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'
import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * Leitura segura dos pedidos da cliente (parte 5 do checkout, passo 6): uma função do servidor
 * para Meus pedidos e a tela do pedido (a desistência: order-withdrawal.int.spec.ts). Filtra
 * sempre pela conta, lê só o que a tela usa e devolve dado pronto: a situação já resolvida,
 * nunca as marcas internas, o CPF, o telefone, o e-mail nem a chave antiga. Pedido de outra conta = o mesmo `null` (404) de um que
 * não existe. Erro do banco sobe (a tela mostra erro, não "sem pedidos": P-1142, P-1315).
 */
let payload: Payload
const startedAt = new Date()
let ana: User
let bia: User
let semPedidos: User

const user = (name: string) =>
  payload.create({
    collection: 'users',
    data: {
      email: `${name}-${Date.now()}-${Math.random()}@exemplo.com.br`,
      password: 'senha-de-teste-longa',
      roles: ['customer'],
    },
    // Num banco sem contas, a 1ª viraria admin.
    context: { publicSignup: true },
  })

/** Uma tentativa paga, como a liquidação a deixa (a forma e as parcelas vêm dela). */
const paidAttempt = (owner: User, mercadopago: Record<string, unknown>) =>
  payload.create({
    collection: 'transactions',
    data: {
      customer: owner.id,
      amount: 11850,
      currency: 'BRL',
      paymentMethod: 'mercadopago',
      status: 'succeeded',
      mercadopago,
    },
  })

/** Pedido pago no Pix: 2 velas de R$ 50,00 (uma variação), SEDEX R$ 23,50, 5% só nos itens. */
async function pixOrder(owner: User, extra: Partial<Order> = {}) {
  const tx = await paidAttempt(owner, {
    paymentId: `PAY-${Math.random()}`,
    paymentMethodId: 'pix',
    paidAmount: 11850,
  })
  const order = await payload.create({
    collection: 'orders',
    data: {
      customer: owner.id,
      customerEmail: owner.email,
      amount: 11850,
      currency: 'BRL',
      status: 'processing',
      transactions: [tx.id],
      items: [
        {
          quantity: 2,
          title: 'Vela de sete dias',
          variantTitle: 'Cor: Branca',
          unitPrice: 5000,
        },
      ],
      ...storedCheckoutData(),
      ...extra,
    },
  })
  await payload.update({ collection: 'transactions', id: tx.id, data: { order: order.id } })
  return order
}

/** Um erro como o do drizzle: a mensagem repete a consulta e os parâmetros; o código do Postgres na `cause`. */
const dbError = () =>
  Object.assign(
    new Error(
      'Failed query: select … where "customer_id" = $1\nparams: ana@exemplo.com.br,K7P-2Q9M',
    ),
    { name: 'DrizzleQueryError', cause: Object.assign(new Error('falhou'), { code: '57P01' }) },
  )

/** O erro sobe limpo: a mensagem fixa, o nome e o código do original, sem `cause` nem parâmetro. */
function expectClean(error: unknown, message: string) {
  expect(error).toBeInstanceOf(Error)
  const clean = error as Error & Record<string, unknown>
  expect(clean.message).toBe(message)
  expect(clean.name).toBe('CleanError')
  expect(clean.originalName).toBe('DrizzleQueryError')
  expect(clean.code).toBe('57P01')
  expect(clean.cause).toBeUndefined()
  expect(JSON.stringify({ ...clean, message: clean.message, stack: clean.stack })).not.toMatch(
    /exemplo|K7P|params|customer_id/,
  )
}

beforeAll(async () => {
  payload = await getPayload({ config })
  ana = await user('ana')
  bia = await user('bia')
  semPedidos = await user('sem-pedidos')
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('endereço do pedido (ref)', () => {
  test('o código do pedido, em maiúsculas ou minúsculas; o id só como número inteiro válido', () => {
    expect(parseOrderRef('K7P-2Q9M')).toEqual({ code: 'K7P-2Q9M' })
    expect(parseOrderRef('k7p-2q9m')).toEqual({ code: 'K7P-2Q9M' })
    expect(parseOrderRef('42')).toEqual({ id: 42 })
    expect(parseOrderRef(' 42 ')).toEqual({ id: 42 })
    expect(parseOrderRef(' K7P-2Q9M ')).toEqual({ code: 'K7P-2Q9M' })
    expect(parseOrderRef('2147483647')).toEqual({ id: 2_147_483_647 })
    for (const bad of [
      '',
      '0',
      '042',
      '-1',
      '1.5',
      '2147483648',
      '99999999999',
      'K7P2Q9M',
      'O0I-1LLL',
      "1' OR 1=1",
    ]) {
      expect(parseOrderRef(bad)).toBeNull()
    }
  })

  test('a cliente chama o pedido pelo código; sem código (pedido antigo), pelo id', () => {
    expect(orderRefOf({ id: 7, code: 'K7P-2Q9M' })).toBe('K7P-2Q9M')
    expect(orderRefOf({ id: 7, code: null })).toBe('7')
  })
})

describe('Meus pedidos: a lista da conta', () => {
  test('só os da conta, do mais novo para o mais antigo, 10 por página', async () => {
    const mine: Order[] = []
    for (let i = 0; i < ORDERS_PER_PAGE + 2; i++) mine.push(await pixOrder(ana))
    await pixOrder(bia)
    const newestFirst = [...mine].reverse().map((o) => o.code)

    const first = await listMyOrders(payload, ana.id, 1)
    expect(first).toMatchObject({ page: 1, totalPages: 2, total: ORDERS_PER_PAGE + 2 })
    expect(first.pedidos.map((p) => p.ref)).toEqual(newestFirst.slice(0, ORDERS_PER_PAGE))

    const second = await listMyOrders(payload, ana.id, 2)
    expect(second.pedidos.map((p) => p.ref)).toEqual(newestFirst.slice(ORDERS_PER_PAGE))

    // Página que não existe: lista vazia (a tela decide); página torta vale a 1ª.
    expect((await listMyOrders(payload, ana.id, 3)).pedidos).toEqual([])
    for (const page of [0, -1, 1.5, Number.NaN]) {
      expect((await listMyOrders(payload, ana.id, page)).page).toBe(1)
    }
  })

  test('o cartão do pedido traz só o pronto: código, data, total, quantos itens e a situação', async () => {
    const order = await pixOrder(semPedidos)
    const { pedidos } = await listMyOrders(payload, semPedidos.id)
    expect(pedidos).toEqual([
      {
        ref: order.code,
        createdAt: order.createdAt,
        totalCents: 11850,
        itemCount: 2,
        // O que foi comprado: o 1º item, pelo retrato (sem produto ligado, sem foto), e quantas
        // linhas a mais.
        firstItem: { title: 'Vela de sete dias', photo: null, categoryIcon: null },
        otherLines: 0,
        situation: { key: 'paid', label: 'Pagamento aprovado' },
      },
    ])
    expect(order.code).toMatch(ORDER_CODE_PATTERN)
  })

  test('o cartão diz o 1º item, com a foto do produto de agora, e quantas linhas a mais', async () => {
    const owner = await user('varios')
    const s = `${Date.now()}${Math.random()}`.replace('.', '')
    const media = await fakeMedia(payload, 'Guia de miçangas')
    await payload.db.updateOne({
      collection: 'media',
      where: { id: { equals: media } },
      data: { cloudinaryPublicId: `loja/lista-${s}` },
    })
    const product = await payload.create({
      collection: 'products',
      data: {
        title: `Guia lista ${s}`,
        slug: `guia-lista-${s}`,
        gallery: [{ image: media }],
        priceInBRLEnabled: true,
        priceInBRL: 3000,
        inventory: 10,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
    await pixOrder(owner, {
      items: [
        { product: product.id, quantity: 1, title: 'Guia de miçangas', unitPrice: 3000 },
        { quantity: 2, title: 'Vela de sete dias', unitPrice: 5000 },
        { quantity: 1, title: 'Pemba branca', unitPrice: 1000 },
      ],
    })
    const [card] = (await listMyOrders(payload, owner.id)).pedidos
    expect(card).toMatchObject({
      itemCount: 4,
      firstItem: {
        title: 'Guia de miçangas',
        photo: { publicId: `loja/lista-${s}`, alt: 'Guia de miçangas' },
        categoryIcon: null,
      },
      otherLines: 2,
    })
  })

  // A miniatura é decorativa: sem a leitura dos produtos, o cartão segue com o nome gravado (o
  // retrato do pedido) e sem a foto; a lista não vira tela de erro.
  test('a leitura das fotos falha → a lista segue, com o nome gravado e sem a foto', async () => {
    const owner = await user('sem-foto')
    const s = `${Date.now()}${Math.random()}`.replace('.', '')
    const media = await fakeMedia(payload, 'Vela de sete dias')
    const product = await payload.create({
      collection: 'products',
      data: {
        title: `Vela sem foto ${s}`,
        slug: `vela-sem-foto-${s}`,
        gallery: [{ image: media }],
        priceInBRLEnabled: true,
        priceInBRL: 5000,
        inventory: 10,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
    await pixOrder(owner, {
      items: [{ product: product.id, quantity: 1, title: 'Vela de sete dias', unitPrice: 5000 }],
    })
    const find = payload.find.bind(payload)
    const spy = vi
      .spyOn(payload, 'find')
      .mockImplementation(((args: Parameters<typeof find>[0]) =>
        args.collection === 'products' || args.collection === 'variants'
          ? Promise.reject(dbError())
          : find(args)) as typeof payload.find)
    const error = vi.spyOn(payload.logger, 'error').mockImplementation(() => {})
    try {
      const [card] = (await listMyOrders(payload, owner.id)).pedidos
      expect(card).toMatchObject({
        firstItem: { title: 'Vela de sete dias', photo: null, categoryIcon: null },
      })
      expect(error).toHaveBeenCalledOnce()
    } finally {
      spy.mockRestore()
      error.mockRestore()
    }
  })

  // A Minha conta mostra 3: lê só 3, com o total de todos (o "Ver todos os pedidos").
  test('com o tamanho da página: só esses pedidos, e o total de todos', async () => {
    const owner = await user('resumo')
    for (let i = 0; i < 5; i++) await pixOrder(owner)
    const spy = vi.spyOn(payload, 'find')
    try {
      const result = await listMyOrders(payload, owner.id, 1, 3)
      expect(result).toMatchObject({ page: 1, totalPages: 2, total: 5 })
      expect(result.pedidos).toHaveLength(3)
      const orders = spy.mock.calls.find(([args]) => args.collection === 'orders')
      expect(orders?.[0].limit).toBe(3)
      const transactions = spy.mock.calls.find(([args]) => args.collection === 'transactions')
      expect(transactions?.[0].limit).toBe(3)
    } finally {
      spy.mockRestore()
    }
  })

  // A mesma regra da tela do pedido e da Confirmação (D-0056): o total é o que ela pagou.
  test('cartão parcelado com juros: o total do cartão é o pago, com os juros', async () => {
    const owner = await user('juros')
    const tx = await paidAttempt(owner, {
      paymentId: `PAY-${Math.random()}`,
      paymentMethodId: 'master',
      installments: 6,
      paidAmount: 13790,
    })
    const order = await pixOrder(owner, { amount: 12350, transactions: [tx.id] })
    await payload.update({ collection: 'transactions', id: tx.id, data: { order: order.id } })
    // Tentativa de outro pedido não conta: o total fica o do pedido.
    const other = await paidAttempt(owner, {
      paymentId: `PAY-${Math.random()}`,
      paymentMethodId: 'master',
      paidAmount: 99999,
    })
    const orphan = await pixOrder(owner, { amount: 12350, transactions: [other.id] })
    const { pedidos } = await listMyOrders(payload, owner.id)
    expect(pedidos.map((p) => [p.ref, p.totalCents])).toEqual([
      [orphan.code, 12350],
      [order.code, 13790],
    ])
  })

  test('dois pedidos no mesmo instante: o mais novo (id maior) primeiro, sem repetir nem pular na página', async () => {
    const owner = await user('empate')
    const orders: Order[] = []
    for (let i = 0; i < ORDERS_PER_PAGE + 1; i++) orders.push(await pixOrder(owner))
    const same = '2026-12-01T12:00:00.000Z'
    for (const o of orders) {
      await payload.db.updateOne({
        collection: 'orders',
        where: { id: { equals: o.id } },
        data: { createdAt: same },
      })
    }
    const byIdDesc = [...orders].sort((a, b) => b.id - a.id).map((o) => o.code)
    const first = await listMyOrders(payload, owner.id, 1)
    const second = await listMyOrders(payload, owner.id, 2)
    expect([...first.pedidos, ...second.pedidos].map((p) => p.ref)).toEqual(byIdDesc)
  })

  test('conta sem pedidos: lista vazia, sem erro', async () => {
    const fresh = await user('nova')
    expect(await listMyOrders(payload, fresh.id)).toEqual({
      pedidos: [],
      page: 1,
      totalPages: 1,
      total: 0,
    })
  })

  test('pedido com marca: só a situação pronta (a contestação vence o problema interno), e a marca nunca sai', async () => {
    const owner = await user('marca')
    await pixOrder(owner)
    const marked = await pixOrder(owner)
    // A marca só o servidor grava (passo 1): aqui, direto no banco, como a liquidação.
    await payload.db.updateOne({
      collection: 'orders',
      where: { id: { equals: marked.id } },
      data: { stockIssue: 'pago sem estoque', paymentIssue: 'contestado' },
    })
    const { pedidos } = await listMyOrders(payload, owner.id)
    expect(pedidos[0]!.situation).toEqual({ key: 'chargedBack', label: 'Pagamento contestado' })
    const text = JSON.stringify(pedidos)
    expect(text).not.toMatch(/estoque|stockIssue|paymentIssue|accessToken|customer/)
  })

  test('erro do banco sobe: a tela mostra erro, nunca "sem pedidos" (P-1142)', async () => {
    const spy = vi.spyOn(payload, 'find').mockRejectedValueOnce(dbError())
    try {
      expectClean(
        await listMyOrders(payload, ana.id).catch((error: unknown) => error),
        'Meus pedidos: falha ao ler os pedidos da conta',
      )
    } finally {
      spy.mockRestore()
    }
  })
})

describe('o pedido da cliente', () => {
  test('pelo código: o retrato da compra, os valores, a entrega, o prazo e o pagamento', async () => {
    const order = await pixOrder(ana)
    const mine = await getMyOrder(payload, ana.id, order.code!)
    const { delivery, shipping } = storedCheckoutData()
    expect(mine).toEqual({
      ref: order.code,
      createdAt: order.createdAt,
      situation: {
        key: 'paid',
        label: 'Pagamento aprovado',
        canWithdraw: true,
        showContact: false,
      },
      desistencia: null,
      itens: [
        {
          title: 'Vela de sete dias',
          variante: 'Cor: Branca',
          quantity: 2,
          unitCents: 5000,
          lineCents: 10000,
          // Sem produto ligado: sem link nem foto (a linha mostra o nome gravado).
          href: null,
          photo: null,
          categoryIcon: null,
        },
      ],
      // A mesma regra da Confirmação (orderAmountsOf): 5% do Pix só nos itens.
      valores: { itensCents: 10000, freteCents: 2350, descontoCents: 500, totalCents: 11850 },
      totalCents: 11850,
      entrega: delivery,
      frete: {
        servico: shipping.service,
        prazo: {
          prazoMin: 2,
          prazoMax: 4,
          chegaAte: saoPauloDayKey(addBusinessDays(new Date(order.createdAt), 4)),
        },
      },
      pagamento: { forma: 'pix', parcelas: null, pagoCents: 11850 },
    })
    // Nada pessoal além da entrega que a cliente digitou: nem CPF, nem telefone, nem e-mail.
    const text = JSON.stringify(mine)
    expect(text).not.toContain(storedCheckoutData().contact.cpf)
    expect(text).not.toContain(storedCheckoutData().contact.phone)
    expect(text).not.toContain(ana.email)
    expect(text).not.toMatch(/stockIssue|paymentIssue|accessToken|"id"|customer/)
  })

  test('o item leva à página do produto de agora, na variação comprada, com a foto dela (P-1309, P-1310)', async () => {
    const s = `${Date.now()}${Math.random()}`.replace('.', '')
    const photo = await fakeMedia(payload)
    const cor = await payload.create({
      collection: 'variantTypes',
      data: { name: `cor-${s}`, label: 'Cor' },
      context: { disableRevalidate: true },
    })
    const branca = await payload.create({
      collection: 'variantOptions',
      data: { variantType: cor.id, label: 'Branca', value: 'Branca' },
      context: { disableRevalidate: true },
    })
    const product = await payload.create({
      collection: 'products',
      data: {
        title: 'Vela de sete dias',
        slug: `vela-pedido-${s}`,
        gallery: [{ image: photo }],
        enableVariants: true,
        variantTypes: [cor.id],
        priceInBRLEnabled: true,
        priceInBRL: 5000,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
    const variant = await payload.create({
      collection: 'variants',
      data: {
        product: product.id,
        options: [branca.id],
        inventory: 3,
        priceInBRLEnabled: true,
        priceInBRL: 5000,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
    const draft = await payload.create({
      collection: 'products',
      data: {
        title: 'Rascunho',
        slug: `rascunho-pedido-${s}`,
        priceInBRLEnabled: true,
        priceInBRL: 5000,
        inventory: 1,
        _status: 'draft',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
      draft: true,
    })
    const order = await pixOrder(ana, {
      items: [
        {
          product: product.id,
          variant: variant.id,
          quantity: 2,
          title: 'Vela de sete dias',
          variantTitle: 'Cor: Branca',
          unitPrice: 5000,
        },
        { product: draft.id, quantity: 1, title: 'Rascunho', unitPrice: 1000 },
      ],
    })
    // A foto no Cloudinary (só o id, direto no banco: sem rede); a limpeza a tira antes de apagar.
    const setPublicId = (cloudinaryPublicId: string | null) =>
      payload.db.updateOne({
        collection: 'media',
        where: { id: { equals: photo } },
        data: { cloudinaryPublicId },
      })
    await setPublicId(`loja/teste-${s}`)
    try {
      const mine = await getMyOrder(payload, ana.id, order.code!)
      expect(mine?.itens.map(({ href, photo }) => ({ href, photo }))).toEqual([
        {
          href: `/produto/${product.slug}?variacao=branca`,
          photo: { publicId: `loja/teste-${s}`, alt: 'Foto de teste' },
        },
        // Fora do ar: a vitrine não o mostra, e o pedido também não leva até ele.
        { href: null, photo: null },
      ])
    } finally {
      await setPublicId(null)
    }
  })

  test('o código em minúsculas abre o mesmo pedido', async () => {
    const order = await pixOrder(ana)
    expect((await getMyOrder(payload, ana.id, order.code!.toLowerCase()))?.ref).toBe(order.code)
  })

  // A tela do pedido sempre diz para quem é (docs/04-frontend/telas/pedidos.md, "Tela do pedido").
  test('sem quem recebe gravado: o nome de quem comprou', async () => {
    const { delivery } = storedCheckoutData()
    const order = await pixOrder(ana, { delivery: { ...delivery, recipient: null } })
    const mine = await getMyOrder(payload, ana.id, order.code!)
    expect(mine?.entrega?.recipient).toBe('Maria da Silva')
  })

  // O endereço sai campo a campo: um campo novo do pedido, mesmo sensível, não vai à tela sozinho.
  test('o endereço tem só os campos da tela, e a tentativa é lida só com o que a tela usa', async () => {
    const order = await pixOrder(ana)
    const spy = vi.spyOn(payload, 'findByID')
    try {
      const mine = await getMyOrder(payload, ana.id, order.code!)
      expect(Object.keys(mine!.entrega!).sort()).toEqual(
        [
          'city',
          'complement',
          'district',
          'number',
          'postalCode',
          'recipient',
          'reference',
          'state',
          'street',
        ].sort(),
      )
      const [args] = spy.mock.calls.find(([a]) => a.collection === 'transactions')!
      expect(args.select).toEqual({
        order: true,
        mercadopago: { paymentMethodId: true, installments: true, paidAmount: true },
      })
    } finally {
      spy.mockRestore()
    }
  })

  test('cartão: a forma e as parcelas vêm da tentativa', async () => {
    const tx = await paidAttempt(ana, {
      paymentId: `PAY-${Math.random()}`,
      paymentMethodId: 'master',
      installments: 3,
      paidAmount: 12350,
    })
    const order = await pixOrder(ana, { amount: 12350, transactions: [tx.id] })
    await payload.update({ collection: 'transactions', id: tx.id, data: { order: order.id } })
    const mine = await getMyOrder(payload, ana.id, order.code!)
    expect(mine?.pagamento).toEqual({ forma: 'card', parcelas: 3, pagoCents: 12350 })
    expect(mine?.valores?.descontoCents).toBe(0)
  })

  test('pedido de outra conta dá o mesmo null de um pedido que não existe (IDOR)', async () => {
    const hers = await pixOrder(bia)
    expect(await getMyOrder(payload, ana.id, hers.code!)).toBeNull()
    expect(await getMyOrder(payload, ana.id, 'ZZZ-ZZZZ')).toBeNull()
    // Nem pelo id dela, mesmo sem código (o caminho do id também filtra pela conta).
    await payload.db.updateOne({
      collection: 'orders',
      where: { id: { equals: hers.id } },
      data: { code: null },
    })
    expect(await getMyOrder(payload, ana.id, String(hers.id))).toBeNull()
    expect((await getMyOrder(payload, bia.id, String(hers.id)))?.ref).toBe(String(hers.id))
  })

  test('endereço torto dá null sem ir ao banco', async () => {
    const spy = vi.spyOn(payload, 'find')
    try {
      for (const ref of ['', 'abc', '2147483648', '../1', "1' OR 1=1"]) {
        expect(await getMyOrder(payload, ana.id, ref)).toBeNull()
      }
      expect(spy).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })

  test('pelo id, só o pedido sem código (anterior ao código); com código, o id não abre', async () => {
    const order = await pixOrder(ana)
    expect(await getMyOrder(payload, ana.id, String(order.id))).toBeNull()
    await payload.db.updateOne({
      collection: 'orders',
      where: { id: { equals: order.id } },
      data: { code: null },
    })
    expect((await getMyOrder(payload, ana.id, String(order.id)))?.ref).toBe(String(order.id))
  })

  test('pedido antigo, sem o retrato completo: mostra o que tem, sem valores calculados', async () => {
    const old = await payload.create({
      collection: 'orders',
      data: {
        customer: ana.id,
        amount: 990,
        currency: 'BRL',
        items: [{ quantity: 1, title: null, unitPrice: null }],
      },
    })
    expect(await getMyOrder(payload, ana.id, old.code!)).toMatchObject({
      itens: [
        {
          title: null,
          variante: null,
          quantity: 1,
          unitCents: null,
          lineCents: null,
        },
      ],
      valores: null,
      totalCents: 990,
      entrega: null,
      frete: { servico: null, prazo: null },
      pagamento: { forma: null, parcelas: null, pagoCents: null },
    })
  })

  test('situação pela regra única: o estorno total tira o botão (decisão 1)', async () => {
    const order = await pixOrder(ana)
    await payload.db.updateOne({
      collection: 'orders',
      where: { id: { equals: order.id } },
      data: { paymentIssue: 'estornado' },
    })
    expect((await getMyOrder(payload, ana.id, order.code!))?.situation).toEqual({
      key: 'refunded',
      label: 'Pagamento devolvido',
      canWithdraw: false,
      showContact: false,
    })
  })

  test('alerta de fraude não liberado: "em análise" na lista e no pedido, sem o botão (D-0115)', async () => {
    const order = await pixOrder(ana)
    await payload.db.updateOne({
      collection: 'orders',
      where: { id: { equals: order.id } },
      data: { fraudAlertAt: new Date().toISOString() },
    })
    const mine = await getMyOrder(payload, ana.id, order.code!)
    expect(mine?.situation).toMatchObject({ key: 'inReview', canWithdraw: false })
    const { pedidos } = await listMyOrders(payload, ana.id, 1, 50)
    expect(pedidos.find((p) => p.ref === order.code)?.situation.key).toBe('inReview')
    expect(JSON.stringify(mine)).not.toMatch(/fraud/i)
  })

  test('tentativa de outro pedido não entra: a forma vem só da tentativa deste pedido', async () => {
    const order = await pixOrder(ana)
    const otherOrder = await pixOrder(bia)
    // Um pedido apontando a tentativa de outro (dado torto): a forma não vaza.
    await payload.db.updateOne({
      collection: 'orders',
      where: { id: { equals: order.id } },
      data: {
        transactions: otherOrder.transactions!.map((t) => (typeof t === 'object' ? t.id : t)),
      },
    })
    expect((await getMyOrder(payload, ana.id, order.code!))?.pagamento).toEqual({
      forma: null,
      parcelas: null,
      pagoCents: null,
    })
  })

  test('erro do banco ao ler a tentativa também sobe (não vira "sem forma de pagamento")', async () => {
    const order = await pixOrder(ana)
    const spy = vi.spyOn(payload, 'findByID').mockRejectedValueOnce(dbError())
    try {
      expectClean(
        await getMyOrder(payload, ana.id, order.code!).catch((error: unknown) => error),
        'Meus pedidos: falha ao ler o pedido',
      )
    } finally {
      spy.mockRestore()
    }
  })

  test('a desistência pedida: a situação e a data e a hora gravadas (passo 9)', async () => {
    const order = await pixOrder(ana)
    await payload.db.updateOne({
      collection: 'orders',
      where: { id: { equals: order.id } },
      data: { withdrawalRequestedAt: '2026-12-15T14:32:00.000Z', withdrawalReason: 'outro' },
    })
    const mine = await getMyOrder(payload, ana.id, order.code!)
    expect(mine?.situation.key).toBe('withdrawalRequested')
    expect(mine?.desistencia).toEqual({ em: '2026-12-15T14:32:00.000Z' })
    expect(JSON.stringify(mine)).not.toMatch(/outro|withdrawalReason/)
    const { pedidos } = await listMyOrders(payload, ana.id)
    expect(pedidos.find((card) => card.ref === order.code)?.situation.key).toBe(
      'withdrawalRequested',
    )
  })

  test('erro do banco sobe: a tela mostra erro, nunca 404 (P-1315)', async () => {
    const spy = vi.spyOn(payload, 'find').mockRejectedValueOnce(dbError())
    try {
      expectClean(
        await getMyOrder(payload, ana.id, 'K7P-2Q9M').catch((error: unknown) => error),
        'Meus pedidos: falha ao ler o pedido',
      )
    } finally {
      spy.mockRestore()
    }
  })
})
