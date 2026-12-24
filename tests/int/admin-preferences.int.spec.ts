// @vitest-environment node
import { Forbidden, getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { adminOnlyPreferences } from '@/access/adminOnlyPreferences'
import type { User } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * As preferências do painel (`payload-preferences`) são só do admin, e cada um só vê as suas: nem
 * a cliente nem o visitante gravam, leem ou apagam, pela coleção ou pelas rotas da chave. Pela
 * REST de verdade (`handleEndpoints`).
 */
const SLUG = 'payload-preferences'
const PASSWORD = 'Senha-de-teste-123'
const startedAt = new Date()
const stamp = startedAt.getTime()

let payload: Payload
let customer: { doc: User; token: string }
let admin: { doc: User; token: string }
let otherAdmin: { doc: User; token: string }

const account = async (name: string, roles: User['roles']) => {
  const data = { email: `preferencias-${name}-${stamp}@exemplo.com.br`, password: PASSWORD }
  const doc = await payload.create({ collection: 'users', data: { ...data, roles } })
  const { token } = await payload.login({ collection: 'users', data })
  return { doc, token: token! }
}

beforeAll(async () => {
  payload = await getPayload({ config })
  // O admin nasce antes: num banco vazio o primeiro usuário vira admin.
  admin = await account('admin', ['admin'])
  otherAdmin = await account('outro-admin', ['admin'])
  customer = await account('cliente', ['customer'])
})
afterAll(async () => {
  await payload.db.deleteMany({
    collection: SLUG,
    where: { 'user.value': { in: [admin.doc.id, otherAdmin.doc.id, customer.doc.id] } },
  })
  await deleteDocsCreatedSince(startedAt)
})

const send = (
  method: string,
  path: string,
  { token, body, headers = {} }: { token?: string; body?: unknown; headers?: HeadersInit } = {},
) =>
  handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/${SLUG}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `JWT ${token}` } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  })

const rowsOf = async (user: User) =>
  (
    await payload.db.find<{ id: number; key: string; value: unknown }>({
      collection: SLUG,
      where: { 'user.value': { equals: user.id } },
    })
  ).docs

/** Uma preferência já gravada para a conta, direto no banco. */
const stored = (user: User, key: string) =>
  payload.db.create({
    collection: SLUG,
    data: { key, value: { largura: 1 }, user: { relationTo: 'users', value: user.id } },
  }) as Promise<{ id: number }>

describe('preferências do painel: só o admin', () => {
  test.each([
    ['cliente', () => customer.token],
    ['visitante', () => undefined],
  ])('%s: toda porta recusa, e nada é gravado, lido nem apagado', async (_, tokenOf) => {
    const token = tokenOf()
    const { id } = await stored(customer.doc, `antiga-${_}`)
    const before = await rowsOf(customer.doc)
    const ports: [string, string, unknown?, HeadersInit?][] = [
      ['POST', '/nova', { value: 'x' }],
      ['GET', `/antiga-${_}`],
      ['DELETE', `/antiga-${_}`],
      ['POST', `/antiga-${_}`, { value: 'x' }, { 'X-Payload-HTTP-Method-Override': 'GET' }],
      ['POST', '', { key: 'nova', value: 'x' }],
      ['POST', `/${id}/duplicate`, {}],
      ['GET', ''],
      ['PATCH', `/${id}`, { value: 'x' }],
      ['PATCH', '?where[id][exists]=true', { value: 'x' }],
      ['DELETE', '?where[id][exists]=true'],
    ]
    const statuses = []
    for (const [method, path, body, headers] of ports) {
      const response = await send(method, path, { token, body, headers })
      statuses.push([method, path, response.status])
    }
    expect(statuses).toEqual(ports.map(([method, path]) => [method, path, 403]))
    expect(await rowsOf(customer.doc)).toEqual(before)
  })

  test('o admin grava, lê, muda e apaga as próprias, pela chave e pela coleção', async () => {
    const { token, doc } = admin
    expect((await send('POST', '/nav', { token, body: { value: { a: 1 } } })).status).toBe(200)
    expect(await (await send('GET', '/nav', { token })).json()).toMatchObject({ value: { a: 1 } })
    expect((await send('POST', '/nav', { token, body: { value: { a: 2 } } })).status).toBe(200)
    expect((await rowsOf(doc)).map((row) => [row.key, row.value])).toEqual([['nav', { a: 2 }]])
    expect((await send('DELETE', '/nav', { token })).status).toBe(200)
    expect(await rowsOf(doc)).toEqual([])
    // O "redefinir preferências" da conta, no painel: apaga em lote pela coleção.
    await stored(doc, 'lista')
    expect((await send('DELETE', '?where[key][equals]=lista', { token })).status).toBe(200)
    expect(await rowsOf(doc)).toEqual([])
  })

  test('um admin não lê, não muda nem apaga as de outro pela coleção', async () => {
    await stored(otherAdmin.doc, 'do-outro')
    const list = await (await send('GET', '', { token: admin.token })).json()
    expect(list.docs).toEqual([])
    const before = await rowsOf(otherAdmin.doc)
    const where = '?where[key][equals]=do-outro'
    await send('PATCH', where, { token: admin.token, body: { value: { largura: 9 } } })
    await send('DELETE', where, { token: admin.token })
    expect(before).toHaveLength(1)
    expect(await rowsOf(otherAdmin.doc)).toEqual(before)
  })
})

describe('se o Payload mudar as preferências', () => {
  test('sem a coleção: para na subida', () => {
    expect(() => adminOnlyPreferences({ collections: [] } as never)).toThrow(/payload-preferences/)
  })

  test('uma rota nova já nasce só do admin', () => {
    const handler = vi.fn((_req: never) => Response.json({}))
    const access = { read: () => true, update: () => true, delete: () => true }
    const collection = {
      slug: SLUG,
      access,
      endpoints: [{ method: 'post', path: '/:key/nova', handler }],
    }
    adminOnlyPreferences({ collections: [collection] } as never)
    const call = (roles: User['roles']) =>
      collection.endpoints[0]!.handler({ user: { roles }, t: String } as never)
    expect(() => call(['customer'])).toThrow(Forbidden)
    expect(handler).not.toHaveBeenCalled()
    call(['admin'])
    expect(handler).toHaveBeenCalledTimes(1)
  })
})
