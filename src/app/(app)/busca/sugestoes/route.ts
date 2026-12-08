import type { NextRequest } from 'next/server'
import { z } from 'zod'

import { searchSuggestions } from '@/lib/search/suggestions'
import { MAX_QUERY_CHARS } from '@/lib/search/terms'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { limitRoute } from '@/lib/rateLimit/route'

/**
 * Sugestões da paleta de busca do cabeçalho: `GET /busca/sugestoes?q=vela`
 * → `{ total, items }` (até 5 produtos publicados). Fora de `/api`: lá o
 * Payload responde `/api/search/:id` (coleção `search` do índice). Só GET; os
 * outros métodos o Next responde com 405. Limite de pedidos por IP: `limitRoute`.
 */

/** `q` como a `/shop` o lê (`parseCatalogParams`): texto, sem espaço nas pontas, até 64. */
const qSchema = z
  .string()
  .transform((q) => q.trim().slice(0, MAX_QUERY_CHARS).trimEnd())
  .catch('')

export async function GET(request: NextRequest): Promise<Response> {
  const limited = await limitRoute('search', request)
  if (limited) return limited
  const q = qSchema.parse(request.nextUrl.searchParams.get('q'))
  try {
    const body = await searchSuggestions(q)
    return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=30' } })
  } catch (error) {
    console.error('[search] não foi possível montar as sugestões da busca', safeErrorFields(error))
    return Response.json(
      { error: 'Não foi possível buscar agora.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
