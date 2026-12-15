import type { CollectionBeforeOperationHook } from 'payload'

import { checkRole } from '@/access/utilities'

import { type LimitName, limitPayloadRequest } from './index'

/**
 * `beforeOperation` que gasta o limite `name` na criação vinda de fora. O admin no painel não
 * conta. (O carrinho conta na porta da `/api`, src/lib/http/apiGuard.ts.)
 */
export const limitWrites =
  (name: LimitName): CollectionBeforeOperationHook =>
  async ({ args, operation, req }) => {
    if (operation === 'create' && !checkRole(['admin'], req.user)) {
      await limitPayloadRequest(req, name)
    }
    return args
  }
