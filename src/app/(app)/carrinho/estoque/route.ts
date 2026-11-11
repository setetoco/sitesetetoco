import configPromise from '@payload-config'
import type { NextRequest } from 'next/server'
import { getPayload } from 'payload'
import { z } from 'zod'

import type { StockSnapshot } from '@/lib/cart/rules'

/**
 * Estoque atual das linhas do carrinho: `GET /carrinho/estoque?produtos=1,2&variacoes=7`
 * → `{ produtos: { "1": 3, "2": 0 }, variacoes: { "7": 0 } }`. Depois de uma
 * ação que falhou, a linha mostra o limite certo (o `refreshCart()` do plugin
 * não serve para convidado). Todo id pedido volta: o publicado e fora da lixeira
 * com o estoque dele; rascunho, lixeira ou id que não existe com 0 (para a linha,
 * id ausente é só "não pedido"). Só id → estoque (a página de produto já mostra
 * o estoque). Só GET. Limite de pedidos: etapa 17.
 */

/** No máximo tantos ids por pedido (produtos + variações). */
const MAX_IDS = 50
/** O maior id do banco (coluna `integer` do Postgres): acima disso, a consulta falharia. */
const MAX_ID = 2_147_483_647

/** Lista de ids separados por vírgula: inteiros positivos; vazio ou ausente = nenhum. */
const idList = z
  .string()
  .nullable()
  .transform((value) => (value ? value.split(',') : []))
  .pipe(
    z.array(
      z
        .string()
        .regex(/^[1-9]\d*$/)
        .transform(Number)
        .pipe(z.number().max(MAX_ID)),
    ),
  )

const querySchema = z
  .object({ produtos: idList, variacoes: idList })
  .refine(({ produtos, variacoes }) => produtos.length + variacoes.length <= MAX_IDS)

const noStore = { 'Cache-Control': 'no-store' }

export async function GET(request: NextRequest): Promise<Response> {
  const params = request.nextUrl.searchParams
  const query = querySchema.safeParse({
    produtos: params.get('produtos'),
    variacoes: params.get('variacoes'),
  })
  if (!query.success) {
    return Response.json(
      { error: `Peça até ${MAX_IDS} ids, números inteiros maiores que zero.` },
      { status: 400, headers: noStore },
    )
  }

  try {
    const payload = await getPayload({ config: configPromise })
    // como o público lê: rascunho nunca entra, lixeira fica de fora (padrão do `find`)
    const inventoryOf = async (collection: 'products' | 'variants', ids: number[]) => {
      if (ids.length === 0) return {}
      const { docs } = await payload.find({
        collection,
        where: { and: [{ id: { in: ids } }, { _status: { equals: 'published' } }] },
        draft: false,
        overrideAccess: false,
        pagination: false,
        depth: 0,
        select: { inventory: true },
      })
      const forSale = new Map(docs.map(({ id, inventory }) => [id, inventory ?? 0]))
      return Object.fromEntries(ids.map((id) => [id, forSale.get(id) ?? 0]))
    }
    const { produtos, variacoes } = query.data
    const body: StockSnapshot = {
      produtos: await inventoryOf('products', produtos),
      variacoes: await inventoryOf('variants', variacoes),
    }
    return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=10' } })
  } catch (error) {
    console.error('[cart] não foi possível ler o estoque do carrinho', error)
    return Response.json(
      { error: 'Não foi possível ler o estoque agora.' },
      { status: 500, headers: noStore },
    )
  }
}
