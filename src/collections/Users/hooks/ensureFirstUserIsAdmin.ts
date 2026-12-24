import type { FieldHook } from 'payload'

import type { User } from '@/payload-types'

/**
 * A conta do dono, criada pela tela de primeiro acesso do painel (o campo `roles` só o admin muda;
 * este hook roda mesmo assim). Lê na transação do `req`, a mesma do cadastro. Na produção, ela é
 * criada antes de abrir a loja (P-2407).
 */
export const ensureFirstUserIsAdmin: FieldHook<User, User['roles']> = async ({
  operation,
  req,
  value,
}) => {
  // O cadastro público da loja nunca cria admin.
  if (operation !== 'create' || req.context.publicSignup) return value
  const { totalDocs } = await req.payload.count({ collection: 'users', req })
  const roles = value ?? []
  return totalDocs === 0 && !roles.includes('admin') ? [...roles, 'admin'] : value
}
