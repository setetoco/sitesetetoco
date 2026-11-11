import configPromise from '@payload-config'
import type { NextRequest } from 'next/server'
import { getPayload, type Where } from 'payload'
import { z } from 'zod'

import type { StockSnapshot } from '@/lib/cart/rules'
import { idOf } from '@/lib/product/stock'

/**
 * Estoque atual das linhas do carrinho: `GET /carrinho/estoque?produtos=1,2&variacoes=7`
 * → `{ produtos: { "1": 3, "2": 0 }, variacoes: { "7": 0 } }`. Depois de uma
 * ação que falhou, a linha mostra o limite certo (o `refreshCart()` do plugin
 * não serve para convidado). Todo id pedido volta: o publicado e fora da lixeira
 * com o estoque dele; rascunho, lixeira ou id que não existe com 0 (para a linha,
 * id ausente é só "não pedido"). A variação também responde 0 quando o produto
 * dela saiu de venda (rascunho, lixeira, apagado). Só id → estoque (a página de
 * produto já mostra o estoque). Só GET. Limite de pedidos: etapa 17.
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

/** Como o público lê: rascunho nunca entra, lixeira fica de fora (padrão do `find`). */
const asThePublicReads = {
  draft: false,
  overrideAccess: false,
  pagination: false,
  depth: 0,
} as const

const publishedIn = (ids: number[]): Where => ({
  and: [{ id: { in: ids } }, { _status: { equals: 'published' } }],
})

/** Todo id pedido, com o estoque de quem está à venda e 0 para o resto. */
const stockOfEach = (ids: number[], forSale: ReadonlyMap<number, number>) =>
  Object.fromEntries(ids.map((id) => [id, forSale.get(id) ?? 0]))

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
    const { produtos, variacoes } = query.data
    const variants =
      variacoes.length === 0
        ? []
        : (
            await payload.find({
              collection: 'variants',
              where: publishedIn(variacoes),
              ...asThePublicReads,
              select: { inventory: true, product: true },
            })
          ).docs
    // Uma consulta só de produtos: os pedidos e os donos das variações pedidas.
    const productIds = [
      ...new Set([...produtos, ...variants.flatMap(({ product }) => idOf(product) ?? [])]),
    ]
    const products =
      productIds.length === 0
        ? []
        : (
            await payload.find({
              collection: 'products',
              where: publishedIn(productIds),
              ...asThePublicReads,
              select: { inventory: true },
            })
          ).docs

    const productStock = new Map(products.map(({ id, inventory }) => [id, inventory ?? 0]))
    const variantStock = new Map(
      variants.flatMap(({ id, inventory, product }): [number, number][] => {
        const parent = idOf(product)
        return parent !== undefined && productStock.has(parent) ? [[id, inventory ?? 0]] : []
      }),
    )
    const body: StockSnapshot = {
      produtos: stockOfEach(produtos, productStock),
      variacoes: stockOfEach(variacoes, variantStock),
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
