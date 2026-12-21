// @vitest-environment node
import { type PostgresAdapter, sql } from '@payloadcms/db-postgres'
import {
  commitTransaction,
  createLocalReq,
  getPayload,
  handleEndpoints,
  initTransaction,
  killTransaction,
  type Payload,
} from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { lockCart } from '@/collections/Carts/lockCart'
import config from '@/payload.config'
import type { Cart } from '@/payload-types'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * P-1133 (passo 2 da parte 5 do checkout): os itens do carrinho só mudam pelas 4 rotas do plugin
 * que travam a linha (`lockCartEdits`), e carrinho comprado não muda por nenhuma escrita da API
 * (`PATCH /api/carts/:id`), nem sem `items`. Antes, o `PATCH` padrão do Payload gravava `items`
 * num carrinho comprado e, numa corrida com a liquidação, regravava `purchasedAt` vazio (o valor
 * lido antes da compra): o carrinho pago voltava a ser aberto, com os itens já pagos.
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-da-cliente-123'
const PURCHASED = 'Este carrinho já foi comprado.'
let n = 0
const ids = {} as { vela: number; guia: number }
let admin: { id: number; token: string }

async function login(email: string, password: string) {
  const res = await handleEndpoints({
    config,
    request: new Request('http://localhost:3000/api/users/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }),
  })
  return ((await res.json()) as { token: string }).token
}

async function account(roles: ('admin' | 'customer')[] = ['customer']) {
  const email = `patch-carrinho-${Date.now()}-${++n}@exemplo.com.br`
  const { id } = await payload.create({
    collection: 'users',
    data: { email, password: PASSWORD, roles },
  })
  return { id, token: await login(email, PASSWORD) }
}

beforeAll(async () => {
  payload = await getPayload({ config })
  // O admin nasce antes: num banco vazio o primeiro usuário vira admin.
  admin = await account(['admin'])
  const image = await fakeMedia(payload)
  const product = async (title: string) =>
    (
      await payload.create({
        collection: 'products',
        data: {
          gallery: [{ image }],
          title,
          slug: `patch-carrinho-${Date.now()}-${++n}`,
          _status: 'published',
          ...shippingData(),
          inventory: 50,
          priceInBRLEnabled: true,
          priceInBRL: 1000,
        },
      })
    ).id
  ids.vela = await product('Vela do PATCH')
  ids.guia = await product('Guia do PATCH')
})
afterAll(() => deleteDocsCreatedSince(startedAt))

const read = (id: number) =>
  payload.db.findOne<Cart>({ collection: 'carts', where: { id: { equals: id } } })
/** As linhas do carrinho (produto e quantidade), na ordem. */
const lines = async (id: number) =>
  ((await read(id))?.items ?? []).map((i) => [
    typeof i.product === 'object' ? i.product?.id : i.product,
    i.quantity,
  ])

const ownedCart = async (customer: number) =>
  payload.create({
    collection: 'carts',
    data: { customer, items: [{ product: ids.vela, quantity: 1 }], currency: 'BRL' },
  })
async function guestCart() {
  const cart = await payload.create({
    collection: 'carts',
    data: { items: [{ product: ids.vela, quantity: 1 }], currency: 'BRL' },
  })
  return { cart, secret: (await read(cart.id))!.secret! }
}
const markPurchased = (id: number) =>
  payload.db.updateOne({
    collection: 'carts',
    where: { id: { equals: id } },
    data: { purchasedAt: new Date().toISOString() },
  })

type Who = { token: string } | { secret: string }
const headersOf = (who: Who) => ({
  'Content-Type': 'application/json',
  ...('token' in who ? { Authorization: `JWT ${who.token}` } : { 'X-Cart-Secret': who.secret }),
})

/** `PATCH /api/carts/:id` pela API REST de verdade. */
const patch = (id: number, who: Who, body: Record<string, unknown>) =>
  handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/carts/${id}`, {
      method: 'PATCH',
      headers: headersOf(who),
      body: JSON.stringify(body),
    }),
  })
/** Uma das rotas de item do plugin (`POST /api/carts/:id/<rota>`), como o provider chama. */
const route = (id: number, path: string, who: Who, body: Record<string, unknown>) =>
  handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/carts/${id}/${path}`, {
      method: 'POST',
      headers: headersOf(who),
      body: JSON.stringify('secret' in who ? { ...body, secret: who.secret } : body),
    }),
  })
