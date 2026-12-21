// @vitest-environment node
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { ADDRESS_FIELD_MAX, MAX_ADDRESSES, TOO_MANY_ADDRESSES } from '@/collections/Addresses'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * Endereços salvos da conta (coleção `addresses` do plugin): cada conta guarda no máximo
 * `MAX_ADDRESSES`, e cada campo de texto tem no máximo `ADDRESS_FIELD_MAX` caracteres. Antes, uma
 * conta gravava quantos quisesse, de qualquer tamanho, e a lista inteira vinha em cada leitura
 * (P-1731).
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-da-cliente-123'
let n = 0

beforeAll(async () => {
  payload = await getPayload({ config })
  // O admin nasce antes: num banco vazio o primeiro usuário vira admin.
  await account(['admin'])
})
afterAll(() => deleteDocsCreatedSince(startedAt))

async function account(roles: ('admin' | 'customer')[] = ['customer']) {
  const email = `enderecos-${Date.now()}-${++n}@exemplo.com.br`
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
  return { id, token: ((await res.json()) as { token: string }).token }
}

const address = (extra: Record<string, unknown> = {}) => ({
  firstName: 'Maria',
  lastName: 'Silva',
  addressLine1: 'Rua das Flores, 10',
  city: 'São Paulo',
  state: 'SP',
  postalCode: '01001-000',
  country: 'BR',
  ...extra,
})

/** `POST /api/addresses` pela API REST de verdade, como o formulário da conta. */
const create = (token: string, data: Record<string, unknown>) =>
  handleEndpoints({
    config,
    request: new Request('http://localhost:3000/api/addresses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `JWT ${token}` },
      body: JSON.stringify(data),
    }),
  })
const errorOf = async (res: Response) =>
  ((await res.json()) as { errors?: { message: string }[] }).errors?.[0]?.message
const countOf = async (customer: number) =>
  (await payload.count({ collection: 'addresses', where: { customer: { equals: customer } } }))
    .totalDocs

describe('endereços salvos da conta (P-1731)', () => {
  test(`campo com ${ADDRESS_FIELD_MAX} caracteres passa; com 1 a mais, 400 e nada gravado`, async () => {
    const me = await account()
    expect(
      (await create(me.token, address({ addressLine2: 'a'.repeat(ADDRESS_FIELD_MAX) }))).status,
    ).toBe(201)
    for (const field of ['firstName', 'addressLine1', 'addressLine2', 'city', 'phone', 'company']) {
      const res = await create(me.token, address({ [field]: 'a'.repeat(ADDRESS_FIELD_MAX + 1) }))
      expect(res.status, field).toBe(400)
    }
    expect(await countOf(me.id)).toBe(1)
  })

  test(`o ${MAX_ADDRESSES + 1}º endereço da conta → 400 com a mensagem; o de outra conta passa`, async () => {
    const me = await account()
    for (let i = 0; i < MAX_ADDRESSES; i++) {
      expect((await create(me.token, address({ addressLine2: `casa ${i}` }))).status).toBe(201)
    }
    const res = await create(me.token, address())
    expect(res.status).toBe(400)
    expect(await errorOf(res)).toBe(TOO_MANY_ADDRESSES)
    expect(await countOf(me.id)).toBe(MAX_ADDRESSES)
    const other = await account()
    expect((await create(other.token, address())).status).toBe(201)
  }, 60_000)

  test('o teto vale pela conta dona do endereço, mesmo mandando `customer` de outra', async () => {
    const me = await account()
    const other = await account()
    for (let i = 0; i < MAX_ADDRESSES; i++) {
      await payload.create({
        collection: 'addresses',
        data: { customer: me.id, ...address() } as never,
      })
    }
    // O plugin grava a conta de quem pede: o `customer` do corpo não desvia o teto.
    const res = await create(me.token, address({ customer: other.id }))
    expect(res.status).toBe(400)
    expect(await countOf(other.id)).toBe(0)
  }, 60_000)
})
