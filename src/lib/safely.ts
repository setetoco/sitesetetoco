/** Roda uma busca de dados; se falhar, registra e devolve `null` para a página seguir sem o bloco. */
export async function safely<T>(
  label: string,
  fn: () => Promise<T>,
  log: (msg: string, err: unknown) => void = (msg, err) => console.error(msg, err),
): Promise<T | null> {
  try {
    return await fn()
  } catch (err) {
    log(`Falha ao carregar "${label}"`, err)
    return null
  }
}
