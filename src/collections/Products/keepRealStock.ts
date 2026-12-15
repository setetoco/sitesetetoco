import type { CollectionBeforeChangeHook } from 'payload'

import { lockStock, type StockCollection } from '@/lib/stock/stockWrite'

/**
 * Salvar pela API ou pelo painel (com conta) nunca muda o estoque (P-1141, P-1401). O painel
 * abre o item pela última versão (o rascunho), que pode guardar o estoque de antes de uma venda,
 * e salva o que abriu; o campo sem permissão de escrita também volta ao da versão. Por isso todo
 * salvar, publicar ou restaurar versão grava o número da tabela principal, lido com a linha
 * travada até o commit (a venda que chega ao mesmo tempo espera e baixa depois).
 *
 * O estoque muda só pelo "Ajustar estoque" (`stockEndpoints`) e pela venda (`incStock`). Criar
 * grava o número que vier: no painel, a tela "Criar" já grava o rascunho com 0 (autosave), e o
 * estoque inicial entra pelo ajuste, no histórico. Código do servidor sem conta (seed, scripts)
 * grava o que mandar.
 */
export const keepRealStock =
  (collection: StockCollection): CollectionBeforeChangeHook =>
  async ({ data, operation, originalDoc, req }) => {
    if (operation !== 'update' || !req.user) return data
    const id = Number((originalDoc as { id?: unknown } | undefined)?.id)
    if (!Number.isInteger(id)) return data
    const real = await lockStock(req, { collection, id })
    return real === null ? data : { ...data, inventory: real }
  }