const errorOf = async (res: Response) =>
  ((await res.json()) as { errors?: { message: string }[] }).errors?.[0]?.message

const twoItems = () => [
  { product: ids.vela, quantity: 1 },
  { product: ids.guia, quantity: 3 },
]

describe('PATCH /api/carts/:id não muda os itens', () => {
  test('dona logada → 403, nada muda', async () => {
    const owner = await account()
    const cart = await ownedCart(owner.id)
    const res = await patch(cart.id, owner, { items: twoItems() })
    expect(res.status).toBe(403)
    expect(await errorOf(res)).toBe('Os itens do carrinho só mudam pelas rotas do carrinho.')
    expect(await lines(cart.id)).toEqual([[ids.vela, 1]])
  })

  test('convidado com o segredo no cabeçalho → 403, nada muda', async () => {
    const { cart, secret } = await guestCart()
    const res = await patch(cart.id, { secret }, { items: twoItems() })
    expect(res.status).toBe(403)
    expect(await lines(cart.id)).toEqual([[ids.vela, 1]])
  })

  test('convidado esvaziando o carrinho (`items: []`) → 403, nada muda', async () => {
    const { cart, secret } = await guestCart()
    const res = await patch(cart.id, { secret }, { items: [] })
    expect(res.status).toBe(403)
    expect(await lines(cart.id)).toEqual([[ids.vela, 1]])
  })

  test('admin pela API (o painel) mudando a quantidade → 403, nada muda', async () => {
    const owner = await account()
    const cart = await ownedCart(owner.id)
    const res = await patch(cart.id, admin, { items: [{ product: ids.vela, quantity: 9 }] })
    expect(res.status).toBe(403)
    expect(await lines(cart.id)).toEqual([[ids.vela, 1]])
  })

  test('admin salvando pelo painel com os mesmos itens (o formulário manda tudo) → passa', async () => {
    const owner = await account()
    const other = await account()
    const cart = await ownedCart(owner.id)
    const saved = (await read(cart.id))!
    const res = await patch(cart.id, admin, {
      customer: other.id,
      items: saved.items!.map((i) => ({ id: i.id, product: i.product, quantity: i.quantity })),
    })
    expect(res.status).toBe(200)
    const now = (await read(cart.id))!
    expect(typeof now.customer === 'object' ? now.customer?.id : now.customer).toBe(other.id)
    expect(await lines(cart.id)).toEqual([[ids.vela, 1]])
  })

  test('várias de uma vez (`PATCH /api/carts?where=`), mesmo sem `items` → 403, nada muda', async () => {
    const owner = await account()
    const other = await account()
    const cart = await ownedCart(owner.id)
    const res = await handleEndpoints({
      config,
      request: new Request(`http://localhost:3000/api/carts?where[id][equals]=${cart.id}`, {
        method: 'PATCH',
        headers: headersOf(admin),
        body: JSON.stringify({ customer: other.id }),
      }),
    })
    expect(res.status).toBe(403)
    expect(await errorOf(res)).toBe('Carrinho: altere um de cada vez.')
    const now = (await read(cart.id))!
    expect(typeof now.customer === 'object' ? now.customer?.id : now.customer).toBe(owner.id)
  })

  test('a Local API do servidor (junção do login, seed) ainda grava os itens', async () => {
    const owner = await account()
    const cart = await ownedCart(owner.id)
    await payload.update({
      collection: 'carts',
      id: cart.id,
      data: { items: twoItems() },
      req: await createLocalReq({}, payload),
    })
    expect(await lines(cart.id)).toEqual([
      [ids.vela, 1],
      [ids.guia, 3],
    ])
  })
})

describe('as 4 rotas de item do plugin continuam valendo', () => {
  test('dona logada: adicionar, mudar a quantidade, tirar e limpar', async () => {
    const owner = await account()
    const cart = await ownedCart(owner.id)
    let res = await route(cart.id, 'add-item', owner, { item: { product: ids.guia }, quantity: 2 })
    expect(res.status).toBe(200)
    expect(await lines(cart.id)).toEqual([
      [ids.vela, 1],
      [ids.guia, 2],
    ])
    const [vela, guia] = (await read(cart.id))!.items!
    res = await route(cart.id, 'update-item', owner, { itemID: guia!.id, quantity: 4 })
    expect(res.status).toBe(200)
    expect(await lines(cart.id)).toEqual([
      [ids.vela, 1],
      [ids.guia, 4],
    ])
    res = await route(cart.id, 'remove-item', owner, { itemID: vela!.id })
    expect(res.status).toBe(200)
    expect(await lines(cart.id)).toEqual([[ids.guia, 4]])
    res = await route(cart.id, 'clear', owner, {})
    expect(res.status).toBe(200)
    expect(await lines(cart.id)).toEqual([])
  })

  test('convidado com o segredo (no corpo, como o provider manda): adicionar', async () => {
    const { cart, secret } = await guestCart()
    const res = await route(cart.id, 'add-item', { secret }, { item: { product: ids.guia } })
    expect(res.status).toBe(200)
    expect(await lines(cart.id)).toEqual([
      [ids.vela, 1],
      [ids.guia, 1],
    ])
  })
})

