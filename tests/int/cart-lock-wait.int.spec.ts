// @vitest-environment node
import { type PostgresAdapter, sql } from '@payloadcms/db-postgres'
import {
  commitTransaction,
  createLocalReq,
  getPayload,
  handleEndpoints,
  initTransaction,
  type Payload,
  type PayloadRequest,
} from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { lockCart, lockCartForClient } from '@/collections/Carts/lockCart'
import config from '@/payload.config'
import type { Cart, User } from '@/payload-types'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'
import { cookieToken } from '../helpers/session'

/**
 * A espera pela trava do carrinho tem prazo nas escritas do cliente (rotas de item, `PATCH`,
 * `DELETE` pela API). Antes, cada pedido esperava a linha travada sem prazo, segurando uma
 * conexão do banco: com a linha presa (a liquidação, a junção do login, outro pedido), uns
 * poucos pedidos ocupavam o pool inteiro e a loja toda parava (P-1728).
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-da-cliente-123'
const BUSY = 'Carrinho: altere um de cada vez.'
let customer: User
let token: string
let adminToken: string
let productId: number

const loginOf = async (email: string) => {
  const res = await handleEndpoints({
    config,
    request: new Request('http://localhost:3000/api/users/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: PASSWORD }),
    }),
  })
  return cookieToken(res)
}

beforeAll(async () => {
  payload = await getPayload({ config })
  const user = async (roles: User['roles']) => {
    const email = `trava-prazo-${Date.now()}-${Math.random()}@exemplo.com.br`
    const created = await payload.create({
      collection: 'users',
      data: { email, password: PASSWORD, roles },
    })
    return { created, email }
  }
  // O admin nasce antes da cliente.
  adminToken = await loginOf((await user(['admin'])).email)
  const { created, email } = await user(['customer'])
  customer = created
  token = await loginOf(email)
  productId = (
    await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image: await fakeMedia(payload) }],
        title: 'Vela do prazo da trava',
        slug: `trava-prazo-${Date.now()}`,
        _status: 'published',
        ...shippingData(),
        inventory: 500,
        priceInBRLEnabled: true,
        priceInBRL: 1000,
      },
    })
  ).id
})
afterAll(() => deleteDocsCreatedSince(startedAt))

const newCart = () =>
  payload.create({
    collection: 'carts',
    data: { customer: customer.id, items: [{ product: productId, quantity: 1 }], currency: 'BRL' },
  })
const read = (id: number) =>
  payload.db.findOne<Cart>({ collection: 'carts', where: { id: { equals: id } } })

/** Outra transação (a liquidação, a junção do login) com a linha do carrinho travada até `release`. */
async function holdCart(id: number) {
  const held = await createLocalReq({}, payload)
  await initTransaction(held)
  await lockCart(held, id)
  let done: Promise<void> | undefined
  return () => (done ??= commitTransaction(held))
}

/** Rejeita se `work` passar de `ms`: o pedido que espera a trava sem prazo nunca voltaria. */
const within = <T>(ms: number, work: Promise<T>) => {
  let timer: NodeJS.Timeout | undefined
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`passou de ${ms} ms`)), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

