import configPromise from '@payload-config'
import { getPayload, type Payload } from 'payload'

import { consumeLimit, type LimitName, tooManyResponse } from './index'

// Fora do `index.ts`: a config importa as coleções, que importam o `index.ts` (os hooks do limite).
/**
 * O limite numa rota da loja (fora de `/api`): `null` para seguir, ou a resposta 429 pronta.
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
  return result.ok ? null : tooManyResponse(result.retryAfter)
}
