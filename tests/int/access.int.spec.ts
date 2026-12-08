import type { PayloadRequest } from 'payload'
import { describe, expect, test } from 'vitest'

import { adminOrPublishedStatus } from '@/access/adminOrPublishedStatus'
import { adminOrSelf } from '@/access/adminOrSelf'
import { customerOnlyFieldAccess } from '@/access/customerOnlyFieldAccess'
import { isAdmin } from '@/access/isAdmin'
import { isDocumentOwner } from '@/access/isDocumentOwner'
import { publicAccess } from '@/access/publicAccess'
import { checkRole } from '@/access/utilities'
import { Categories } from '@/collections/Categories'
import { Materials } from '@/collections/Materials'
import { Media } from '@/collections/Media'
import { Users } from '@/collections/Users'
import { Catalog } from '@/globals/Catalog'
import { Footer } from '@/globals/Footer'
import { Header } from '@/globals/Header'
import { Shipping } from '@/globals/Shipping'
import type { User } from '@/payload-types'

/**
 * Regras de acesso: uma só conferência de "é o dono da loja" (`isAdmin`), que serve para
 * coleção, global e campo, e uma só regra pública (`publicAccess`).
 */
const user = (roles: User['roles']) => ({ id: 1, email: 'a@b.c', roles }) as unknown as User
const asArgs = (u: User | null) => ({ req: { user: u } as unknown as PayloadRequest })

describe('checkRole', () => {
  test('acha o papel entre vários', () => {
    expect(checkRole(['admin'], user(['customer', 'admin']))).toBe(true)
  })
  test('sem o papel, sem papéis ou sem usuário: false', () => {
    expect(checkRole(['admin'], user(['customer']))).toBe(false)
    expect(checkRole(['admin'], user(null))).toBe(false)
    expect(checkRole(['admin'], null)).toBe(false)
    expect(checkRole(['admin'])).toBe(false)
  })
})

describe('isAdmin', () => {
  test('admin: true', () => {
    expect(isAdmin(asArgs(user(['admin'])))).toBe(true)
  })
  test('cliente e visitante: false', () => {
    expect(isAdmin(asArgs(user(['customer'])))).toBe(false)
    expect(isAdmin(asArgs(null))).toBe(false)
  })
})

describe('regras que filtram por documento', () => {
  const admin = asArgs(user(['admin']))
  const customer = asArgs(user(['customer']))
  const guest = asArgs(null)

  test('adminOrSelf: admin tudo, cliente só a própria conta, visitante nada', () => {
    expect(adminOrSelf(admin as never)).toBe(true)
    expect(adminOrSelf(customer as never)).toEqual({ id: { equals: 1 } })
    expect(adminOrSelf(guest as never)).toBe(false)
  })

  test('isDocumentOwner: admin tudo, cliente só o que é dele, visitante nada', () => {
    expect(isDocumentOwner(admin as never)).toBe(true)
    expect(isDocumentOwner(customer as never)).toEqual({ customer: { equals: 1 } })
    expect(isDocumentOwner(guest as never)).toBe(false)
  })

  test('adminOrPublishedStatus: admin tudo, o resto só publicado', () => {
    const published = { _status: { equals: 'published' } }
    expect(adminOrPublishedStatus(admin as never)).toBe(true)
    expect(adminOrPublishedStatus(customer as never)).toEqual(published)
    expect(adminOrPublishedStatus(guest as never)).toEqual(published)
  })

  test('customerOnlyFieldAccess: só o cliente', () => {
    expect(customerOnlyFieldAccess(customer as never)).toBe(true)
    expect(customerOnlyFieldAccess(admin as never)).toBe(false)
    expect(customerOnlyFieldAccess(guest as never)).toBe(false)
  })
})

describe('as coleções e globais usam as regras únicas', () => {
  test('escrita só do admin', () => {
    for (const config of [Categories, Materials, Media]) {
      expect(config.access?.create).toBe(isAdmin)
      expect(config.access?.update).toBe(isAdmin)
      expect(config.access?.delete).toBe(isAdmin)
    }
    for (const config of [Catalog, Footer, Header, Shipping]) {
      expect(config.access?.update).toBe(isAdmin)
    }
    expect(Shipping.access?.read).toBe(isAdmin)
    expect(Users.access?.admin).toBe(isAdmin)
  })

  test('leitura pública', () => {
    for (const config of [Categories, Materials, Media, Catalog, Footer, Header]) {
      expect(config.access?.read).toBe(publicAccess)
    }
  })

  test('papéis do usuário: campo só do admin', () => {
    const roles = Users.fields.find((f) => 'name' in f && f.name === 'roles')
    expect(roles && 'access' in roles ? roles.access : undefined).toEqual({
      create: isAdmin,
      read: isAdmin,
      update: isAdmin,
    })
  })
})
