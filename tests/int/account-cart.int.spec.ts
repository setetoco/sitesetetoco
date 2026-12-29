// @vitest-environment node
import { randomBytes } from 'node:crypto'
import { format } from 'node:util'

import { type PostgresAdapter, sql } from '@payloadcms/db-postgres'
import { createLocalReq, getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { POST as cartRoute } from '@/app/(app)/conta/carrinho/route'
import { lockCart } from '@/collections/Carts/lockCart'
import { ACCOUNT_MESSAGES } from '@/lib/auth/accountRoute'
import { CART_MESSAGES } from '@/lib/cart/mergeGuestCart'
import config from '@/payload.config'
import type { Cart, Transaction } from '@/payload-types'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'
import { cookieToken } from '../helpers/session'

// O teto de produtos diferentes num carrinho, pequeno no teste (o resto da regra é o de verdade).
vi.mock('@/lib/cart/rules', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/cart/rules')>()),
  MAX_STOCK_IDS: 3,
}))

/**
 * Parte 3.4 do checkout: a junção do carrinho de convidado no login, pela rota da loja
 * (`POST /conta/carrinho`), numa transação, com os dois carrinhos travados (P-1305, P-1307,
 * P-1308, P-1717, P-1145). O endpoint `/:id/merge` do plugin sai.
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-da-cliente-123'
let n = 0
let media: number

beforeAll(async () => {
  payload = await getPayload({ config })
  await payload.create({
    collection: 'users',
    data: {
      email: `carrinho-admin-${Date.now()}@exemplo.com.br`,
      password: 'senha-do-admin-123456',
      roles: ['admin'],
    },
  })
  media = await fakeMedia(payload)
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => deleteDocsCreatedSince(startedAt))

const product = async (inventory = 10) =>
  (
    await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image: media }],
        title: `Vela ${++n}`,
        slug: `vela-juncao-${startedAt.getTime()}-${n}`,
        _status: 'published',
        ...shippingData(),
        inventory,
        priceInBRLEnabled: true,
        priceInBRL: 1500,
      },
    })
  ).id

async function customer(roles: ('admin' | 'customer')[] = ['customer']) {
  const email = `carrinho-${Date.now()}-${++n}@exemplo.com.br`
  const { id } = await payload.create({
    collection: 'users',
    data: { email, password: PASSWORD, roles },
  })
  const res = await handleEndpoints({
    config,
    request: new Request('http://localhost:3000/api/users/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: PASSWORD }),
    }),
  })
  const token = cookieToken(res)
  return { id, token }
}

type Line = { product: number; variant?: number; quantity: number }
const cart = (items: Line[], customer?: number) =>
  payload.create({
    collection: 'carts',
    data: { items, currency: 'BRL', ...(customer ? { customer } : {}) },
  })
/** O carrinho de convidado e o segredo dele (lido direto do banco). */
async function guestCart(items: Line[]) {
  const guest = await cart(items)
  const stored = await payload.db.findOne<Cart>({
    collection: 'carts',
    where: { id: { equals: guest.id } },
  })
  return { guest, secret: stored!.secret! }
}
const read = (id: number) =>
  payload.db.findOne<Cart>({ collection: 'carts', where: { id: { equals: id } } })
const linesOf = async (id: number) =>
  ((await read(id))?.items ?? []).map((item) => [
    typeof item.product === 'object' ? item.product?.id : item.product,
    item.quantity,
  ])

const join = (body: unknown, token?: string) =>
  cartRoute(
    new Request('http://localhost:3000/conta/carrinho', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `JWT ${token}` } : {}),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )

const attempt = (cartID: number, status: Transaction['status']) =>
  payload.create({
    collection: 'transactions',
    data: {
      customerEmail: 'cliente@exemplo.com.br',
      amount: 1500,
      currency: 'BRL',
      cart: cartID,
      items: [],
      paymentMethod: 'mercadopago',
      status,
      mercadopago: {
        paymentId: `${Date.now()}${++n}`,
        paymentMethodId: 'pix',
        reference: crypto.randomUUID(),
      },
    },
  })