/** Pedidos parados esperando uma trava na tabela dos carrinhos (outra suíte no mesmo banco não conta). */
const waitingLocks = async () => {
  const { rows } = await (payload.db as unknown as PostgresAdapter).drizzle.execute(
    sql`select count(*)::int as n from pg_locks l join pg_stat_activity a on a.pid = l.pid where not l.granted and a.datname = current_database() and a.query ilike '%"carts"%'`,
  )
  return (rows[0] as { n: number }).n
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** O `POST /api/carts/:id/add-item` do plugin, direto no handler (sem o limite por IP da porta). */
const addItem = async (cartID: number) => {
  const endpoint = (payload.collections.carts.config.endpoints || []).find(
    (e) => e.path === '/:id/add-item' && e.method === 'post',
  )!
  const req: PayloadRequest = await createLocalReq({ user: customer }, payload)
  req.payloadAPI = 'REST'
  Object.assign(req, {
    routeParams: { id: String(cartID) },
    data: { item: { product: productId }, quantity: 1 },
  })
  return endpoint.handler(req)
}

const rest = (
  method: 'PATCH' | 'DELETE',
  path: number | string,
  body?: Record<string, unknown>,
  auth = token,
) =>
  handleEndpoints({
    config,
    request: new Request(
      `http://localhost:3000/api/${typeof path === 'number' ? `carts/${path}` : path}`,
      {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `JWT ${auth}` },
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
    ),
  })
const errorOf = async (res: Response) =>
  ((await res.json()) as { errors?: { message: string }[] }).errors?.[0]?.message

describe('carrinho travado por outra transação', () => {
  test('"Adicionar" → 409 "um de cada vez" logo, sem esperar a outra terminar', async () => {
    const cart = await newCart()
    const release = await holdCart(cart.id)
    try {
      // A rota de item espera a linha até 2 s (CART_LOCK_WAIT_MS.edit), não para sempre.
      const res = await within(5_000, addItem(cart.id))
      expect(res.status).toBe(409)
      expect(((await res.json()) as { message: string }).message).toBe(BUSY)
    } finally {
      await release()
    }
    expect((await read(cart.id))?.items?.map((i) => i.quantity)).toEqual([1])
  }, 30_000)

  test('`PATCH` → 409 "um de cada vez" logo; nada muda', async () => {
    const cart = await newCart()
    const release = await holdCart(cart.id)
    try {
      const res = await within(3_000, rest('PATCH', cart.id, { currency: 'BRL' }))
      expect(res.status).toBe(409)
      expect(await errorOf(res)).toBe(BUSY)
    } finally {
      await release()
    }
  }, 30_000)

  test('`DELETE` pela API → 409 "um de cada vez" logo; o carrinho continua', async () => {
    const cart = await newCart()
    const release = await holdCart(cart.id)
    try {
      const res = await within(3_000, rest('DELETE', cart.id))
      expect(res.status).toBe(409)
      expect(await errorOf(res)).toBe(BUSY)
    } finally {
      await release()
    }
    expect(await read(cart.id)).toBeTruthy()
  }, 30_000)

  test('a outra transação solta a linha logo → o "Adicionar" espera um pouco e passa', async () => {
    const cart = await newCart()
    const release = await holdCart(cart.id)
    const adding = addItem(cart.id)
    // Só solta depois de o pedido estar parado na trava: prova que ele esperou.
    await vi.waitFor(async () => expect(await waitingLocks()).toBeGreaterThan(0), {
      timeout: 15_000,
      interval: 20,
    })
    await release()
    expect((await adding).status).toBe(200)
    expect((await read(cart.id))?.items?.map((i) => i.quantity)).toEqual([2])
  }, 30_000)

  test('muitos "Adicionar" no carrinho travado não ocupam o banco da loja: outra consulta responde logo', async () => {
    const cart = await newCart()
    const release = await holdCart(cart.id)
    let adding: Promise<Response[]>
    try {
      adding = Promise.all(Array.from({ length: 30 }, () => addItem(cart.id)))
      // Se a consulta falhar, o teste para antes de esperar estes: a falha deles não escapa.
      adding.catch(() => undefined)
      // Tempo para os pedidos chegarem à trava (sem sinal: contar quem espera também pediria
      // uma conexão ao pool, a que está em jogo).
      await sleep(800)
      const started = Date.now()
      await within(
        5_000,
        payload.db.findOne({ collection: 'users', where: { id: { equals: customer.id } } }),
      )
      expect(Date.now() - started).toBeLessThan(1_500)
    } finally {
      await release()
    }
    const statuses = (await adding!).map((r) => r.status)
    expect(statuses.every((s) => s === 200 || s === 409)).toBe(true)
    const added = statuses.filter((s) => s === 200).length
    expect((await read(cart.id))?.items?.map((i) => i.quantity)).toEqual([1 + added])
  }, 60_000)

  test('muitos "Adicionar" no mesmo carrinho esperam a vez sem conexão do banco: só 1 por vez espera a linha', async () => {
    const cart = await newCart()
    const release = await holdCart(cart.id)
    let most = 0
    try {
      const adding = Promise.all(Array.from({ length: 30 }, () => addItem(cart.id)))
      adding.catch(() => undefined)
      // A 1ª da fila chega à trava; daí em diante, por 1,5 s, nunca mais de uma esperando.
      await vi.waitFor(async () => expect(await waitingLocks()).toBeGreaterThan(0), {
        timeout: 15_000,
        interval: 20,
      })
      most = 1
      const until = Date.now() + 1_500
      while (Date.now() < until) {
        most = Math.max(most, await waitingLocks())
        await sleep(20)
      }
      await release()
      expect((await adding).every((r) => r.status === 200 || r.status === 409)).toBe(true)
    } finally {
      await release()
    }
    expect(most).toBe(1)
  }, 60_000)

  test('muitos `PATCH` no carrinho travado não ocupam o banco da loja: outra consulta responde logo', async () => {
    const cart = await newCart()
    const release = await holdCart(cart.id)
    let patching: Promise<Response[]>
    try {
      patching = Promise.all(
        Array.from({ length: 40 }, () => rest('PATCH', cart.id, { currency: 'BRL' })),
      )
      patching.catch(() => undefined)
      await sleep(300)
      const started = Date.now()
      await within(
        5_000,
        payload.db.findOne({ collection: 'users', where: { id: { equals: customer.id } } }),
      )
      expect(Date.now() - started).toBeLessThan(1_500)
      // Todos responderam com a linha ainda travada: nenhum ficou esperando por ela.
      const statuses = (await within(5_000, patching)).map((r) => r.status)
      expect(statuses).toEqual(Array(40).fill(409))
    } finally {
      await release()
    }
  }, 60_000)

  test('apagar vários carrinhos de uma vez direto na API → 403, nada apagado (cada um esperaria a trava)', async () => {
    // A dona: o admin já é recusado antes, pela regra de acesso (D-0100).
    const cart = await newCart()
    const res = await rest('DELETE', `carts?where[id][equals]=${cart.id}`, undefined, token)
    expect(res.status).toBe(403)
    expect(await read(cart.id)).toBeTruthy()
  })

  test('apagar a conta com um carrinho dela travado → espera a trava e apaga (o prazo curto é só do `DELETE` do carrinho)', async () => {
    const email = `trava-prazo-conta-${Date.now()}@exemplo.com.br`
    const owner = await payload.create({
      collection: 'users',
      data: { email, password: PASSWORD, roles: ['customer'] },
    })
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: owner.id, items: [{ product: productId, quantity: 1 }], currency: 'BRL' },
    })
    const release = await holdCart(cart.id)
    const deleting = rest('DELETE', `users/${owner.id}`, undefined, adminToken)
    await vi.waitFor(async () => expect(await waitingLocks()).toBeGreaterThan(0), {
      timeout: 15_000,
      interval: 20,
    })
    await sleep(300)
    await release()
    expect((await deleting).status).toBe(200)
    expect(await read(cart.id)).toBeNull()
  }, 30_000)

  test('depois da trava, o prazo volta ao padrão no resto da transação', async () => {
    const cart = await newCart()
    const req = await createLocalReq({}, payload)
    await initTransaction(req)
    try {
      const session = (payload.db as unknown as PostgresAdapter).sessions?.[
        await req.transactionID!
      ]
      const setting = async () =>
        (
          (await session!.db.execute(sql`select current_setting('lock_timeout') as value`))
            .rows[0] as { value: string }
        ).value
      const before = await setting()
      expect(await lockCartForClient(req, cart.id, 'edit')).toBeTruthy()
      expect(await setting()).toBe(before)
    } finally {
      await commitTransaction(req)
    }
  })
})
