import type { GlobalConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'

export const Footer: GlobalConfig = {
  slug: 'footer',
  label: 'Rodapé',
  access: {
    read: () => true,
    update: adminOnly,
  },
  fields: [],
}
