import { safeErrorFields } from '@/lib/safeErrorFields'

type SafeLog = (msg: string, fields: ReturnType<typeof safeErrorFields>) => void

/**
 * Roda uma busca de dados; se falhar, registra (só nome e código do erro, como todo log do
 * servidor) e devolve `null` para a página seguir sem o bloco.
 */
export async function safely<T>(
  label: string,
  fn: () => Promise<T>,
  log: SafeLog = (msg, fields) => console.error(msg, fields),
): Promise<T | null> {
  try {
    return await fn()
  } catch (err) {
    log(`Falha ao carregar "${label}"`, safeErrorFields(err))
    return null
  }
}
