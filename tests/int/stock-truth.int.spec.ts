// @vitest-environment node
import { type PostgresAdapter, sql } from '@payloadcms/db-postgres'
import { revalidateTag } from 'next/cache'
import {
  commitTransaction,
  createLocalReq,
  getPayload,
  handleEndpoints,
  initTransaction,
  type Payload,
} from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { incStock, lockStock, revalidateStock } from '@/lib/stock/stockWrite'
import type { User } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Estoque com uma verdade só (parte 5 do checkout, passo 3; P-1141 e P-1401). A venda baixa só a
 * tabela principal (`settle.ts`); o painel abre o produto pela última versão (rascunho, com o
 * estoque de antes da venda) e salva o que abriu. Por isso:
 * - pela API e pelo painel (com conta), salvar, publicar ou restaurar uma versão nunca muda o
 *   estoque: vale o número da tabela principal, lido com a linha travada;
 * - o estoque muda pelo "Ajustar estoque" (`POST /api/{products,variants}/:id/estoque`), só do
 *   admin: soma de uma vez no banco, sem deixar negativo, com o histórico (`stockMovements`);
 * - a venda e o ajuste levam o número novo também à última versão, e o ajuste revalida a loja.
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-de-teste-longa'
let admin: User
let customer: User
let photo: number
const tokens: Record<string, string> = {}

const user = (role: 'admin' | 'customer') =>
  payload.create({
    collection: 'users',
    data: {
      email: `${role}-${Date.now()}-${Math.random()}@exemplo.com.br`,
      password: PASSWORD,
      roles: [role],
    },
  })

