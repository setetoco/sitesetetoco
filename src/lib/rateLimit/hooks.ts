import type { CollectionBeforeOperationHook } from 'payload'

import { checkRole } from '@/access/utilities'

import { type LimitName, limitPayloadRequest } from './index'

/**
 * `beforeOperation` que gasta o limite `name` na criação (e na edição, com `onUpdate`) vinda de
 * fora. O admin no painel não conta.
 */
export const limitWrites =
  (name: LimitName, { onUpdate = false } = {}): CollectionBeforeOperationHook =>
  async ({ args, operation, req }) => {
    const write = operation === 'create' || (onUpdate && operation === 'update')
    if (write && !checkRole(['admin'], req.user)) await limitPayloadRequest(req, name)
    return args
  }
