// @vitest-environment node
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { keepServerMarks } from '@/lib/order/keepServerMarks'
import type { Order, User } from '@/payload-types'
import config from '@/payload.config'

import { storedCheckoutData } from '../helpers/checkoutData'
import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * A marca do alerta de fraude no pedido (F4 da lista dos avisos do Mercado Pago, D-0115): só o
 * servidor a grava, ninguém a apaga pelo painel ou pela API, a cliente não a recebe, e o dono
 * libera o pedido depois de conferir (decisão 2), com a data e a conta gravadas uma vez só.
 */
let payload: Payload
const startedAt = new Date()
let n = 0
const ALERT_AT = '2027-01-02T10:00:00.000Z'

async function user(roles: ('admin' | 'customer')[]): Promise<User> {
  return payload.create({
    collection: 'users',
    data: {
      email: `fraude-${Date.now()}-${++n}@exemplo.com.br`,
      password: 'senha-de-teste-123',
      roles,
    },
    context: { publicSignup: true },
  })
}

/** Pedido pago, com as marcas gravadas direto no banco, como o servidor faz. */
async function order(owner: User, marks: Partial<Order> = {}): Promise<Order> {
  const created = await payload.create({
    collection: 'orders',
    data: {
      customer: owner.id,
      amount: 5000,
      currency: 'BRL',
      status: 'processing',
      items: [{ quantity: 1, title: 'Guia de proteção', unitPrice: 5000 }],
      ...storedCheckoutData(),
    },
  })
  if (Object.keys(marks).length > 0) {
    await payload.db.updateOne({
      collection: 'orders',
      where: { id: { equals: created.id } },
      data: marks,
    })
  }
  return created
}

const stored = (id: number) =>
  payload.db.findOne<Order>({ collection: 'orders', where: { id: { equals: id } } })

/** Salvar o pedido como o dono no painel (a API com a conta dele, com as regras de acesso). */
const saveAsAdmin = (admin: User, id: number, data: Record<string, unknown>) =>
  payload.update({ collection: 'orders', id, data, user: admin, overrideAccess: false })

let admin: User
let customer: User

beforeAll(async () => {
  payload = await getPayload({ config })
  admin = await user(['admin'])
  customer = await user(['customer'])
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('liberação pelo dono (decisão 2)', () => {
  test('grava a data e a conta de quem liberou; a marca do alerta fica', async () => {
    const mine = await order(customer, { fraudAlertAt: ALERT_AT })
    const before = Date.now()
    await saveAsAdmin(admin, mine.id, { fraudRelease: true })
    const row = await stored(mine.id)
    expect(row?.fraudAlertAt).toBe(ALERT_AT)
    expect(new Date(row!.fraudReleasedAt!).getTime()).toBeGreaterThanOrEqual(before - 1000)
    expect(row?.fraudReleasedBy).toBe(admin.id)
  })

  test('uma vez só: salvar de novo, por outra conta, não troca a data nem a conta', async () => {
    const mine = await order(customer, { fraudAlertAt: ALERT_AT })
    await saveAsAdmin(admin, mine.id, { fraudRelease: true })
    const first = await stored(mine.id)
    const other = await user(['admin'])
    await saveAsAdmin(other, mine.id, { fraudRelease: true, status: 'completed' })
    const row = await stored(mine.id)
    expect(row?.fraudReleasedAt).toBe(first?.fraudReleasedAt)
    expect(row?.fraudReleasedBy).toBe(admin.id)
    expect(row?.status).toBe('completed')
  })

  test('sem alerta gravado, a caixa não libera nada', async () => {
    const mine = await order(customer)
    await saveAsAdmin(admin, mine.id, { fraudRelease: true })
    const row = await stored(mine.id)
    expect(row?.fraudReleasedAt ?? null).toBeNull()
    expect(row?.fraudReleasedBy ?? null).toBeNull()
  })
})

describe('a marca é só do servidor', () => {
  test('o dono não apaga o alerta nem grava uma liberação pela API', async () => {
    const marked = await order(customer, { fraudAlertAt: ALERT_AT })
    await saveAsAdmin(admin, marked.id, { fraudAlertAt: null, fraudReleasedAt: ALERT_AT })
    const row = await stored(marked.id)
    expect(row?.fraudAlertAt).toBe(ALERT_AT)
    expect(row?.fraudReleasedAt ?? null).toBeNull()

    const clean = await order(customer)
    await saveAsAdmin(admin, clean.id, { fraudAlertAt: ALERT_AT, fraudReleasedBy: admin.id })
    const other = await stored(clean.id)
    expect(other?.fraudAlertAt ?? null).toBeNull()
    expect(other?.fraudReleasedBy ?? null).toBeNull()
  })

  test('a cliente dona do pedido não recebe a marca', async () => {
    const mine = await order(customer, { fraudAlertAt: ALERT_AT })
    const read = await payload.findByID({
      collection: 'orders',
      id: mine.id,
      user: customer,
      overrideAccess: false,
    })
    expect(read).not.toHaveProperty('fraudAlertAt')
    expect(read).not.toHaveProperty('fraudReleasedAt')
    expect(read).not.toHaveProperty('fraudReleasedBy')
  })

  test('salvar no painel relê o alerta gravado no meio: a marca fica', async () => {
    const mine = await order(customer)
    // O alerta entra depois da leitura do painel: o `data` que chega ainda não o tem.
    await payload.db.updateOne({
      collection: 'orders',
      where: { id: { equals: mine.id } },
      data: { fraudAlertAt: ALERT_AT },
    })
    const req = await createLocalReq({ user: admin }, payload)
    const data = await keepServerMarks({
      data: { fraudAlertAt: null, fraudReleasedAt: null },
      operation: 'update',
      originalDoc: mine,
      req,
    } as never)
    expect(data).toMatchObject({ fraudAlertAt: ALERT_AT, fraudReleasedAt: null })
  })
})

describe('o alerta de fraude no painel', () => {
  const orderField = async (name: string) =>
    (await config).collections
      .find(({ slug }) => slug === 'orders')!
      .flattenedFields.find((field) => field.name === name) as {
      admin?: { disableBulkEdit?: boolean }
      timezone?: { defaultTimezone?: string; supportedTimezones?: { value: string }[] }
    }

  test('a data da liberação no horário de Brasília, como o alerta do topo diz', async () => {
    const field = await orderField('fraudReleasedAt')
    expect(field.timezone?.defaultTimezone).toBe('America/Sao_Paulo')
    expect(field.timezone?.supportedTimezones?.map(({ value }) => value)).toEqual([
      'America/Sao_Paulo',
    ])
  })

  test('a caixa de liberar fica fora do "Editar vários": cada compra é conferida sozinha', async () => {
    expect((await orderField('fraudRelease')).admin?.disableBulkEdit).toBe(true)
  })
})
