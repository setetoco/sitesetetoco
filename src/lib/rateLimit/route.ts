import configPromise from '@payload-config'
import { getPayload, type Payload } from 'payload'

import { consumeLimit, limitedResponse, type LimitName } from './index'

// Fora do `index.ts`: a config importa as coleções, que importam o `index.ts` (os hooks do limite).
/**
 * O limite numa rota da loja (fora de `/api`): `null` para seguir, ou a recusa pronta (429, ou
 * 503 no pedido sem IP da loja no ar).
 * Sem o Payload (banco fora na subida), segue: a rota responde o erro dela.
 */
export async function limitRoute(
  name: LimitName,
  request: Request,
  extra?: string,
): Promise<Response | null> {
  let payload: Payload
  try {
    payload = await getPayload({ config: configPromise })
  } catch {
    return null
  }
  const result = await consumeLimit(payload, name, request.headers, extra)
  return result.ok ? null : limitedResponse(result)
}
