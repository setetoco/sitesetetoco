import { type Access, type Endpoint, Forbidden, type SanitizedConfig } from 'payload'

import { isAdmin } from '@/access/isAdmin'

const SLUG = 'payload-preferences'

/** Só o admin, com a regra do Payload por dentro (cada conta só as próprias preferências). */
const adminOnly =
  (own: Access): Access =>
  (args) =>
    isAdmin(args) && own(args)

const adminOnlyRoute = (endpoint: Endpoint): Endpoint => ({
  ...endpoint,
  handler: (req) => {
    if (!isAdmin({ req })) throw new Forbidden(req.t)
    return endpoint.handler(req)
  },
})

/**
 * As preferências do painel (`payload-preferences`: colunas, filtros, menu) só para o admin. O
 * Payload cria essa coleção depois dos plugins, para qualquer conta logada da coleção do painel
 * (`users`, onde estão também as clientes). Por isso a regra entra na config já pronta: na coleção
 * e em todas as rotas dela, porque as da chave (`/api/payload-preferences/:key`) vão direto ao
 * banco, sem a regra da coleção. O painel as lê e grava também pela Local API, que não passa por
 * aqui.
 */
export function adminOnlyPreferences(config: SanitizedConfig): SanitizedConfig {
  const preferences = config.collections.find((c) => c.slug === SLUG)
  if (!preferences) throw new Error(`A coleção ${SLUG} não existe na config.`)
  const { read, update, delete: remove } = preferences.access
  preferences.access = {
    ...preferences.access,
    create: isAdmin,
    read: adminOnly(read),
    update: adminOnly(update),
    delete: adminOnly(remove),
  }
  preferences.endpoints = (preferences.endpoints || []).map(adminOnlyRoute)
  return config
}
