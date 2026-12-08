import type { Access } from 'payload'

import { isAdmin } from '@/access/isAdmin'

/** O admin vê tudo, inclusive rascunho; os outros, só o publicado. */
export const adminOrPublishedStatus: Access = ({ req }) =>
  isAdmin({ req }) || { _status: { equals: 'published' } }
