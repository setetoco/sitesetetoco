import type { FieldHook } from 'payload'

import type { User } from '@/payload-types'

/**
 * O primeiro usuário do banco ganha o papel `admin` (o campo `roles` só o admin muda; este
 * hook roda mesmo assim). Conta na transação do `req`, a mesma do cadastro. Antes do
 * lançamento, o dono cria a conta dele antes de abrir o cadastro público (P-2407).
 */
export const ensureFirstUserIsAdmin: FieldHook<User, User['roles']> = async ({
  operation,
  req,
  value,
}) => {
  // O cadastro público da loja nunca cria admin, nem no banco vazio (o dono cria a conta dele
  // pelo painel antes de abrir a loja, P-2407).
  if (operation !== 'create' || req.context.publicSignup) return value
  const { totalDocs } = await req.payload.count({ collection: 'users', req })
  const roles = value ?? []
  return totalDocs === 0 && !roles.includes('admin') ? [...roles, 'admin'] : value
}
