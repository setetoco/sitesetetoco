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
 * É a única escrita do estoque: a venda (`settle.ts`) e o "Ajustar estoque" do painel passam por
 * aqui. O número novo vai também à última versão do item: o painel abre o produto por ela (o
 * rascunho), e assim nunca mostra o estoque de antes (P-1141, P-1401).
 */
export async function incStock(
  req: PayloadRequest,
  { collection, id }: StockRef,
  delta: number,
): Promise<number | null> {
  const changed = await req.payload.db.updateOne({
    collection,
    where: {
      and: [
        { id: { equals: id } },
        ...(delta < 0 ? [{ inventory: { greater_than_equal: -delta } }] : []),
      ],
    },
    data: { inventory: { $inc: delta } },
    options: { atomic: true },
    req,
  })
  if (!changed) return null
  const inventory = (changed as { inventory?: number | null }).inventory ?? 0
  await syncLatestVersion(req, { collection, id }, inventory)
  return inventory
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
    // Só o estoque: as datas ficam (o `latest` da próxima versão é decidido por elas).
    versionData: { updatedAt: null, version: { inventory } } as never,
    returning: false,
    req,
  })
}

/**
 * Atualiza a vitrine, a home e o catálogo depois que o estoque mudou (P-1406). Depois do commit:
 * antes dele, a 1ª visita leria o número velho e o guardaria. Uma falha aqui não desfaz o que já
 * foi gravado: só vai ao log. Fora de um pedido do Next (a conferência periódica pelo `autoRun`,
 * scripts) não há como revalidar: a vitrine expira sozinha (P-1193).
 */
export function revalidateStock(req: PayloadRequest): void {
  if (req.context.disableRevalidate) return
  try {
    revalidateShowcase()
  } catch (error) {
    const outsideNext =
      error instanceof Error && /static generation store missing/i.test(error.message)
    if (outsideNext) {
      req.payload.logger.info({
        msg: 'Estoque mudou fora de um pedido do Next: a vitrine se atualiza quando expirar',
        ...safeErrorFields(error),
      })
    } else {
      req.payload.logger.warn({
        msg: 'Estoque mudou, mas a vitrine não foi atualizada',
        ...safeErrorFields(error),
      })
    }
  }
}