/** Chamada à API REST com o login de `as` (o token é guardado), ou sem login. */
async function rest(path: string, as?: User, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  if (as) {
    tokens[as.email] ??= (
      await payload.login({ collection: 'users', data: { email: as.email, password: PASSWORD } })
    ).token!
    headers.set('Authorization', `JWT ${tokens[as.email]}`)
  }
  if (init.body) headers.set('Content-Type', 'application/json')
  const response = await handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api${path}`, { ...init, headers }),
  })
  const text = await response.text()
  return { status: response.status, text, json: () => JSON.parse(text) }
}

const product = async (inventory: number, extra: Record<string, unknown> = {}) =>
  (
    await payload.create({
      collection: 'products',
      data: {
        title: `Vela ${Date.now()}`,
        slug: `vela-estoque-${Date.now()}-${Math.random()}`.replace('.', ''),
        gallery: [{ image: photo }],
        priceInBRLEnabled: true,
        priceInBRL: 1290,
        _status: 'published',
        ...shippingData(),
        inventory,
        ...extra,
      },
      context: { disableRevalidate: true },
    })
  ).id

const stockOf = async (collection: 'products' | 'variants', id: number) =>
  (
    await payload.db.findOne<{ id: number; inventory?: number }>({
      collection,
      where: { id: { equals: id } },
    })
  )?.inventory

const latestVersionStock = async (collection: 'products' | 'variants', id: number) => {
  const { docs } = await payload.findVersions({
    collection,
    where: { and: [{ parent: { equals: id } }, { latest: { equals: true } }] },
    limit: 1,
    depth: 0,
  })
  return (docs[0]?.version as { inventory?: number } | undefined)?.inventory
}

/** A venda, como `settle.ts` baixa: só a tabela principal, sem passar pelo Payload. */
const sell = (collection: 'products' | 'variants', id: number, quantity: number) =>
  payload.db.updateOne({
    collection,
    where: { id: { equals: id } },
    data: { inventory: { $inc: -quantity } },
    options: { atomic: true },
  })

const asPanel = async (collection: 'products' | 'variants', id: number, draft: boolean) => {
  // O painel salva o que abriu: a última versão (o rascunho), com o estoque que ela tinha.
  const { docs } = await payload.findVersions({
    collection,
    where: { and: [{ parent: { equals: id } }, { latest: { equals: true } }] },
    limit: 1,
    depth: 0,
  })
  const version = docs[0]!.version as unknown as Record<string, unknown>
  return rest(`/${collection}/${id}?depth=0${draft ? '&draft=true' : ''}`, admin, {
    method: 'PATCH',
    body: JSON.stringify({ ...version, _status: draft ? 'draft' : 'published' }),
  })
}

beforeAll(async () => {
  payload = await getPayload({ config })
  admin = await user('admin')
  customer = await user('customer')
  photo = await fakeMedia(payload)
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('salvar pela API e pelo painel nunca muda o estoque', () => {
  test('rascunho com o estoque velho, venda, publicar: a venda não é desfeita (P-1401)', async () => {
    const id = await product(5)
    expect((await asPanel('products', id, true)).status).toBe(200)
    await sell('products', id, 2)
    expect(await stockOf('products', id)).toBe(3)
    expect((await asPanel('products', id, false)).status).toBe(200)
    expect(await stockOf('products', id)).toBe(3)
  })

  test('abrir o produto, venda, salvar: a venda não é desfeita (P-1141)', async () => {
    const id = await product(5)
    await sell('products', id, 1)
    expect((await asPanel('products', id, false)).status).toBe(200)
    expect(await stockOf('products', id)).toBe(4)
  })

  test('mandar outro número no salvar é ignorado (o estoque muda só pelo ajuste)', async () => {
    const id = await product(5)
    const saved = await rest(`/products/${id}?depth=0`, admin, {
      method: 'PATCH',
      body: JSON.stringify({ inventory: 50 }),
    })
    expect(saved.status).toBe(200)
    expect(await stockOf('products', id)).toBe(5)
  })

  test('o rascunho salvo leva o estoque de verdade, não o que veio', async () => {
    const id = await product(5)
    await sell('products', id, 2)
    expect((await asPanel('products', id, true)).status).toBe(200)
    expect(await latestVersionStock('products', id)).toBe(3)
  })

  test('restaurar uma versão antiga não devolve o estoque vendido', async () => {
    const id = await product(5)
    const { docs } = await payload.findVersions({
      collection: 'products',
      where: { parent: { equals: id } },
      sort: 'createdAt',
      limit: 1,
      depth: 0,
    })
    await sell('products', id, 4)
    const restored = await rest(`/products/versions/${docs[0]!.id}?depth=0`, admin, {
      method: 'POST',
    })
    expect(restored.status).toBe(200)
    expect(await stockOf('products', id)).toBe(1)
  })

  test('variação: rascunho velho, venda, publicar → a venda fica', async () => {
    const stamp = `${Date.now()}-${Math.random()}`.replace('.', '')
    const type = await payload.create({
      collection: 'variantTypes',
      data: { name: `cor-${stamp}`, label: 'Cor' },
      context: { disableRevalidate: true },
    })
    const option = await payload.create({
      collection: 'variantOptions',
      data: { variantType: type.id, label: 'Branca', value: `branca-${stamp}` },
      context: { disableRevalidate: true },
    })
    const parent = await product(0, { enableVariants: true, variantTypes: [type.id] })
    const variant = await payload.create({
      collection: 'variants',
      data: {
        product: parent,
        options: [option.id],
        inventory: 6,
        priceInBRLEnabled: true,
        priceInBRL: 990,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
    expect((await asPanel('variants', variant.id, true)).status).toBe(200)
    await sell('variants', variant.id, 5)
    expect((await asPanel('variants', variant.id, false)).status).toBe(200)
    expect(await stockOf('variants', variant.id)).toBe(1)
  })

  test('criar pela API grava o estoque inicial que vier', async () => {
    const created = await rest('/products?depth=0', admin, {
      method: 'POST',
      body: JSON.stringify({
        title: 'Vela nova',
        slug: `vela-nova-${Date.now()}`,
        gallery: [{ image: photo }],
        priceInBRLEnabled: true,
        priceInBRL: 1290,
        _status: 'published',
        ...shippingData(),
        inventory: 7,
      }),
    })
    expect(created.status).toBe(201)
    expect(await stockOf('products', created.json().doc.id)).toBe(7)
  })

  test('salvar e vender ao mesmo tempo: a venda espera o salvar e baixa depois; nada se perde', async () => {
    const id = await product(5)
    // O salvar pega a linha (como o keepRealStock) e segura até o commit.
    const saving = await createLocalReq({ user: admin }, payload)
    await initTransaction(saving)
    expect(await lockStock(saving, { collection: 'products', id })).toBe(5)
    const selling = await createLocalReq({}, payload)
    let sold: number | null | undefined
    const sale = incStock(selling, { collection: 'products', id }, -2).then((n) => (sold = n))
    await new Promise((resolve) => setTimeout(resolve, 300))
    // A venda ainda espera a trava do salvar.
    expect(sold).toBeUndefined()
    await saving.payload.db.updateOne({
      collection: 'products',
      where: { id: { equals: id } },
      data: { inventory: 5 },
      req: saving,
    })
    await commitTransaction(saving)
    await sale
    expect(sold).toBe(3)
    expect(await stockOf('products', id)).toBe(3)
  })

  test('duplicar não copia o estoque: a cópia começa com 0', async () => {
    const id = await product(8)
    const copy = await rest(`/products/${id}/duplicate?depth=0`, admin, { method: 'POST' })
    expect(copy.status).toBe(200)
    expect(await stockOf('products', copy.json().doc.id)).toBe(0)
  })

  test('código do servidor sem conta (seed, scripts) ainda grava o número que mandar', async () => {
    const id = await product(5)
    await payload.update({
      collection: 'products',
      id,
      data: { inventory: 9 },
      context: { disableRevalidate: true },
    })
    expect(await stockOf('products', id)).toBe(9)
  })
})

/** Pedidos parados numa trava da tabela dos produtos (outra suíte no mesmo banco não conta). */
const waitingLocks = async () => {
  const { rows } = await (payload.db as unknown as PostgresAdapter).drizzle.execute(
    sql`select count(*)::int as n from pg_locks l join pg_stat_activity a on a.pid = l.pid where not l.granted and a.datname = current_database() and a.query ilike '%"products"%'`,
  )
  return (rows[0] as { n: number }).n
}

describe('"Ajustar estoque": só o admin, de uma vez, sem negativo, com histórico', () => {
  /** `as: null` é o visitante, sem login. */
  const adjust = (collection: string, id: number, body: unknown, as: User | null = admin) =>
    rest(`/${collection}/${id}/estoque`, as ?? undefined, {
      method: 'POST',
      body: JSON.stringify(body),
    })

  test('soma e tira; responde o número novo; grava o histórico com quem, quanto, antes, depois e o nome do item', async () => {
    const id = await product(5)
    const { title } = await payload.findByID({ collection: 'products', id, depth: 0 })
    const added = await adjust('products', id, { delta: 4, reason: 'entrada' })
    expect(added.status).toBe(200)
    expect(added.json()).toEqual({ inventory: 9 })
    const removed = await adjust('products', id, { delta: -2, reason: 'perda' })
    expect(removed.json()).toEqual({ inventory: 7 })
    expect(await stockOf('products', id)).toBe(7)
    const { docs } = await payload.find({
      collection: 'stockMovements',
      where: { product: { equals: id } },
      sort: 'createdAt',
      depth: 0,
    })
    expect(
      docs.map((d) => ({
        delta: d.delta,
        before: d.before,
        after: d.after,
        reason: d.reason,
        user: d.user,
        itemTitle: d.itemTitle,
      })),
    ).toEqual([
      { delta: 4, before: 5, after: 9, reason: 'entrada', user: admin.id, itemTitle: title },
      { delta: -2, before: 9, after: 7, reason: 'perda', user: admin.id, itemTitle: title },
    ])
  })

  test('o ajuste depois de uma venda parte do número de verdade, e a última versão o acompanha', async () => {
    const id = await product(5)
    await sell('products', id, 3)
    const added = await adjust('products', id, { delta: 1, reason: 'correcao' })
    expect(added.json()).toEqual({ inventory: 3 })
    expect(await latestVersionStock('products', id)).toBe(3)
  })

  test('não deixa negativo: 409 e nada muda, sem histórico', async () => {
    const id = await product(2)
    const refused = await adjust('products', id, { delta: -3, reason: 'perda' })
    expect(refused.status).toBe(409)
    expect(await stockOf('products', id)).toBe(2)
    const { totalDocs } = await payload.count({
      collection: 'stockMovements',
      where: { product: { equals: id } },
    })
    expect(totalDocs).toBe(0)
  })

  test('dois ajustes ao mesmo tempo: os dois somam, nenhum se perde', async () => {
    const id = await product(10)
    const results = await Promise.all([
      adjust('products', id, { delta: -3, reason: 'perda' }),
      adjust('products', id, { delta: -4, reason: 'perda' }),
    ])
    expect(results.map((r) => r.status)).toEqual([200, 200])
    expect(await stockOf('products', id)).toBe(3)
  })

  test('dois ajustes pelo último item: um passa, o outro recebe 409', async () => {
    const id = await product(3)
    const results = await Promise.all([
      adjust('products', id, { delta: -3, reason: 'perda' }),
      adjust('products', id, { delta: -3, reason: 'perda' }),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
    expect(await stockOf('products', id)).toBe(0)
  })

  test.each([
    [{ delta: 0, reason: 'entrada' }],
    [{ delta: 1.5, reason: 'entrada' }],
    [{ delta: 100_001, reason: 'entrada' }],
    [{ delta: '3', reason: 'entrada' }],
    [{ delta: 3, reason: 'venda' }],
    [{ delta: 3 }],
    [{}],
  ])('corpo inválido → 400, nada muda: %j', async (body) => {
    const id = await product(5)
    const refused = await adjust('products', id, body)
    expect(refused.status).toBe(400)
    expect(await stockOf('products', id)).toBe(5)
  })

  test('cliente e visitante: 403, nada muda; produto que não existe: 404', async () => {
    const id = await product(5)
    expect((await adjust('products', id, { delta: 1, reason: 'entrada' }, customer)).status).toBe(
      403,
    )
    expect((await adjust('products', id, { delta: 1, reason: 'entrada' }, null)).status).toBe(403)
    expect(await stockOf('products', id)).toBe(5)
    expect((await adjust('products', 999_999_999, { delta: 1, reason: 'entrada' })).status).toBe(
      404,
    )
  })

  test('o ajuste atualiza a vitrine e o catálogo na hora, depois do commit', async () => {
    const id = await product(5)
    vi.mocked(revalidateTag).mockClear()
    const commits = vi.spyOn(payload.db, 'commitTransaction')
    await adjust('products', id, { delta: 1, reason: 'entrada' })
    expect(vi.mocked(revalidateTag).mock.calls).toContainEqual(['home-showcase', { expire: 0 }])
    expect(vi.mocked(revalidateTag).mock.calls).toContainEqual(['catalog', { expire: 0 }])
    const lastCommit = Math.max(...commits.mock.invocationCallOrder)
    expect(Math.min(...vi.mocked(revalidateTag).mock.invocationCallOrder)).toBeGreaterThan(
      lastCommit,
    )
    commits.mockRestore()
  })

  test('ler o estoque de verdade (o painel mostra este): só o admin', async () => {
    const id = await product(5)
    await sell('products', id, 1)
    const read = await rest(`/products/${id}/estoque`, admin)
    expect(read.status).toBe(200)
    expect(read.json()).toEqual({ inventory: 4 })
    expect((await rest(`/products/${id}/estoque`, customer)).status).toBe(403)
    expect((await rest(`/products/${id}/estoque`)).status).toBe(403)
    expect((await rest('/products/999999999/estoque', admin)).status).toBe(404)
  })

  // O painel lê de novo quando a resposta do ajuste se perde: o número de antes faria o dono repetir.
  test('ler o estoque com um ajuste ainda sendo gravado: espera, e responde o número novo', async () => {
    const id = await product(5)
    const req = await createLocalReq({}, payload)
    await initTransaction(req)
    let answered = false
    let reading: ReturnType<typeof rest>
    try {
      await incStock(req, { collection: 'products', id }, 4)
      reading = rest(`/products/${id}/estoque`, admin).finally(() => (answered = true))
      // O sinal: a leitura parada na trava (ou já respondida, que é o defeito).
      await vi.waitFor(async () => expect(answered || (await waitingLocks()) > 0).toBe(true), 4_000)
    } finally {
      await commitTransaction(req)
    }
    expect((await reading).json()).toEqual({ inventory: 9 })
    expect(await stockOf('products', id)).toBe(9)
  })

  // As duas conexões prendem a linha juntas (`for share`), e a leitura espera uma e depois a outra.
  // Com um ajuste na frente dela na fila não serve: quando a 1ª solta, o Postgres não garante quem pega a
  // linha, e a leitura às vezes passa na frente e responde. O ajuste espera atrás dela.
  test('ler o estoque com a linha presa por um e depois por outro: o prazo é um só, menor que os 10 s da tela', async () => {
    const id = await product(5)
    const pool = (payload.db as unknown as PostgresAdapter).pool
    const [first, second] = [await pool.connect(), await pool.connect()]
    let adjusting: ReturnType<typeof adjust> | undefined
    try {
      for (const holder of [first, second]) {
        await holder.query('begin')
        await holder.query('select id from products where id = $1 for share', [id])
      }
      const started = Date.now()
      const reading = rest(`/products/${id}/estoque`, admin)
      await vi.waitFor(async () => expect(await waitingLocks()).toBe(1), 4_000)
      adjusting = adjust('products', id, { delta: 4, reason: 'entrada' })
      await vi.waitFor(async () => expect(await waitingLocks()).toBe(2), 4_000)
      // O 1º solta no meio da espera, e a leitura passa a esperar o 2º: não recomeça a contar.
      await new Promise((resolve) => setTimeout(resolve, 2_500))
      await first.query('rollback')
      const read = await reading
      expect(read.status).toBe(500)
      expect(read.text).not.toContain('inventory')
      expect(Date.now() - started).toBeLessThan(6_500)
      // A leitura saiu da fila; o ajuste segue nela.
      await vi.waitFor(async () => expect(await waitingLocks()).toBe(1), 1_000)
    } finally {
      await first.query('rollback')
      await second.query('rollback')
      first.release()
      second.release()
      await adjusting
    }
    expect((await adjusting)?.json()).toEqual({ inventory: 9 })
    expect((await rest(`/products/${id}/estoque`, admin)).json()).toEqual({ inventory: 9 })
  }, 15_000)

  test('cliente não lê o histórico do estoque', async () => {
    const mine = await rest('/stockMovements?depth=0', customer)
    expect(mine.status).toBe(403)
  })
})

describe('revalidar a vitrine depois do estoque mudar', () => {
  test('fora de um pedido do Next (conferência periódica): só um aviso de nível info; outra falha: warn', async () => {
    const req = await createLocalReq({}, payload)
    const info = vi.spyOn(payload.logger, 'info').mockImplementation(() => undefined)
    const warn = vi.spyOn(payload.logger, 'warn').mockImplementation(() => undefined)
    vi.mocked(revalidateTag).mockImplementationOnce(() => {
      throw new Error('Invariant: static generation store missing in revalidateTag home-showcase')
    })
    expect(() => revalidateStock(req)).not.toThrow()
    expect(info).toHaveBeenCalledTimes(1)
    expect(warn).not.toHaveBeenCalled()
    vi.mocked(revalidateTag).mockImplementationOnce(() => {
      throw new Error('outra falha')
    })
    revalidateStock(req)
    expect(warn).toHaveBeenCalledTimes(1)
    info.mockRestore()
    warn.mockRestore()
  })
})

describe('a baixa da venda (incStock) leva o número novo à última versão', () => {
  test('a venda pela função da loja: tabela principal e última versão iguais; as datas da versão ficam', async () => {
    const id = await product(5)
    expect((await asPanel('products', id, true)).status).toBe(200)
    const dates = async () => {
      const { docs } = await payload.findVersions({
        collection: 'products',
        where: { and: [{ parent: { equals: id } }, { latest: { equals: true } }] },
        limit: 1,
        depth: 0,
      })
      return [docs[0]!.updatedAt, (docs[0]!.version as { updatedAt?: string }).updatedAt]
    }
    const before = await dates()
    const after = await incStock(
      await import('payload').then(({ createLocalReq }) => createLocalReq({}, payload)),
      { collection: 'products', id },
      -2,
    )
    expect(after).toBe(3)
    expect(await stockOf('products', id)).toBe(3)
    expect(await latestVersionStock('products', id)).toBe(3)
    expect(await dates()).toEqual(before)
  })

  test('a trava do salvar não muda o produto, nem a data de mudança', async () => {
    const id = await product(5)
    const read = () =>
      payload.db.findOne<{ id: number; updatedAt: string; inventory: number }>({
        collection: 'products',
        where: { id: { equals: id } },
      })
    const before = await read()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(await lockStock(await createLocalReq({}, payload), { collection: 'products', id })).toBe(
      5,
    )
    expect(await read()).toEqual(before)
  })

  test('sem estoque bastante: null e nada muda', async () => {
    const id = await product(1)
    const { createLocalReq } = await import('payload')
    const after = await incStock(
      await createLocalReq({}, payload),
      { collection: 'products', id },
      -2,
    )
    expect(after).toBeNull()
    expect(await stockOf('products', id)).toBe(1)
  })
})
