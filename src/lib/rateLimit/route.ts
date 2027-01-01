import configPromise from '@payload-config'
import { getPayload, type Payload } from 'payload'

import { signedInUser } from '@/lib/auth/signedInUser'
import { fromForeignSite } from '@/lib/http/foreignSite'
import type { User } from '@/payload-types'

import {
  consumeAccountLimit,
  consumeLimit,
  limitedResponse,
  type LimitName,
  OUTSIDE,
} from './index'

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

/**
 * O pedido que não passou na porta da rota (sem conta, de outro site, sem o anti-robô): gasta o
 * contador de fora do limite (`OUTSIDE`, P-2078), nunca o da cliente. Passou dele, a recusa do
 * limite; senão, `refusal`.
 */
export async function refuseOutside(
  name: LimitName,
  request: Request,
  refusal: Response,
): Promise<Response> {
  return (await limitRoute(name, request, OUTSIDE)) ?? refusal
}

export type SignedInGate =
  { ok: true; payload: Payload; user: User } | { ok: false; response: Response }

/**
 * A porta das rotas que só a dona logada usa (checkout, troca de e-mail, desistência e junção
 * do carrinho; P-2078, D-0098), antes de ler o corpo:
 * 1. de outro site (`foreignSite`, nas rotas que gravam só com o cookie) → `fail(403)`;
 * 2. sem login → `fail(401)`; os 2 gastam só o contador de fora do limite `ip`;
 * 3. com login, o limite `ip` da cliente e, se houver, o `account`, pela conta.
 * O erro do banco sobe (a rota responde 503).
 */
export async function signedInGate(
  request: Request,
  limits: { ip: LimitName; account?: LimitName; foreignSite?: boolean },
  fail: (status: number) => Response,
): Promise<SignedInGate> {
  const payload = await getPayload({ config: configPromise })
  if (limits.foreignSite && fromForeignSite(payload, request)) {
    return { ok: false, response: await refuseOutside(limits.ip, request, fail(403)) }
  }
  const user = await signedInUser(payload, request.headers)
  if (!user) return { ok: false, response: await refuseOutside(limits.ip, request, fail(401)) }
  const byIp = await consumeLimit(payload, limits.ip, request.headers)
  if (!byIp.ok) return { ok: false, response: limitedResponse(byIp) }
  if (limits.account) {
    const byAccount = await consumeAccountLimit(payload, limits.account, user.id)
    if (!byAccount.ok) return { ok: false, response: limitedResponse(byAccount) }
  }
  return { ok: true, payload, user }
}
