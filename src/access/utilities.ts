import type { User } from '@/payload-types'

/** O usuário tem ao menos um dos papéis pedidos. Sem usuário ou sem papel: `false`. */
export const checkRole = (roles: User['roles'] = [], user?: User | null): boolean =>
  Boolean(user?.roles?.some((role) => roles?.includes(role)))
