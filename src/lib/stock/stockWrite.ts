import { type PostgresAdapter, sql } from '@payloadcms/db-postgres'
import type { PayloadRequest } from 'payload'

import { revalidateShowcase } from '@/collections/Products/revalidateShowcase'
import { safeErrorFields } from '@/lib/safeErrorFields'

/** As coleções com estoque: produto sem variações e variação. */
export type StockCollection = 'products' | 'variants'
export type StockRef = { collection: StockCollection; id: number }

/**
 * Soma `delta` ao estoque de uma vez no banco: um único
 * `UPDATE … SET inventory = inventory + delta WHERE id = ? [AND inventory >= -delta]` (`atomic`),
 * que trava a linha até o commit da transação do `req`. Para tirar (`delta < 0`), só passa se
 * houver estoque bastante: dois pedidos pelo último item não passam os dois. Devolve o estoque
 * novo, ou `null` se o item não existe ou não há estoque bastante (nada muda).
 *
 * É a escrita do estoque na loja em uso: a venda (`settle.ts`) e o "Ajustar estoque" do painel
 * passam por aqui (criar um item e o código do servidor sem conta, como o seed, gravam o número
 * direto). O número novo vai também à última versão do item: o painel abre o produto por ela (o
 * rascunho), e assim nunca mostra o estoque de antes (P-1141, P-1401).
 */
export async function incStock(
  req: PayloadRequest,
  ref: StockRef,
  delta: number,
): Promise<number | null> {
  const inventory = await sumStock(req, ref, delta)
  if (inventory === null) return null
  await syncLatestVersion(req, ref, inventory)
  return inventory
}

/** A soma na tabela principal. `null`: o item não existe ou não há estoque bastante. */
async function sumStock(
  req: PayloadRequest,
  { collection, id }: StockRef,
  delta: number,
  retry = true,
): Promise<number | null> {
  const changed = await req.payload.db.updateOne({
    collection,
    where: {
      and: [
        { id: { equals: id } },
        ...(delta < 0 ? [{ inventory: { greater_than_equal: -delta } }] : []),
      ],
    },
    // Só o estoque. A data de mudança fica: o painel só avisa da mudança sem publicar enquanto o
    // rascunho é mais novo que o publicado, e uma venda não pode esconder esse aviso.
    data: { inventory: { $inc: delta }, updatedAt: null },
    options: { atomic: true },
    req,
  })
  if (!changed) return null
  const inventory = (changed as { inventory?: number | null }).inventory
  if (typeof inventory === 'number') return inventory
  // Estoque vazio é zero (`hasStock`), mas no banco vazio mais `delta` segue vazio: grava o
  // `delta`, só se ainda estiver vazio. Outro gravou no meio (sem transação): soma de novo, 1 vez.
  const filled = await req.payload.db.updateOne({
    collection,
    where: { and: [{ id: { equals: id } }, { inventory: { exists: false } }] },
    data: { inventory: delta, updatedAt: null },
    options: { atomic: true },
    req,
  })
  if (filled) return delta
  return retry ? sumStock(req, { collection, id }, delta, false) : null
}

/**
 * Lê o estoque da tabela principal com a linha travada até o commit da transação do `req` (um
 * UPDATE sem efeito, atômico, como `lockCart`): quem mais muda o estoque desse item ao mesmo
 * tempo (a venda, um ajuste) espera, e o que vem depois parte deste número. `null` se o item não
 * existe.
 */
export async function lockStock(req: PayloadRequest, ref: StockRef): Promise<number | null> {
  const row = await req.payload.db.updateOne({
    collection: ref.collection,
    where: { id: { equals: ref.id } },
    // Sem mudar nada, nem o `updatedAt` (o autosave do painel passa aqui a cada pausa).
    data: { inventory: { $inc: 0 }, updatedAt: null },
    options: { atomic: true },
    req,
  })
  return row ? ((row as { inventory?: number | null }).inventory ?? 0) : null
}

/**
 * Quanto a leitura do painel espera a linha travada, com todas as esperas da fila. Menos que os 10 s
 * da tela (`StockField`): quem desistiu não deixa um pedido no servidor segurando a linha da fila e
 * uma conexão do banco.
 */
const STOCK_READ_WAIT_MS = 5_000

/**
 * `lockStock` para a leitura do painel: espera a linha no máximo `STOCK_READ_WAIT_MS`. Passou do
 * prazo: lança, e a tela diz que não leu. Precisa da transação do `req`, que quem chama encerra.
 */
