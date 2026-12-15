// @vitest-environment node
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { PAYMENT_ISSUES, STOCK_ISSUE } from '@/lib/orderIssue'
import type { Order, User } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * Marcas internas do pedido (parte 5 do checkout, passo 1): "pago sem estoque" ou "em dobro"
 * (`stockIssue`), estorno ou contestação (`paymentIssue`) e a desistência (`withdrawalRequestedAt`,
 * `withdrawalReason`; a cliente a vê pela leitura segura) são do dono. A cliente dona do pedido
 * nunca as recebe, por nenhum caminho da API; ninguém as grava pela API nem pelo painel, só o
 * servidor (Local API, `settle.ts`). Sem a regra de leitura, `GET /api/orders` entregava as duas
 * à cliente. A chave antiga `accessToken` (link do pedido de convidado) saiu de vez (P-1178).
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-de-teste-longa'
const INTERNAL = [
  'stockIssue',
  'paymentIssue',
  'withdrawalRequestedAt',
  'withdrawalReason',
] as const
const WITHDRAWN_AT = '2026-12-15T14:32:00.000Z'

let admin: User
let customer: User
let order: Order

const user = (role: 'admin' | 'customer') =>
  payload.create({
    collection: 'users',
    data: {
      email: `${role}-${Date.now()}-${Math.random()}@exemplo.com.br`,
      password: PASSWORD,
      roles: [role],
    },
  })

/** Chamada à API REST (`/api/...`) com o login de `email`, ou sem login. */
async function rest(path: string, email?: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  if (email) {
    const { token } = await payload.login({
      collection: 'users',
      data: { email, password: PASSWORD },
    })
    headers.set('Authorization', `JWT ${token}`)
  }
  const response = await handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api${path}`, { ...init, headers }),
  })
  return { status: response.status, text: await response.text() }
}

beforeAll(async () => {
  payload = await getPayload({ config })
  // O admin nasce antes: num banco vazio o primeiro usuário vira admin.
  admin = await user('admin')
  customer = await user('customer')
  // Como a liquidação grava: Local API, sem conferir acesso.
  order = await payload.create({
    collection: 'orders',
    data: {
      customer: customer.id,
      amount: 5000,
      currency: 'BRL',
      stockIssue: STOCK_ISSUE,
      paymentIssue: PAYMENT_ISSUES.chargedBack,
      withdrawalRequestedAt: WITHDRAWN_AT,
      withdrawalReason: 'comprei-errado',
    },
  })
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('marcas internas do pedido: só o admin lê; só o servidor grava', () => {
  test('o servidor grava as marcas (Local API)', () => {
    expect(order.stockIssue).toBe(STOCK_ISSUE)
    expect(order.paymentIssue).toBe(PAYMENT_ISSUES.chargedBack)
    expect(order.withdrawalRequestedAt).toBe(WITHDRAWN_AT)
  })

  test('a chave antiga do pedido (accessToken) não existe mais: nem no pedido, nem no filtro (P-1178)', async () => {
    const fields = payload.collections.orders.config.flattenedFields.map((field) => field.name)
    expect(fields).not.toContain('accessToken')
    expect(Object.keys(order)).not.toContain('accessToken')
    const asAdmin = await rest('/orders?depth=0&where[accessToken][exists]=true', admin.email)
    expect(asAdmin.status).toBe(400)
  })

  type Body = Record<string, unknown>
  const docsOf = (body: Body) => (body.docs as Body[]) ?? []
  const joined = (user: Body) => docsOf(user.orders as Body)
  test.each([
    ['o pedido por id', () => `/orders/${order.id}?depth=0`, (b: Body) => [b]],
    ['a lista', () => '/orders?depth=0', docsOf],
    // O maior depth que a cliente pode pedir (P-1137: acima de 2, 400).
    ['a lista com o depth mais alto', () => '/orders?depth=2', docsOf],
    [
      'a conta, com os pedidos dela (join)',
      () => `/users/${customer.id}?depth=2`,
      (b: Body) => joined(b),
    ],
    ['a conta logada (/me)', () => '/users/me?depth=2', (b: Body) => joined(b.user as Body)],
  ])('API REST, cliente dona: %s vem sem as marcas', async (_, path, ordersIn) => {
    const mine = await rest(path(), customer.email)
    expect(mine.status).toBe(200)
    // O pedido veio, inteiro (com o valor); as marcas e a chave, não.
    const found = ordersIn(JSON.parse(mine.text) as Body).find((o) => o.id === order.id)
    expect(found?.amount).toBe(5000)
    for (const value of [STOCK_ISSUE, PAYMENT_ISSUES.chargedBack, WITHDRAWN_AT, 'comprei-errado']) {
      expect(mine.text).not.toContain(value)
    }
    for (const field of INTERNAL) expect(mine.text).not.toContain(`"${field}"`)
  })

  test.each(INTERNAL)(
    'API REST, cliente dona: filtrar ou ordenar por %s é recusado (a marca não vaza pelo filtro)',
    async (field) => {
      for (const query of [`where[${field}][exists]=true`, `sort=${field}`]) {
        const mine = await rest(`/orders?depth=0&${query}`, customer.email)
        expect(mine.status, query).toBeGreaterThanOrEqual(400)
        expect(mine.status, query).toBeLessThan(500)
        expect(mine.text, query).not.toContain('"docs"')
      }
    },
  )

  test('Local API com overrideAccess: false → a cliente dona não recebe as marcas; o admin recebe', async () => {
    const read = (as: User) =>
      payload.findByID({
        collection: 'orders',
        id: order.id,
        depth: 0,
        overrideAccess: false,
        user: as,
      })
    const mine = await read(customer)
    for (const field of INTERNAL) expect(mine[field], field).toBeUndefined()
    const asAdmin = await read(admin)
    expect(asAdmin.stockIssue).toBe(STOCK_ISSUE)
    expect(asAdmin.paymentIssue).toBe(PAYMENT_ISSUES.chargedBack)
  })

  test('o admin salvando o pedido pela API (como o painel) não muda nem apaga as marcas', async () => {
    const saved = await rest(`/orders/${order.id}?depth=0`, admin.email, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stockIssue: null, paymentIssue: PAYMENT_ISSUES.refunded }),
    })
    expect(saved.status).toBe(200)
    const stored = await payload.findByID({ collection: 'orders', id: order.id, depth: 0 })
    expect(stored.stockIssue).toBe(STOCK_ISSUE)
    expect(stored.paymentIssue).toBe(PAYMENT_ISSUES.chargedBack)
  })

  test('o admin criando um pedido pela API não grava marca', async () => {
    const created = await rest('/orders?depth=0', admin.email, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: customer.id,
        amount: 100,
        currency: 'BRL',
        stockIssue: STOCK_ISSUE,
        paymentIssue: PAYMENT_ISSUES.refunded,
      }),
    })
    expect(created.status).toBe(201)
    const { doc } = JSON.parse(created.text) as { doc: Order }
    const stored = await payload.findByID({ collection: 'orders', id: doc.id, depth: 0 })
    expect(stored.stockIssue ?? null).toBeNull()
    expect(stored.paymentIssue ?? null).toBeNull()
  })
})
