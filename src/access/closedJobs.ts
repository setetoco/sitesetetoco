import type { SanitizedConfig } from 'payload'

/**
 * As tarefas da fila (`payload-jobs`) fechadas pela API a todos, também ao admin: elas mandam e-mail
 * e conferem pagamento, e só a loja as cria e lê (pela Local API). O Payload já as fecha por
 * padrão; aqui a regra é da loja, e uma versão nova dele não a muda em silêncio.
 */
export function closedJobs(config: SanitizedConfig): SanitizedConfig {
  const jobs = config.collections.find((c) => c.slug === 'payload-jobs')
  if (!jobs) throw new Error('A coleção payload-jobs não existe na config.')
  const closed = () => false
  jobs.access = { ...jobs.access, create: closed, read: closed, update: closed, delete: closed }
  return config
}