export async function readLockedStock(req: PayloadRequest, ref: StockRef): Promise<number | null> {
  const adapter = req.payload.db as unknown as PostgresAdapter
  const session = req.transactionID ? adapter.sessions?.[await req.transactionID] : undefined
  if (!session) throw new Error('Leitura do estoque sem transação do banco')
  // Não o `lock_timeout`: ele recomeça a cada um que prende a linha na nossa frente.
  await session.db.execute(sql.raw(`set local statement_timeout = ${STOCK_READ_WAIT_MS}`))
  return lockStock(req, ref)
}

/**
 * Grava o estoque na última versão do item (só a coluna do estoque; o resto da versão, datas
 * inclusive, fica). Sem versão (coleção sem rascunho ou item antigo), não faz nada.
 */
async function syncLatestVersion(
  req: PayloadRequest,
  { collection, id }: StockRef,
  inventory: number,
) {
  const { docs } = await req.payload.db.findVersions({
    collection,
    where: { and: [{ parent: { equals: id } }, { latest: { equals: true } }] },
    // A mesma ordem com que o salvar do painel lê a última versão (`getLatestCollectionVersion`).
    sort: '-updatedAt',
    limit: 1,
    pagination: false,
    req,
  })
  const latest = docs[0]
  if (!latest) return
  await req.payload.db.updateVersion({
    id: latest.id,
    collection,
    // Só o estoque: as datas ficam (o `latest` da próxima versão é decidido por elas). O tipo
    // pede a versão inteira; o banco grava só as colunas que vierem.
    versionData: { updatedAt: null, version: { inventory } } as never,
    returning: false,
    req,
  })
}

/**
 * Atualiza a vitrine, a home e o catálogo depois que o estoque mudou (P-1406). Depois do commit:
 * antes dele, a 1ª visita leria o número velho e o guardaria. Uma falha aqui não desfaz o que já
 * foi gravado: vai ao log e fica pendente, e a próxima chamada da fila pela rota (um pedido do
 * Next) revalida (`revalidatePendingStock`, P-1193). É o caso de fora de um pedido do Next (a
 * conferência periódica pelo `autoRun`, scripts), em que o Next não revalida.
 */
export function revalidateStock(req: PayloadRequest): void {
  if (req.context.disableRevalidate) return
  try {
    revalidateShowcase()
  } catch (error) {
    if (isOutsideNext(error)) {
      pending.showcase = true
      req.payload.logger.info({
        msg: 'Estoque mudou fora de um pedido do Next: a vitrine se atualiza na próxima chamada da fila',
        ...safeErrorFields(error),
      })
    } else {
      // Fica pendente também: a próxima chamada da fila tenta de novo.
      pending.showcase = true
      req.payload.logger.warn({
        msg: 'Estoque mudou, mas a vitrine não foi atualizada',
        ...safeErrorFields(error),
      })
    }
  }
}

/**
 * Revalida a vitrine que ficou pendente (`revalidateStock` fora de um pedido do Next). Roda a
 * cada vez que a fila confere a agenda (o `beforeSchedule` da conferência): pela rota, chamada
 * pelo agendador da hospedagem a cada minuto, é um pedido do Next e revalida; pelo `autoRun`,
 * não é, e segue pendente para a próxima. Fica no processo (o `autoRun` e a rota rodam no mesmo
 * servidor; na hospedagem sem servidor de pé, a fila só roda pela rota, que revalida na hora).
 */
export function revalidatePendingStock(req: PayloadRequest): void {
  if (!pending.showcase) return
  try {
    revalidateShowcase()
    pending.showcase = false
  } catch (error) {
    // Fora de um pedido do Next: segue pendente, sem log a cada minuto.
    if (!isOutsideNext(error)) {
      req.payload.logger.warn({
        msg: 'Vitrine pendente não foi atualizada: tenta de novo na próxima chamada da fila',
        ...safeErrorFields(error),
      })
    }
  }
}

const isOutsideNext = (error: unknown): boolean =>
  error instanceof Error && /static generation store missing/i.test(error.message)

/**
 * A revalidação pendente, no processo. Em `globalThis`: o Next pode carregar este módulo mais de
 * uma vez no mesmo servidor (camadas diferentes), e todas precisam ver a mesma marca.
 */
const PENDING_KEY = Symbol.for('setetoco.revalidarVitrinePendente')
const pending: { showcase: boolean } = ((globalThis as Record<symbol, unknown>)[PENDING_KEY] ??= {
  showcase: false,
}) as { showcase: boolean }
