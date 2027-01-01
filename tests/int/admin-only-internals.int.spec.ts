// @vitest-environment node
import { Forbidden, getPayload, type Payload, type SanitizedConfig } from 'payload'
import { beforeAll, describe, expect, test } from 'vitest'

import { closedJobs } from '@/access/closedJobs'
import type { User } from '@/payload-types'
import config from '@/payload.config'

/**
 * Versões (rascunhos e histórico) e travas de edição do painel são só do admin. Sem a regra,
 * o Payload libera os dois para qualquer conta logada: uma cliente leria o rascunho de um
 * produto ainda não publicado e travaria a edição de um produto para o dono da loja.
 */
const asUser = (roles: User['roles']) =>
  ({ id: 999_999, email: 'x@exemplo.com.br', roles, collection: 'users' }) as unknown as User

describe('versões e travas de edição: só o admin', () => {
  let payload: Payload
  const customer = asUser(['customer'])
  const admin = asUser(['admin'])

  beforeAll(async () => {
    payload = await getPayload({ config })
  })

  const versioned = () =>
    payload.config.collections.filter((c) => c.versions).map((c) => c.slug) as 'pages'[]

  test('as coleções com versões são as esperadas', () => {
    expect(versioned().sort()).toEqual(['pages', 'products', 'variants'])
    expect(payload.config.globals.filter((g) => g.versions)).toEqual([])
  })

  test('cliente e visitante não leem versões; o admin lê', async () => {
    for (const collection of versioned()) {
      for (const user of [customer, null]) {
        await expect(
          payload.findVersions({ collection, overrideAccess: false, user, limit: 1 }),
        ).rejects.toBeInstanceOf(Forbidden)
      }
      await expect(
        payload.findVersions({ collection, overrideAccess: false, user: admin, limit: 1 }),
      ).resolves.toHaveProperty('docs')
    }
  })

  test('cliente não lê, não cria nem apaga trava de edição; o admin lê', async () => {
    const collection = 'payload-locked-documents'
    await expect(
      payload.find({ collection, overrideAccess: false, user: customer, limit: 1 }),
    ).rejects.toBeInstanceOf(Forbidden)
    await expect(
      payload.create({
        collection,
        overrideAccess: false,
        user: customer,
        data: { globalSlug: 'header', user: { relationTo: 'users', value: customer.id } },
      }),
    ).rejects.toBeInstanceOf(Forbidden)
    await expect(
      payload.delete({ collection, overrideAccess: false, user: customer, where: {} }),
    ).rejects.toBeInstanceOf(Forbidden)
    await expect(
      payload.find({ collection, overrideAccess: false, user: admin, limit: 1 }),
    ).resolves.toHaveProperty('docs')
  })
})

describe('agenda da fila (`payload-jobs-stats`): só o admin', () => {
  let payload: Payload
  const customer = asUser(['customer'])
  const admin = asUser(['admin'])
  const slug = 'payload-jobs-stats' as 'header'

  beforeAll(async () => {
    payload = await getPayload({ config })
  })

  // Sem a regra, o padrão do Payload deixa qualquer conta logada ler e mudar a agenda: uma
  // cliente adiaria a conferência periódica dos pagamentos para sempre.
  test('cliente e visitante não leem nem mudam a agenda; o admin lê', async () => {
    for (const user of [customer, null]) {
      await expect(
        payload.findGlobal({ slug, overrideAccess: false, user }),
      ).rejects.toBeInstanceOf(Forbidden)
      await expect(
        payload.updateGlobal({ slug, overrideAccess: false, user, data: {} as never }),
      ).rejects.toBeInstanceOf(Forbidden)
    }
    await expect(
      payload.findGlobal({ slug, overrideAccess: false, user: admin }),
    ).resolves.toBeTruthy()
  })
})

// As tarefas mandam e-mail e conferem pagamento. Hoje o Payload já as fecha por padrão; a regra da
// loja vale também se uma versão nova dele mudar isso.
describe('tarefas da fila (`payload-jobs`): ninguém pela API, nem o admin', () => {
  const KINDS = ['create', 'read', 'update', 'delete'] as const

  test('a regra fecha as 4 operações, mesmo que o Payload as abra', async () => {
    const access = Object.fromEntries(KINDS.map((kind) => [kind, () => true]))
    const open = { collections: [{ slug: 'payload-jobs', access }] }
    const [jobs] = closedJobs(open as unknown as SanitizedConfig).collections
    for (const kind of KINDS) expect(await jobs!.access[kind]({} as never), kind).toBe(false)
  })

  test('sem a coleção (o Payload mudou), a loja não sobe', () => {
    expect(() => closedJobs({ collections: [] } as unknown as SanitizedConfig)).toThrow(
      'payload-jobs',
    )
  })

  test('na loja: cliente, visitante e admin não leem, não criam, não mudam nem apagam', async () => {
    const payload = await getPayload({ config })
    const collection = 'payload-jobs'
    const where = { id: { exists: true } }
    for (const user of [asUser(['customer']), null, asUser(['admin'])]) {
      const as = { collection, overrideAccess: false, user } as const
      await expect(payload.find({ ...as, limit: 1 })).rejects.toBeInstanceOf(Forbidden)
      await expect(payload.create({ ...as, data: {} })).rejects.toBeInstanceOf(Forbidden)
      await expect(payload.update({ ...as, where, data: {} })).rejects.toBeInstanceOf(Forbidden)
      await expect(payload.delete({ ...as, where })).rejects.toBeInstanceOf(Forbidden)
    }
  })
})

describe('datas de criação e de mudança: só o servidor grava', () => {
  test('em toda coleção da loja, nenhum pedido de fora escolhe a data', async () => {
    const payload = await getPayload({ config })
    const dated = payload.config.collections.filter(
      (c) => c.timestamps !== false && !c.slug.startsWith('payload-'),
    )
    expect(dated.map((c) => c.slug)).toEqual(expect.arrayContaining(['users', 'carts', 'orders']))
    for (const collection of dated) {
      for (const name of ['createdAt', 'updatedAt']) {
        const field = collection.fields.find((f) => 'name' in f && f.name === name)
        const access = field && 'access' in field ? field.access : undefined
        for (const kind of ['create', 'update'] as const) {
          const allowed = await access?.[kind]?.({ req: { user: asUser(['admin']) } } as never)
          expect(allowed, `${collection.slug}.${name} (${kind})`).toBe(false)
        }
      }
    }
  })
})