describe('junção do carrinho no login (POST /conta/carrinho)', () => {
  // O `auth` do Payload engole a falha do banco e diz "sem conta" (P-1323): a tela leria a recusa
  // do login, e não a falha que deixa tentar de novo.
  test('o banco falha ao ler a conta: 503, nunca "sem login"', async () => {
    const { guest, secret } = await guestCart([{ product: await product(), quantity: 1 }])
    const { token } = await customer()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const down = () => Promise.reject(new Error('banco fora'))
    vi.spyOn(payload.db, 'find').mockImplementation(down)
    vi.spyOn(payload.db, 'findOne').mockImplementation(down)
    const res = await join({ cartID: guest.id, secret }, token)
    vi.restoreAllMocks()
    expect(res.status).toBe(503)
  })

  test('sem login: 401; corpo fora do formato: 400', async () => {
    const { guest, secret } = await guestCart([{ product: await product(), quantity: 1 }])
    expect((await join({ cartID: guest.id, secret })).status).toBe(401)
    const { token } = await customer()
    expect((await join({ cartID: 'abc', secret }, token)).status).toBe(400)
    expect((await join('não é json', token)).status).toBe(400)
    expect((await join({ cartID: guest.id }, token)).status).toBe(400)
    expect(await read(guest.id)).toMatchObject({ customer: null })
  })

  test('conta de admin (não compra): o mesmo 404, e o convidado fica como estava', async () => {
    const { guest, secret } = await guestCart([{ product: await product(), quantity: 1 }])
    const { token } = await customer(['admin'])
    expect((await join({ cartID: guest.id, secret }, token)).status).toBe(404)
    expect(await read(guest.id)).toMatchObject({ customer: null, secret })
  })

  test('conta sem carrinho aberto: o de convidado passa para a conta, e o segredo sai', async () => {
    const p = await product()
    const { id, token } = await customer()
    const { guest, secret } = await guestCart([{ product: p, quantity: 2 }])
    const res = await join({ cartID: String(guest.id), secret }, token)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, cartID: guest.id, adjusted: false })
    const moved = await read(guest.id)
    expect(moved?.customer).toBe(id)
    expect(moved?.secret).toBeNull()
    expect(await linesOf(guest.id)).toEqual([[p, 2]])
  })

  test('conta sem carrinho aberto e o convidado acima do estoque: passa já no estoque, e a resposta avisa', async () => {
    const p = await product(10)
    const { token } = await customer()
    const { guest, secret } = await guestCart([{ product: p, quantity: 5 }])
    await payload.update({ collection: 'products', id: p, data: { inventory: 2 } })
    const res = await join({ cartID: guest.id, secret }, token)
    expect(await res.json()).toEqual({ ok: true, cartID: guest.id, adjusted: true })
    expect(await linesOf(guest.id)).toEqual([[p, 2]])
  })

  test('conta com carrinho aberto: soma as linhas no mais novo, e o de convidado some', async () => {
    const [a, b] = [await product(), await product()]
    const { id, token } = await customer()
    const older = await cart([{ product: b, quantity: 1 }], id)
    const newest = await cart([{ product: a, quantity: 1 }], id)
    const { guest, secret } = await guestCart([
      { product: a, quantity: 2 },
      { product: b, quantity: 3 },
    ])
    const res = await join({ cartID: guest.id, secret }, token)
    expect(await res.json()).toEqual({ ok: true, cartID: newest.id, adjusted: false })
    expect(await linesOf(newest.id)).toEqual([
      [a, 3],
      [b, 3],
    ])
    expect((await read(newest.id))?.subtotal).toBe(6 * 1500)
    expect(await linesOf(older.id)).toEqual([[b, 1]])
    expect(await read(guest.id)).toBeNull()
  })

  test('acima do estoque: a soma para no estoque, e a resposta avisa; o que a conta já tinha fica', async () => {
    const [few, gone] = [await product(5), await product(10)]
    const { id, token } = await customer()
    const account = await cart(
      [
        { product: few, quantity: 4 },
        { product: gone, quantity: 3 },
      ],
      id,
    )
    // O estoque caiu depois que a conta pôs 3: o carrinho dela não é mexido.
    await payload.update({ collection: 'products', id: gone, data: { inventory: 2 } })
    const { guest, secret } = await guestCart([
      { product: few, quantity: 3 },
      { product: gone, quantity: 1 },
    ])
    const res = await join({ cartID: guest.id, secret }, token)
    expect(await res.json()).toEqual({ ok: true, cartID: account.id, adjusted: true })
    expect(await linesOf(account.id)).toEqual([
      [few, 5],
      [gone, 3],
    ])
  })

  test('produto fora de venda no convidado: não entra, e a resposta avisa', async () => {
    const [ok, off] = [await product(), await product()]
    const { id, token } = await customer()
    const account = await cart([{ product: ok, quantity: 1 }], id)
    const { guest, secret } = await guestCart([
      { product: off, quantity: 1 },
      { product: ok, quantity: 1 },
    ])
    // Saiu de venda (foi para a lixeira) depois que o convidado o pôs no carrinho.
    await payload.db.updateOne({
      collection: 'products',
      where: { id: { equals: off } },
      data: { deletedAt: new Date().toISOString() },
    })
    const res = await join({ cartID: guest.id, secret }, token)
    expect(await res.json()).toEqual({ ok: true, cartID: account.id, adjusted: true })
    expect(await linesOf(account.id)).toEqual([[ok, 2]])
  })

  test('teto de produtos diferentes: o que passa dele não entra, e a resposta avisa', async () => {
    const ids = [await product(), await product(), await product(), await product()]
    const { id, token } = await customer()
    const account = await cart(
      ids.slice(0, 2).map((p) => ({ product: p, quantity: 1 })),
      id,
    )
    const { guest, secret } = await guestCart(
      ids.slice(1).map((p) => ({ product: p, quantity: 1 })),
    )
    const res = await join({ cartID: guest.id, secret }, token)
    expect(await res.json()).toEqual({ ok: true, cartID: account.id, adjusted: true })
    expect(await linesOf(account.id)).toEqual([
      [ids[0], 1],
      [ids[1], 2],
      [ids[2], 1],
    ])
  })

  test('segredo errado, id que não existe, ou carrinho que já é de uma conta: o mesmo 404, nada muda', async () => {
    const p = await product()
    const { id, token } = await customer()
    const account = await cart([{ product: p, quantity: 1 }], id)
    const { guest, secret } = await guestCart([{ product: p, quantity: 2 }])
    const other = await customer()
    const owned = await cart([{ product: p, quantity: 1 }], other.id)
    // Carrinho que virou de uma conta com o segredo antigo ainda gravado (antes da P-1145).
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: owned.id } },
      data: { secret: `${secret}-antigo` },
    })
    const answers = [
      await join({ cartID: guest.id, secret: `${secret}x` }, token),
      await join({ cartID: 2_000_000_000, secret }, token),
      await join({ cartID: owned.id, secret: `${secret}-antigo` }, token),
    ]
    const bodies = await Promise.all(answers.map((res) => res.json()))
    expect(answers.map((res) => res.status)).toEqual([404, 404, 404])
    expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1)
    expect(bodies[0]).toEqual({ error: CART_MESSAGES.notFound })
    expect(await linesOf(account.id)).toEqual([[p, 1]])
    expect(await read(guest.id)).toMatchObject({ customer: null })
    expect((await read(owned.id))?.customer).toBe(other.id)
  })

  test.each([['pending'], ['processing'], ['failed'], ['succeeded']] as const)(
    'convidado com tentativa %s: 409, nada muda nos dois',
    async (status) => {
      const p = await product()
      const { id, token } = await customer()
      const account = await cart([{ product: p, quantity: 1 }], id)
      const { guest, secret } = await guestCart([{ product: p, quantity: 2 }])
      await attempt(guest.id, status)
      const res = await join({ cartID: guest.id, secret }, token)
      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: CART_MESSAGES.refused })
      expect(await linesOf(account.id)).toEqual([[p, 1]])
      expect(await linesOf(guest.id)).toEqual([[p, 2]])
      expect((await read(guest.id))?.customer).toBeNull()
    },
  )

  test('convidado já comprado: 409, nada muda; também sem carrinho na conta', async () => {
    const p = await product()
    const { token } = await customer()
    const { guest, secret } = await guestCart([{ product: p, quantity: 2 }])
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: guest.id } },
      data: { purchasedAt: new Date().toISOString() },
    })
    expect((await join({ cartID: guest.id, secret }, token)).status).toBe(409)
    expect((await read(guest.id))?.customer).toBeNull()
  })

  test('convidado com tentativas só encerradas: os itens entram, e ele fica vazio, com o histórico', async () => {
    const p = await product()
    const { id, token } = await customer()
    const account = await cart([{ product: p, quantity: 1 }], id)
    const { guest, secret } = await guestCart([{ product: p, quantity: 2 }])
    await attempt(guest.id, 'cancelled')
    await attempt(guest.id, 'expired')
    expect((await join({ cartID: guest.id, secret }, token)).status).toBe(200)
    expect(await linesOf(account.id)).toEqual([[p, 3]])
    expect(await linesOf(guest.id)).toEqual([])
    expect((await read(guest.id))?.subtotal).toBe(0)
  })

  test('o carrinho comprado da conta não conta: o de convidado passa para a conta', async () => {
    const p = await product()
    const { id, token } = await customer()
    const bought = await cart([{ product: p, quantity: 1 }], id)
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: bought.id } },
      data: { purchasedAt: new Date().toISOString() },
    })
    const { guest, secret } = await guestCart([{ product: p, quantity: 2 }])
    const res = await join({ cartID: guest.id, secret }, token)
    expect(await res.json()).toEqual({ ok: true, cartID: guest.id, adjusted: false })
    expect(await linesOf(bought.id)).toEqual([[p, 1]])
  })

  test('de novo (clique duplo): o 2º acha o convidado já juntado e responde 404, sem somar duas vezes', async () => {
    const p = await product()
    const { id, token } = await customer()
    const account = await cart([{ product: p, quantity: 1 }], id)
    const { guest, secret } = await guestCart([{ product: p, quantity: 2 }])
    const both = await Promise.all([
      join({ cartID: guest.id, secret }, token),
      join({ cartID: guest.id, secret }, token),
    ])
    expect(both.map((res) => res.status).sort()).toEqual([200, 404])
    expect(await linesOf(account.id)).toEqual([[p, 3]])
  })

  test('dois aparelhos entram juntos, a conta sem carrinho aberto: um carrinho só, com os dois', async () => {
    const [a, b] = [await product(), await product()]
    const { id, token } = await customer()
    const first = await guestCart([{ product: a, quantity: 1 }])
    const second = await guestCart([{ product: b, quantity: 2 }])
    const both = await Promise.all([
      join({ cartID: first.guest.id, secret: first.secret }, token),
      join({ cartID: second.guest.id, secret: second.secret }, token),
    ])
    expect(both.map((res) => res.status)).toEqual([200, 200])
    const open = await payload.find({
      collection: 'carts',
      where: { and: [{ customer: { equals: id } }, { purchasedAt: { exists: false } }] },
      depth: 0,
    })
    expect(open.totalDocs).toBe(1)
    expect((await linesOf(open.docs[0]!.id)).sort()).toEqual(
      [
        [a, 1],
        [b, 2],
      ].sort(),
    )
  })

  test('a liquidação compra o carrinho da conta durante a junção: sem travar uma à outra, e a junção vai para o carrinho da sobra', async () => {
    const [p, q] = [await product(), await product()]
    const { id, token } = await customer()
    const account = await cart([{ product: p, quantity: 1 }], id)
    const { guest, secret } = await guestCart([{ product: q, quantity: 1 }])
    // A liquidação (settle.ts): trava o carrinho da conta, marca comprado e abre a sobra, que
    // aponta para a conta (a chave estrangeira pede `for key share` na linha da conta).
    const req = await createLocalReq({}, payload)
    const tx = (await payload.db.beginTransaction())!
    req.transactionID = tx
    expect(await lockCart(req, account.id)).not.toBeNull()
    const joining = join({ cartID: guest.id, secret }, token)
    const db = (payload.db as unknown as PostgresAdapter).drizzle
    for (let i = 0; ; i++) {
      const { rows } = await db.execute(
        sql`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()`,
      )
      if ((rows[0] as { n: number }).n > 0) break
      if (i === 100) throw new Error('a junção não chegou a esperar a trava do carrinho')
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: account.id } },
      data: { purchasedAt: new Date().toISOString() },
      req,
    })
    const leftover = await payload.db.create({
      collection: 'carts',
      data: {
        customer: id,
        items: [{ id: randomBytes(12).toString('hex'), product: p, quantity: 1 }],
        currency: 'BRL',
      },
      req,
    })
    await payload.db.commitTransaction(tx)
    const res = await joining
    expect(await res.json()).toEqual({ ok: true, cartID: leftover.id, adjusted: false })
    const open = await payload.find({
      collection: 'carts',
      where: { and: [{ customer: { equals: id } }, { purchasedAt: { exists: false } }] },
      depth: 0,
    })
    expect(open.docs.map((doc) => doc.id)).toEqual([leftover.id])
    expect(await linesOf(leftover.id)).toEqual([
      [p, 1],
      [q, 1],
    ])
    expect(await read(guest.id)).toBeNull()
  })

  test('teto de produtos diferentes: o que não entra (sem estoque) não ocupa lugar', async () => {
    const ids = [await product(), await product(), await product(0), await product()]
    const { id, token } = await customer()
    const account = await cart(
      ids.slice(0, 2).map((p) => ({ product: p, quantity: 1 })),
      id,
    )
    const { guest, secret } = await guestCart(
      ids.slice(2).map((p) => ({ product: p, quantity: 1 })),
    )
    const res = await join({ cartID: guest.id, secret }, token)
    expect(await res.json()).toEqual({ ok: true, cartID: account.id, adjusted: true })
    expect(await linesOf(account.id)).toEqual([
      [ids[0], 1],
      [ids[1], 1],
      [ids[3], 1],
    ])
  })

  test('linha da conta que não vale (quantidade 0): sai, e a resposta avisa', async () => {
    const [p, q] = [await product(), await product()]
    const { id, token } = await customer()
    const account = await cart([{ product: p, quantity: 1 }], id)
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: account.id } },
      data: { items: [{ id: randomBytes(12).toString('hex'), product: p, quantity: 0 }] },
    })
    const { guest, secret } = await guestCart([{ product: q, quantity: 1 }])
    const res = await join({ cartID: guest.id, secret }, token)
    expect(await res.json()).toEqual({ ok: true, cartID: account.id, adjusted: true })
    expect(await linesOf(account.id)).toEqual([[q, 1]])
  })

  test('o PATCH com o segredo (o `onLogin` antigo do plugin) não passa o carrinho para a conta', async () => {
    const p = await product()
    const { token } = await customer()
    const { guest, secret } = await guestCart([{ product: p, quantity: 1 }])
    const me = await (
      await handleEndpoints({
        config,
        request: new Request('http://localhost:3000/api/users/me', {
          headers: { Authorization: `JWT ${token}` },
        }),
      })
    ).json()
    await handleEndpoints({
      config,
      request: new Request(`http://localhost:3000/api/carts/${guest.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `JWT ${token}`,
          'X-Cart-Secret': secret,
        },
        body: JSON.stringify({ customer: me.user.id, secret: null }),
      }),
    })
    expect((await read(guest.id))?.customer).toBeNull()
  })

  test('a variação gravada num produto que não é o dela: a certa do convidado entra na linha dela, nunca somada na errada', async () => {
    const stamp = `${startedAt.getTime()}-${++n}`
    const type = await payload.create({
      collection: 'variantTypes',
      data: { name: `cor-${stamp}`, label: 'Cor' },
    })
    const option = await payload.create({
      collection: 'variantOptions',
      data: { variantType: type.id, label: 'Azul', value: `azul-${stamp}` },
    })
    const guide = await product()
    await payload.update({
      collection: 'products',
      id: guide,
      data: { enableVariants: true, variantTypes: [type.id] },
      context: { disableRevalidate: true },
    })
    const { id: variant } = await payload.create({
      collection: 'variants',
      data: {
        product: guide,
        options: [option.id],
        inventory: 5,
        priceInBRLEnabled: true,
        priceInBRL: 1500,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
    const candle = await product()
    const { id, token } = await customer()
    const own = await cart([{ product: candle, variant, quantity: 1 }], id)
    const { guest, secret } = await guestCart([{ product: guide, variant, quantity: 1 }])
    const res = await join({ cartID: guest.id, secret }, token)
    expect(res.status).toBe(200)
    expect(await linesOf(own.id)).toEqual([
      [candle, 1],
      [guide, 1],
    ])
  })

  test('falha no meio: nada muda nos dois (uma transação só)', async () => {
    const p = await product()
    const { id, token } = await customer()
    const account = await cart([{ product: p, quantity: 1 }], id)
    const { guest, secret } = await guestCart([{ product: p, quantity: 2 }])
    vi.spyOn(payload, 'delete').mockRejectedValueOnce(new Error('banco fora'))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const res = await join({ cartID: guest.id, secret }, token)
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: ACCOUNT_MESSAGES.unavailable })
    expect(await linesOf(account.id)).toEqual([[p, 1]])
    expect(await linesOf(guest.id)).toEqual([[p, 2]])
  })

  test('o log da falha não leva o segredo', async () => {
    const p = await product()
    const { id, token } = await customer()
    await cart([{ product: p, quantity: 1 }], id)
    const { guest, secret } = await guestCart([{ product: p, quantity: 2 }])
    vi.spyOn(payload, 'delete').mockRejectedValueOnce(new Error(`falhou com ${secret}`))
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await join({ cartID: guest.id, secret }, token)
    expect(logged).toHaveBeenCalled()
    expect(logged.mock.calls.map((call) => format(...call)).join('\n')).not.toContain(secret)
  })

  test('o endpoint de junção do plugin (`POST /api/carts/:id/merge`) não existe mais', async () => {
    const p = await product()
    const { id, token } = await customer()
    const account = await cart([{ product: p, quantity: 1 }], id)
    const { guest, secret } = await guestCart([{ product: p, quantity: 2 }])
    const res = await handleEndpoints({
      config,
      request: new Request(`http://localhost:3000/api/carts/${account.id}/merge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `JWT ${token}` },
        body: JSON.stringify({ sourceCartID: guest.id, sourceSecret: secret }),
      }),
    })
    expect(res.status).toBe(404)
    expect(await linesOf(account.id)).toEqual([[p, 1]])
    expect(await read(guest.id)).not.toBeNull()
  })
})
