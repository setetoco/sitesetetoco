import { checkRole } from '@/access/utilities'
import type { User } from '@/payload-types'

/** Para onde vai quem entrou: o admin, sem destino pedido (a conta da cliente), vai ao painel. */
export const destinationFor = (user: Pick<User, 'roles'>, redirect: string) =>
  redirect === '/account' && checkRole(['admin'], user as User) ? '/admin' : redirect