/** Pedido com o id do carrinho escrito como o cliente quiser (`+12`, `012`, `1e20`). */
const raw = (method: 'PATCH' | 'POST', path: string, who: Who, body: Record<string, unknown>) =>
  handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/carts/${path}`, {
      method,
      headers: headersOf(who),
      body: JSON.stringify(body),
    }),
  })

describe('id do carrinho fora do formato do banco (P-1729)', () => {
  // O plugin achava o carrinho por "+12" ou "012" (o banco converte), mas a trava só via só
  // dígitos: a rota de item passava sem a trava e podia regravar a compra (P-1133).
  test.each([
    ['+', (id: number) => `+${id}`],
    ['zero à esquerda', (id: number) => `0${id}`],
  ])('rota de item com %s → 404, nada muda', async (_, write) => {
    const owner = await account()
    const cart = await ownedCart(owner.id)
    const [vela] = (await read(cart.id))!.items!
    const before = (await read(cart.id))!.updatedAt
    const res = await raw('POST', `${write(cart.id)}/update-item`, owner, {
      itemID: vela!.id,
      quantity: 1,
    })
    expect(res.status).toBe(404)
    expect(await lines(cart.id)).toEqual([[ids.vela, 1]])
    expect((await read(cart.id))!.updatedAt).toBe(before)
  })

  test.each([['1e20'], ['1.5']])('`PATCH /api/carts/%s` → 404, sem erro do banco', async (id) => {
    const owner = await account()
    const res = await raw('PATCH', id, owner, { currency: 'BRL' })
    expect(res.status).toBe(404)
  })
})

describe('carrinho comprado não muda pela API, nem sem `items`', () => {
  test.each([
    ['dona logada', 'owner'],
    ['admin', 'admin'],
  ] as const)('%s, sem `items` → 409 "já comprado", nada muda', async (_, as) => {
    const owner = await account()
    const other = await account()
    const cart = await ownedCart(owner.id)
    await markPurchased(cart.id)
    const before = (await read(cart.id))!
    const res = await patch(cart.id, as === 'owner' ? owner : admin, {
      customer: other.id,
      purchasedAt: null,
    })
    expect(res.status).toBe(409)
    expect(await errorOf(res)).toBe(PURCHASED)
    const now = (await read(cart.id))!
    expect(now.purchasedAt).toBe(before.purchasedAt)
    expect(typeof now.customer === 'object' ? now.customer?.id : now.customer).toBe(owner.id)
  })

  test('convidado com o segredo (o `onLogin` do plugin: `customer` e `secret`) → 409, nada muda', async () => {
    const { cart, secret } = await guestCart()
    const owner = await account()
    await markPurchased(cart.id)
    const res = await handleEndpoints({
      config,
      request: new Request(`http://localhost:3000/api/carts/${cart.id}`, {
        method: 'PATCH',
        headers: { ...headersOf({ secret }), Authorization: `JWT ${owner.token}` },
        body: JSON.stringify({ customer: owner.id, secret: null }),
      }),
    })
    expect(res.status).toBe(409)
    const now = (await read(cart.id))!
    expect(now.purchasedAt).toBeTruthy()
    expect(now.secret).toBe(secret)
    expect(now.customer).toBeNull()
  })

  test('carrinho aberto, sem `items` (o `onLogin` do plugin) → passa como antes: a conta não vira dona', async () => {
    const { cart, secret } = await guestCart()
    const owner = await account()
    const res = await handleEndpoints({
      config,
      request: new Request(`http://localhost:3000/api/carts/${cart.id}`, {
        method: 'PATCH',
        headers: { ...headersOf({ secret }), Authorization: `JWT ${owner.token}` },
        body: JSON.stringify({ customer: owner.id, secret: null }),
      }),
    })
    expect(res.status).toBe(200)
    expect((await read(cart.id))!.customer).toBeNull()
    expect(await lines(cart.id)).toEqual([[ids.vela, 1]])
  })

  test('quem não é dono não espera a linha travada: responde logo', async () => {
    const owner = await account()
    const stranger = await account()
    const cart = await ownedCart(owner.id)
    const held = await createLocalReq({}, payload)
    await initTransaction(held)
    let status: number | undefined
    try {
      await lockCart(held, cart.id)
      void patch(cart.id, stranger, {}).then((res) => (status = res.status))
      await vi.waitFor(() => expect(status).toBeDefined(), { timeout: 5_000, interval: 20 })
    } finally {
      await commitTransaction(held)
    }
    expect(status).toBe(403)
  }, 30_000)
})

