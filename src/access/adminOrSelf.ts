import type { Access } from 'payload'

import { isAdmin } from '@/access/isAdmin'

/** O admin, ou o próprio usuário logado (só a conta dele). Visitante: nada. */
export const adminOrSelf: Access = ({ req }) => {
  if (isAdmin({ req })) return true
  return req.user ? { id: { equals: req.user.id } } : false
}
