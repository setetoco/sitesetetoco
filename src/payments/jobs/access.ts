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
  if (isAdmin({ req })) return true
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return false
  const given = req.headers.get('authorization') ?? ''
  return sameText(given, `Bearer ${secret}`)
}

const digest = (text: string) => createHash('sha256').update(text).digest()

function sameText(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b))
}
