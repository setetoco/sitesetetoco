import type { PayloadRequest } from 'payload'

import { checkRole } from '@/access/utilities'

/**
 * O dono da loja (papel `admin`). Uma conferência só, que serve de regra de coleção, de
 * global e de campo: as três recebem `{ req }`, e um `boolean` vale para todas.
 */
export const isAdmin = ({ req }: { req: PayloadRequest }): boolean =>
  checkRole(['admin'], req.user)
