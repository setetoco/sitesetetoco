import type { SanitizedConfig } from 'payload'

import { isAdmin } from '@/access/isAdmin'

/**
 * As travas de edição do painel (`payload-locked-documents`) só para o admin. O Payload cria
 * essa coleção depois dos plugins, com acesso para qualquer conta logada: uma cliente travaria
 * a edição de um produto para o dono da loja. Por isso a regra entra na config já pronta.
 */
export function adminOnlyDocumentLocks(config: SanitizedConfig): SanitizedConfig {
  const locks = config.collections.find((c) => c.slug === 'payload-locked-documents')
  if (!locks) throw new Error('A coleção payload-locked-documents não existe na config.')
  locks.access = {
    ...locks.access,
    create: isAdmin,
    delete: isAdmin,
    read: isAdmin,
    update: isAdmin,
  }
  return config
}
