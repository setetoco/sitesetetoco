import type { TaskConfig } from 'payload'

import { clearExpiredLimits } from '@/lib/rateLimit'

import { LIMITS_CLEANUP_TASK, PAYMENT_QUEUE } from './names'

/**
 * A limpeza da tabela dos limites (decisão 5 da parte 6, LGPD): a cada hora, as linhas vencidas
 * saem. Vai pela fila do pagamento, a única que roda sozinha (e, numa hospedagem sem servidor,
 * pelo agendador), em vez de só pelo timer da biblioteca, que não roda sem um servidor de pé.
 */
export const limitsCleanupTask: TaskConfig<typeof LIMITS_CLEANUP_TASK> = {
  slug: LIMITS_CLEANUP_TASK,
  label: 'Limpar os contadores vencidos dos limites',
  concurrency: { key: () => LIMITS_CLEANUP_TASK, exclusive: true },
  // Sem tentar de novo: a rodada seguinte vem em 1 h.
  retries: 0,
  outputSchema: [{ name: 'deleted', type: 'number', required: true }],
  schedule: [{ cron: '17 * * * *', queue: PAYMENT_QUEUE }],
  handler: async ({ req }) => ({ output: { deleted: await clearExpiredLimits(req.payload) } }),
}
