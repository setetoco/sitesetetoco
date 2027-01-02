// @vitest-environment node
import { getPayload, handleEndpoints, type Field, type Payload, type PayloadRequest } from 'payload'
import { mergeListSearchAndWhere } from 'payload/shared'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import type { Order, Transaction, User } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { sessionToken } from '../helpers/session'

/**
 * Painel (parte 5 do checkout, passo 11): o histórico do pagamento (`paymentEvents`, P-1130)
 * aparece dentro da tentativa, mais novo primeiro, só para o admin. A cliente não o recebe por
 * nenhum caminho da API: nem pela tentativa (`/api/transactions`), nem direto
 * (`/api/paymentEvents`), nem pelo pedido dela. Nos pedidos, a coluna é a cliente (`customer`):
 * a compra é sempre com conta, e o `customerEmail` fica vazio (`settle.ts`). O código que a
 * cliente vê (`code`) é coluna e é por ele que a busca da lista acha o pedido.
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-de-teste-longa'

let admin: User
let customer: User
let attempt: Transaction
let other: Transaction
let order: Order

const user = (role: 'admin' | 'customer') =>
  payload.create({
    collection: 'users',
    data: {
      email: `${role}-hist-${Date.now()}-${Math.random()}@exemplo.com.br`,
      password: PASSWORD,
      roles: [role],
    },
  })

/** Chamada à API REST (`/api/...`) com o login de `email`. */
async function rest(path: string, email: string) {
  const token = await sessionToken(payload, { email, password: PASSWORD })
  const response = await handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api${path}`, {
      headers: { Authorization: `JWT ${token}` },
    }),
  })
  return { status: response.status, text: await response.text() }
}

/** Os ids dos eventos da tentativa, do mais novo ao mais velho, lidos direto na coleção. */
async function eventIDs(txID: number) {
  const { docs } = await payload.find({
    collection: 'paymentEvents',
    depth: 0,
    pagination: false,
    sort: ['-createdAt', '-id'],
    where: { transaction: { equals: txID } },
  })
  return docs.map((d) => d.id)
}

/** Os ids que a junção `history` trouxe na tentativa. */
const joinedIDs = (tx: Transaction) =>
  (tx.history?.docs ?? []).map((d) => (typeof d === 'object' ? d.id : d))

const attemptData = (owner: User) => ({
  customer: owner.id,
  amount: 5000,
  currency: 'BRL' as const,
  paymentMethod: 'mercadopago' as const,
  status: 'pending' as const,
})

beforeAll(async () => {
  payload = await getPayload({ config })
  // O admin nasce antes da cliente.
  admin = await user('admin')
  customer = await user('customer')
  // Criar e mudar a tentativa grava um evento cada (src/payments/mercadopago/history.ts).
  attempt = await payload.create({ collection: 'transactions', data: attemptData(customer) })
  await payload.update({
    collection: 'transactions',
    id: attempt.id,
    data: { status: 'failed', mercadopago: { statusDetail: 'cc_rejected_other_reason' } },
  })
  other = await payload.create({ collection: 'transactions', data: attemptData(customer) })
  // O pedido da cliente aponta a tentativa (campo do plugin só do admin).
  order = await payload.create({
    collection: 'orders',
    data: {
      customer: customer.id,
      amount: 5000,
      currency: 'BRL',
      transactions: [attempt.id],
    },
  })
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('histórico do pagamento dentro da tentativa (P-1130)', () => {
  const historyField = async () => {
    const transactions = (await config).collections.find((c) => c.slug === 'transactions')!
    return transactions.fields.find((f) => 'name' in f && f.name === 'history') as
      (Field & { type: 'join' } & Record<string, unknown>) | undefined
  }

  test('a tentativa tem a junção `history` para `paymentEvents` pelo campo da tentativa, mais novo primeiro, só leitura e em pt-BR', async () => {
    const field = await historyField()
    expect(field).toMatchObject({
      type: 'join',
      collection: 'paymentEvents',
      on: 'transaction',
      label: 'Histórico do pagamento',
      defaultSort: ['-createdAt', '-id'],
      admin: {
        allowCreate: false,
        defaultColumns: ['createdAt', 'source', 'status', 'mpStatus', 'statusDetail'],
      },
    })
    // Cada coluna é um campo de verdade do evento.
    const events = (await config).collections.find((c) => c.slug === 'paymentEvents')!
    const names = new Set(['createdAt', ...events.fields.map((f) => ('name' in f ? f.name : ''))])
    for (const column of (field!.admin as { defaultColumns: string[] }).defaultColumns) {
      expect(names.has(column), column).toBe(true)
    }
  })

  test('a regra de leitura do campo: só o admin', async () => {
    const read = ((await historyField())!.access as { read: (a: unknown) => boolean }).read
    const as = (u: User) => read({ req: { user: { ...u, collection: 'users' } } as PayloadRequest })
    expect(as(admin)).toBe(true)
    expect(as(customer)).toBe(false)
  })

  test('o admin (Local API com acesso) recebe os eventos da tentativa, mais novo primeiro, e só os dela', async () => {
    const expected = await eventIDs(attempt.id)
    expect(expected.length).toBeGreaterThanOrEqual(2)
    const read = await payload.findByID({
      collection: 'transactions',
      id: attempt.id,
      depth: 0,
      overrideAccess: false,
      user: admin,
    })
    expect(joinedIDs(read)).toEqual(expected)
    const otherIDs = await eventIDs(other.id)
    expect(joinedIDs(read).some((id) => otherIDs.includes(id))).toBe(false)
  })

  test('o admin pela API REST recebe a tentativa com o histórico', async () => {
    const res = await rest(`/transactions/${attempt.id}?depth=1`, admin.email)
    expect(res.status).toBe(200)
    const body = JSON.parse(res.text) as Transaction
    expect(joinedIDs(body)).toEqual(await eventIDs(attempt.id))
    expect(res.text).toContain('cc_rejected_other_reason')
  })

  test.each([
    ['a tentativa', async () => `/transactions/${attempt.id}?depth=1`],
    ['a lista de tentativas', async () => `/transactions?depth=1`],
    ['o histórico', async () => `/paymentEvents`],
    ['um evento', async () => `/paymentEvents/${(await eventIDs(attempt.id))[0]}`],
  ])('a cliente dona não lê %s pela API REST (403)', async (_, path) => {
    const res = await rest(await path(), customer.email)
    expect(res.status).toBe(403)
    expect(res.text).not.toContain('cc_rejected_other_reason')
  })

  test('a cliente dona lê o pedido dela, sem a tentativa nem o histórico', async () => {
    // O maior depth que a cliente pode pedir (P-1137: acima de 2, 400).
    const res = await rest(`/orders/${order.id}?depth=2`, customer.email)
    expect(res.status).toBe(200)
    const body = JSON.parse(res.text) as Order
    expect(body.id).toBe(order.id)
    expect(body).not.toHaveProperty('transactions')
    expect(res.text).not.toContain('cc_rejected_other_reason')
    expect(res.text).not.toContain('"history"')
  })

  test('a cliente (Local API sem acesso) não lê a tentativa nem os eventos', async () => {
    await expect(
      payload.findByID({
        collection: 'transactions',
        id: attempt.id,
        overrideAccess: false,
        user: customer,
      }),
    ).rejects.toThrow()
    await expect(
      payload.find({ collection: 'paymentEvents', overrideAccess: false, user: customer }),
    ).rejects.toThrow()
  })
})

describe('pedidos no painel: a lista', () => {
  test('as colunas mostram o código do pedido e a cliente (`customer`), não o e-mail de convidado', async () => {
    const orders = (await config).collections.find((c) => c.slug === 'orders')!
    expect(orders.admin.defaultColumns).toEqual([
      'createdAt',
      'code',
      'customer',
      'amount',
      'status',
      // Logo depois do andamento: na última coluna, a desistência ficava fora da tela em 1440 px.
      'withdrawalRequestedAt',
      // O "Não envie" do alerta de fraude, antes dos outros problemas (D-0115).
      'fraudAlertAt',
      'stockIssue',
      'paymentIssue',
    ])
    // Sem problema, a célula fica em branco (o Payload escreveria "<Nenhum(a) …>").
    for (const name of ['stockIssue', 'paymentIssue']) {
      const field = orders.fields.find((f) => 'name' in f && f.name === name)
      expect(field?.admin?.components, name).toMatchObject({
        Cell: '@/components/admin/IssueCell#IssueCell',
      })
    }
  })

  test('o título do pedido é o código que a cliente vê, não a data', async () => {
    const orders = (await config).collections.find((c) => c.slug === 'orders')!
    expect(orders.admin.useAsTitle).toBe('code')
  })

  test('o "Email do cliente" do plugin, sempre vazio, fica fora do painel', async () => {
    const orders = (await config).collections.find((c) => c.slug === 'orders')!
    const field = orders.flattenedFields.find((f) => f.name === 'customerEmail')
    expect(field?.admin).toMatchObject({ hidden: true })
  })

  test('a busca da lista acha o pedido pelo código, inteiro ou em parte, sem ligar para maiúsculas', async () => {
    const orders = (await config).collections.find((c) => c.slug === 'orders')!
    const code = order.code!
    for (const search of [code, code.toLowerCase(), code.slice(4)]) {
      // A mesma montagem de filtro que a lista do painel usa.
      const where = mergeListSearchAndWhere({ collectionConfig: orders, search })
      const { docs } = await payload.find({
        collection: 'orders',
        depth: 0,
        overrideAccess: false,
        user: admin,
        where,
      })
      expect(
        docs.map((d) => d.id),
        search,
      ).toContain(order.id)
      expect(docs.every((d) => d.code?.includes(search.toUpperCase()))).toBe(true)
    }
  })

  test('a desistência: coluna da lista e alerta no topo do pedido (passo 11 da parte 5)', async () => {
    const orders = (await config).collections.find((c) => c.slug === 'orders')!
    const field = orders.fields.find((f) => 'name' in f && f.name === 'withdrawalRequestedAt')
    expect(field?.admin).toMatchObject({
      readOnly: true,
      components: { Field: '@/components/admin/WithdrawalAlert#WithdrawalAlert' },
    })
    expect(field?.admin).not.toHaveProperty('position')
  })
})
