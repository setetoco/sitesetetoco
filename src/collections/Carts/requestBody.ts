import type { PayloadRequest } from 'payload'

/**
 * Corpo do POST sem consumi-lo (o handler do plugin lê o original depois): o já lido
 * (`req.data`), ou uma cópia do pedido. Ilegível → `null`; sem como ler → `undefined`.
 */
export async function bodyOf(
  req: PayloadRequest,
): Promise<Record<string, unknown> | null | undefined> {
  if (req.data) return req.data
  if (!req.clone) return undefined
  try {
    return (await req.clone().json()) as Record<string, unknown>
  } catch {
    return null
  }
}
