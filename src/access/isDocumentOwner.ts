import type { Access } from 'payload'

import { isAdmin } from '@/access/isAdmin'

/** O admin, ou o cliente logado dono do documento (campo `customer`). Visitante: nada. */
export const isDocumentOwner: Access = ({ req }) => {
  if (isAdmin({ req })) return true
  return req.user ? { customer: { equals: req.user.id } } : false
}