/** Bloqueios esperando neste banco: o 2º lado chegou à trava e está parado nela. */
/** Pedidos que esperam uma trava, só os que mexem na tabela dos carrinhos (outra suíte no mesmo banco não conta). */
const waitingLocks = async () => {
  const { rows } = await (payload.db as unknown as PostgresAdapter).drizzle.execute(
    sql`select count(*)::int as n from pg_locks l join pg_stat_activity a on a.pid = l.pid where not l.granted and a.datname = current_database() and a.query ilike '%"carts"%'`,
  )
  return (rows[0] as { n: number }).n
}

/**
 * O lado da liquidação (`settleCart`): a linha travada e a compra gravada antes do commit,
 * enquanto `write` chega. `waits`: a escrita espera a trava (rota de item) e só responde depois do
 * commit; senão (o `PATCH`, P-1728) ela responde com a linha ainda travada. Devolve a resposta.
 */
async function raceWithPurchase(cartID: number, write: () => Promise<Response>, waits = true) {
  const settle = await createLocalReq({}, payload)
  await initTransaction(settle)
  let writing: Promise<Response>
  try {
    await lockCart(settle, cartID)
    writing = write()
    if (waits) {
      await vi.waitFor(async () => expect(await waitingLocks()).toBeGreaterThan(0), {
        timeout: 15_000,
        interval: 20,
      })
    } else {
      await writing
    }
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: cartID } },
      data: { purchasedAt: new Date().toISOString() },
      req: settle,
    })
    await commitTransaction(settle)
  } catch (error) {
    await killTransaction(settle)
    throw error
  }
  return writing!
}

describe('PATCH × liquidação ao mesmo tempo', () => {
  test('PATCH da dona sem `items` chega durante a compra → recusado na hora ("um de cada vez"); o carrinho fica comprado', async () => {
    const owner = await account()
    const cart = await ownedCart(owner.id)
    const res = await raceWithPurchase(
      cart.id,
      () => patch(cart.id, owner, { currency: 'BRL' }),
      false,
    )
    expect(res.status).toBe(409)
    expect(await errorOf(res)).toBe('Carrinho: altere um de cada vez.')
    expect((await read(cart.id))!.purchasedAt).toBeTruthy()
    expect(await lines(cart.id)).toEqual([[ids.vela, 1]])
  }, 30_000)

  test('PATCH do convidado com `items` durante a compra → recusado na hora ("um de cada vez"); nenhum item gravado depois da compra', async () => {
    const { cart, secret } = await guestCart()
    const res = await raceWithPurchase(
      cart.id,
      () => patch(cart.id, { secret }, { items: twoItems() }),
      false,
    )
    // 409 da trava, não 403: a trava vem antes de o Payload ler o carrinho.
    expect(res.status).toBe(409)
    expect(await errorOf(res)).toBe('Carrinho: altere um de cada vez.')
    expect((await read(cart.id))!.purchasedAt).toBeTruthy()
    expect(await lines(cart.id)).toEqual([[ids.vela, 1]])
  }, 30_000)

  test('"Adicionar" (rota de item) durante a compra → espera e é recusado; nenhum item gravado depois da compra', async () => {
    const owner = await account()
    const cart = await ownedCart(owner.id)
    const res = await raceWithPurchase(cart.id, () =>
      route(cart.id, 'add-item', owner, { item: { product: ids.guia }, quantity: 1 }),
    )
    expect(res.status).toBe(409)
    expect((await read(cart.id))!.purchasedAt).toBeTruthy()
    expect(await lines(cart.id)).toEqual([[ids.vela, 1]])
  }, 30_000)
})
