import { type CollectionBeforeOperationHook, type PayloadRequest, ValidationError } from 'payload'

import { passwordProblem } from '@/lib/auth/passwordPolicy'
import type { User } from '@/payload-types'

type Data = { email?: unknown; password?: unknown; roles?: unknown; token?: unknown }
type Account = { admin: boolean; email?: string | null }

const hasAdmin = (roles: unknown) => Array.isArray(roles) && roles.includes('admin')
const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

/**
 * A conta que vai receber a senha: painel (admin) ou cliente, e o e-mail dela. Na dúvida, a regra
 * do painel, a mais forte: troca em lote (sem id) ou conta que não existe. Token do "esqueci a
 * senha" que não existe ou venceu: nenhuma (`undefined`); o Payload o recusa logo depois, e a
 * regra antes dele contaria se o token vale e se é de admin.
 */
async function accountFor(
  operation: string,
  args: { id?: number | string; data: Data },
  req: PayloadRequest,
): Promise<Account | undefined> {
  const { data } = args
  if (operation === 'create') {
    // A conta do dono (ensureFirstUserIsAdmin): a regra do painel.
    const first = (await req.payload.count({ collection: 'users', req })).totalDocs === 0
    return { admin: first || hasAdmin(data.roles), email: text(data.email) }
  }
  if (operation === 'resetPassword') {
    if (typeof data.token !== 'string') return undefined
    // Como o próprio resetPassword do Payload: o token é campo oculto, lido direto no banco.
    const owner = await req.payload.db.findOne<User>({
      collection: 'users',
      where: {
        resetPasswordExpiration: { greater_than: new Date().toISOString() },
        resetPasswordToken: { equals: data.token },
      },
      req,
    })
    return owner ? { admin: hasAdmin(owner.roles), email: owner.email } : undefined
  }
  const user =
    args.id !== undefined
      ? await req.payload.findByID({
          collection: 'users',
          id: args.id,
          depth: 0,
          disableErrors: true,
          req,
        })
      : undefined
  if (!user) return { admin: true }
  return {
    admin: hasAdmin(user.roles) || hasAdmin(data.roles),
    email: text(data.email) ?? user.email,
  }
}

const mayUpdate = (req: PayloadRequest, id: number | string | undefined) =>
  hasAdmin(req.user?.roles) || (id !== undefined && String(req.user?.id) === String(id))

/**
 * Senha mínima no servidor (src/lib/auth/passwordPolicy.ts) no cadastro, na troca de senha (conta
 * e painel) e na nova senha do "esqueci a senha". Só pedidos de fora: a Local API (seed,
 * testes, código do servidor) não recebe senha digitada por ninguém.
 */
export const enforcePasswordPolicy: CollectionBeforeOperationHook = async ({
  args,
  operation,
  req,
}) => {
  if (req.payloadAPI === 'local') return args
  if (operation !== 'create' && operation !== 'update' && operation !== 'resetPassword') return args
  const typed = args as { id?: number | string; data?: Data }
  const password = typed.data?.password
  if (typeof password !== 'string' || password === '') return args
  // A troca só é conferida para quem pode fazê-la: o admin ou a dona da conta. O acesso do
  // Payload vem depois deste hook; responder pela regra antes dele contaria a um estranho se a
  // conta de um id é de admin ou qual é o e-mail dela. A troca em lote (sem id) não procura conta
  // nenhuma: vale a regra do painel para quem for (a cliente só alcança a própria conta).
  if (operation === 'update' && typed.id !== undefined && !mayUpdate(req, typed.id)) return args
  const account = await accountFor(operation, { id: typed.id, data: typed.data! }, req)
  if (!account) return args
  const problem = passwordProblem(password, account)
  if (problem) {
    throw new ValidationError(
      { collection: 'users', errors: [{ label: 'Senha', path: 'password', message: problem }] },
      req.t,
    )
  }
  return args
}
