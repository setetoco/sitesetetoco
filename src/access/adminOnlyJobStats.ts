import type { SanitizedConfig } from 'payload'

import { isAdmin } from '@/access/isAdmin'

/**
 * A agenda da fila (`payload-jobs-stats`, quando a conferência periódica rodou por último) só
 * para o admin. O Payload cria esse global na config já pronta, com acesso para qualquer conta
 * logada da coleção do painel (`users`, onde estão também as clientes): uma cliente mudaria a
 * data da última rodada e a conferência dos pagamentos não voltaria a ser agendada.
 */
export function adminOnlyJobStats(config: SanitizedConfig): SanitizedConfig {
  const stats = config.globals.find((g) => g.slug === 'payload-jobs-stats')
  if (!stats) throw new Error('O global payload-jobs-stats não existe na config.')
  stats.access = { ...stats.access, read: isAdmin, update: isAdmin, readVersions: isAdmin }
  return config
}
