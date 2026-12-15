import { createHash, timingSafeEqual } from 'node:crypto'

import type { PayloadRequest } from 'payload'

import { isAdmin } from '@/access/isAdmin'

/**
 * Quem roda a fila pela rota `/api/payload-jobs/run`: o admin, ou o agendador da hospedagem
 * com `Authorization: Bearer <CRON_SECRET>`. O padrão do Payload deixa qualquer conta da
 * coleção de login rodar, e a cliente está nela. Sem `CRON_SECRET`, só o admin. A comparação
 * é de tempo constante (pelo hash, que iguala os tamanhos).
 */
export function canRunJobs({ req }: { req: PayloadRequest }): boolean {
  return isAdmin({ req }) || hasCronSecret(req.headers)
}

/**
 * O pedido traz `Authorization: Bearer <CRON_SECRET>`? Sem `CRON_SECRET`, nunca. Também na porta
 * da `/api` (src/lib/http/apiGuard.ts): o agendador não gasta o limite de leitura por IP.
 */
export function hasCronSecret(headers: Headers): boolean {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return false
  const given = headers.get('authorization') ?? ''
  return sameText(given, `Bearer ${secret}`)
}

const digest = (text: string) => createHash('sha256').update(text).digest()

function sameText(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b))
}
