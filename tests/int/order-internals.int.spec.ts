// @vitest-environment node
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { PAYMENT_ISSUES, STOCK_ISSUE } from '@/lib/orderIssue'
import type { Order, User } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * Marcas internas do pedido (parte 5 do checkout, passo 1): "pago sem estoque" ou "em dobro"
 * (`stockIssue`) e estorno ou contestação (`paymentIssue`) são do dono. A cliente dona do pedido
 * nunca as recebe, por nenhum caminho da API; ninguém as grava pela API nem pelo painel, só o
 * servidor (Local API, `settle.ts`). Sem a regra de leitura, `GET /api/orders` entregava as duas
 * (e a chave antiga `accessToken`) à cliente.
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-de-teste-longa'
const INTERNAL = ['stockIssue', 'paymentIssue', 'accessToken'] as const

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
    },
  })
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('marcas internas do pedido: só o admin lê; só o servidor grava', () => {
  test('o servidor grava as marcas (Local API)', () => {
    expect(order.stockIssue).toBe(STOCK_ISSUE)
    expect(order.paymentIssue).toBe(PAYMENT_ISSUES.chargedBack)
    expect(order.accessToken).toBeTruthy()
  })

  test.each([
    ['o pedido por id', () => `/orders/${order.id}?depth=0`],
    ['a lista', () => '/orders?depth=0'],
    ['a lista com depth alto', () => '/orders?depth=5'],
    ['a conta, com os pedidos dela (join)', () => `/users/${customer.id}?depth=2`],
    ['a conta logada (/me)', () => '/users/me?depth=2'],
  ])('API REST, cliente dona: %s vem sem as marcas', async (_, path) => {
    const mine = await rest(path(), customer.email)
    expect(mine.status).toBe(200)
    // O pedido veio (o valor dele está lá); as marcas e a chave, não.
    expect(mine.text).toContain('5000')
    for (const value of [STOCK_ISSUE, PAYMENT_ISSUES.chargedBack, order.accessToken!]) {
      expect(mine.text).not.toContain(value)
    }
    for (const field of INTERNAL) expect(mine.text).not.toContain(`"${field}"`)
  })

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
