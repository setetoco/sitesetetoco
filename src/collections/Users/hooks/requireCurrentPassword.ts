import { type CollectionBeforeOperationHook, ValidationError } from 'payload'

import { checkRole } from '@/access/utilities'
import { normalizeEmail } from '@/lib/auth/account'
import { passwordMatches } from '@/lib/auth/password'
import { limitPayloadRequest, refundLimit } from '@/lib/rateLimit'

/** Texto para a cliente. */
export const CURRENT_PASSWORD_WRONG = 'Senha atual incorreta.'

/**
 * A cliente troca a própria senha só com a senha atual (`currentPassword` no corpo; P-1144, S7):
 * quem pegou a sessão aberta não toma a conta. A senha atual errada gasta o limite do login da
 * conta (IP + e-mail), para não ser adivinhada por aqui; a certa devolve o que gastou (D-0052).
 * O admin troca sem ela (o painel do Payload não a pede; as 2 etapas do admin são a P-1705). A Local API (servidor, seed,
 * testes) não recebe senha digitada. O campo não existe na coleção: o Payload não o grava.
 */
export const requireCurrentPassword: CollectionBeforeOperationHook = async ({
  args,
  operation,
  req,
}) => {
  if (operation !== 'update') return args
  const data = (args as { data?: { password?: unknown; currentPassword?: unknown } }).data
  if (!data) return args
  const current = data.currentPassword
  if (req.payloadAPI === 'local' || typeof data.password !== 'string' || data.password === '')
    return args
  if (!req.user || checkRole(['admin'], req.user)) return args
  // A senha de outra conta: o acesso responde 403, sem a regra nem o limite da senha atual.
  const id = (args as { id?: number | string }).id
  if (id !== undefined && String(id) !== String(req.user.id)) return args
  const self = await req.payload.db.findOne<{
    id: number
    email: string
    hash?: string
    salt?: string
  }>({ collection: 'users', where: { id: { equals: req.user.id } }, req })
  if (!self) return args
  const limitKey = normalizeEmail(self.email)
  await limitPayloadRequest(req, 'loginEmail', limitKey)
  if (typeof current !== 'string' || !(await passwordMatches(self, current))) {
    throw new ValidationError(
      {
        collection: 'users',
        errors: [
          { label: 'Senha atual', path: 'currentPassword', message: CURRENT_PASSWORD_WRONG },
        ],
      },
      req.t,
    )
  }
  if (req.headers) await refundLimit(req.payload, 'loginEmail', req.headers, limitKey)
  return args
}
