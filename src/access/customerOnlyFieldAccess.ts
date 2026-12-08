import type { FieldAccess } from 'payload'

import { checkRole } from '@/access/utilities'

/** Campo que só o cliente logado (papel `customer`) usa. */
export const customerOnlyFieldAccess: FieldAccess = ({ req: { user } }) =>
  checkRole(['customer'], user)
