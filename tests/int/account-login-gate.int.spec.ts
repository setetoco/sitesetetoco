// @vitest-environment node
import { getPayload } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * A porta das páginas da conta (parte 5, passo 7): a conta vem do login lido no servidor, nunca
 * da URL; sem login, "Entrar" e volta para a mesma página (com a busca dela).
 */
const nav = vi.hoisted(() => ({ auth: '' }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers(nav.auth ? { Authorization: nav.auth } : {}),
}))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`)
  },
}))

const { signedInOrLogin } = await import('@/components/Account/pageSetup')

const startedAt = new Date()
afterAll(() => deleteDocsCreatedSince(startedAt))

let token: string
let userId: number
beforeAll(async () => {
  const payload = await getPayload({ config })
  const email = `porta-${Date.now()}@exemplo.com.br`
  const user = await payload.create({
    collection: 'users',
    data: { email, password: 'senha-de-teste-longa', roles: ['customer'] },
  })
  userId = user.id
  token = (
    await payload.login({
      collection: 'users',
      data: { email, password: 'senha-de-teste-longa' },
    })
  ).token!
})

describe('signedInOrLogin', () => {
  test('sem login: vai a "Entrar", que volta para a página (com a busca)', async () => {
    nav.auth = ''
    await expect(signedInOrLogin('/orders?pagina=2')).rejects.toThrow(
      'REDIRECT /login?redirect=%2Forders%3Fpagina%3D2',
    )
  })

  test('com login: a conta do login', async () => {
    nav.auth = `JWT ${token}`
    const { user } = await signedInOrLogin('/orders')
    expect(user.id).toBe(userId)
  })
})
