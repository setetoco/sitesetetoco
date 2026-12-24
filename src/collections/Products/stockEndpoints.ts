import {
  addDataAndFileToRequest,
  commitTransaction,
  type Endpoint,
  initTransaction,
  killTransaction,
  type PayloadHandler,
} from 'payload'
import { z } from 'zod'

import { isAdmin } from '@/access/isAdmin'
import { STOCK_REASONS } from '@/lib/stock/reasons'
import {
  incStock,
  readLockedStock,
  revalidateStock,
  type StockCollection,
} from '@/lib/stock/stockWrite'

/** Maior ajuste de uma vez: um número digitado errado (100000 a mais) não passa. */
const MAX_STOCK_ADJUST = 100_000

const adjustBody = z.object({
  delta: z
    .int()
    .min(-MAX_STOCK_ADJUST)
    .max(MAX_STOCK_ADJUST)
    .refine((n) => n !== 0),
  reason: z.enum(STOCK_REASONS.map((r) => r.value) as [string, ...string[]]),
})

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** O id da rota, inteiro positivo; outro texto é um item que não existe. */
const idOf = (raw: unknown): number | null => {
  const id = Number(raw)
  return typeof raw === 'string' && /^\d{1,15}$/.test(raw) && Number.isSafeInteger(id) && id > 0
    ? id
    : null
}

/**
 * O estoque de verdade, da tabela principal (o painel mostra este, não o da versão aberta). Lido com
 * a linha travada (`readLockedStock`): espera, com prazo, a venda ou o ajuste que ainda está gravando.
 * O painel lê de novo quando a resposta do ajuste se perde, e o número de antes faria o dono repetir.
 */
const readStock =
  (collection: StockCollection): PayloadHandler =>
  async (req) => {
    if (!isAdmin({ req })) return json({ error: 'Sem permissão.' }, 403)
    const id = idOf(req.routeParams?.id)
    if (id === null) return json({ error: 'Não encontrado.' }, 404)
    const shouldCommit = await initTransaction(req)
    try {
      const inventory = await readLockedStock(req, { collection, id })
      if (shouldCommit) await commitTransaction(req)
      return inventory === null ? json({ error: 'Não encontrado.' }, 404) : json({ inventory })
    } catch (error) {
      if (shouldCommit) await killTransaction(req)
      throw error
    }
  }

/**
 * "Ajustar estoque" (decisão 5 da parte 5): só o admin. Soma `delta` de uma vez no banco, sem
 * deixar negativo (`incStock`, a mesma da venda), e grava o histórico (`stockMovements`: quem,
 * quanto, antes, depois e motivo) na mesma transação. Sem estoque bastante: 409 e nada muda.
 * Depois do commit, atualiza a vitrine e o catálogo.
 */
const adjustStock =
  (collection: StockCollection): PayloadHandler =>
  async (req) => {
    if (!isAdmin({ req }) || !req.user) return json({ error: 'Sem permissão.' }, 403)
    const id = idOf(req.routeParams?.id)
    if (id === null) return json({ error: 'Não encontrado.' }, 404)
    await addDataAndFileToRequest(req)
    const parsed = adjustBody.safeParse(req.data)
    if (!parsed.success) {
      return json({ error: 'Informe quanto somar ou tirar (número inteiro) e o motivo.' }, 400)
    }
    const { delta, reason } = parsed.data

    const shouldCommit = await initTransaction(req)
    try {
      const after = await incStock(req, { collection, id }, delta)
      if (after === null) {
        if (shouldCommit) await killTransaction(req)
        const exists = await req.payload.db.findOne({
          collection,
          where: { id: { equals: id } },
        })
        return exists
          ? json({ error: 'O estoque não pode ficar negativo.' }, 409)
          : json({ error: 'Não encontrado.' }, 404)
      }
      const item = await req.payload.db.findOne<{ id: number; title?: string | null }>({
        collection,
        where: { id: { equals: id } },
        select: { title: true },
        req,
      })
      await req.payload.create({
        collection: 'stockMovements',
        data: {
          ...(collection === 'products' ? { product: id } : { variant: id }),
          itemTitle: item?.title ?? null,
          delta,
          before: after - delta,
          after,
          reason: reason as (typeof STOCK_REASONS)[number]['value'],
          user: req.user.id,
        },
        overrideAccess: true,
        depth: 0,
        req,
      })
      if (shouldCommit) await commitTransaction(req)
      revalidateStock(req)
      return json({ inventory: after })
    } catch (error) {
      if (shouldCommit) await killTransaction(req)
      throw error
    }
  }

/** `GET` e `POST /api/{products,variants}/:id/estoque`. */
export const stockEndpoints = (collection: StockCollection): Endpoint[] => [
  { path: '/:id/estoque', method: 'get', handler: readStock(collection) },
  { path: '/:id/estoque', method: 'post', handler: adjustStock(collection) },
]
