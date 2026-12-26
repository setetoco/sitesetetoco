// @vitest-environment node
import { globSync, readFileSync } from 'node:fs'

import { getPayload } from 'payload'
import type { ReactElement } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * A porta das páginas da conta (parte 5, passo 7): a conta vem do login lido no servidor, nunca
 * da URL; sem login, "Entrar" e volta para a mesma página (com a busca dela).
 */
const nav = vi.hoisted(() => ({ auth: '', cookies: [] as string[] }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers(nav.auth ? { Authorization: nav.auth } : {}),
  cookies: async () => ({ has: (name: string) => nav.cookies.includes(name) }),
}))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`)
  },
}))

const { redirectOf, signedInOrLogin } = await import('@/components/Account/pageSetup')
const { default: ConfirmationPage } = await import('@/app/(app)/checkout/confirmacao/[ref]/page')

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
    // Num banco sem contas, a 1ª viraria admin.
    context: { publicSignup: true },
  })
  userId = user.id
  token = (
    await payload.login({
      collection: 'users',
      data: { email, password: 'senha-de-teste-longa' },
    })
  ).token!
})

// Sem dizer de quem são os dados, a página de quem saiu em outra aba ficaria à vista.
test('toda página que só abre com login diz de qual conta são os dados (`PageOwner`)', () => {
  const pages = globSync('src/app/**/page.tsx').filter((file) =>
    readFileSync(file, 'utf8').includes('signedInOrLogin('),
  )
  expect(pages.length).toBeGreaterThanOrEqual(4)
  const silent = pages.filter(
    (file) => !readFileSync(file, 'utf8').includes('<PageOwner account={user.id} />'),
  )
  expect(silent).toEqual([])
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

  // "Sair" apertado e "Voltar" antes de o pedido chegar ao servidor: a sessão ainda vale, e a página
  // viria pronta, com os dados da conta (D-0091).
  describe('com o pedido de sair ainda aberto', () => {
    afterEach(() => {
      nav.cookies = []
      vi.unstubAllEnvs()
    })

    test.each([
      ['http://localhost:3000', 'sair_pedido'],
      ['https://loja.test', '__Host-sair_pedido'],
    ])('em %s, o cookie %s leva a /logout', async (url, name) => {
      vi.stubEnv('NEXT_PUBLIC_SERVER_URL', url)
      nav.auth = `JWT ${token}`
      nav.cookies = [name]
      await expect(signedInOrLogin('/orders')).rejects.toThrow('REDIRECT /logout')
    })

    test('em https, o cookie sem o prefixo, que um subdomínio grava, não conta', async () => {
      vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://loja.test')
      nav.auth = `JWT ${token}`
      nav.cookies = ['sair_pedido']
      expect((await signedInOrLogin('/orders')).user.id).toBe(userId)
    })
  })
})

// D-0093: a Confirmação só abre para quem entrou, e o login volta para a mesma compra.
describe('a Confirmação do checkout', () => {
  const REF = '0b9d4c4e-3f43-4d6e-9d55-1f0c3f9b7a10'
  const open = () => ConfirmationPage({ params: Promise.resolve({ ref: REF }) })
  /** O que a página manda ao navegador: de quem ela é e a referência, mais nada. */
  const sent = async () =>
    ((await open()).props as { children: ReactElement[] }).children.map(({ props }) => props)

  test('sem login: vai a "Entrar", e o destino depois de entrar é a mesma compra', async () => {
    nav.auth = ''
    const to = await open().then(
      () => '',
      (error: Error) => error.message,
    )
    expect(to).toMatch(/^REDIRECT \/login\?redirect=/)
    const redirect = new URL(to.slice('REDIRECT '.length), 'https://loja.test').searchParams.get(
      'redirect',
    )!
    expect(await redirectOf(Promise.resolve({ redirect }))).toBe(`/checkout/confirmacao/${REF}`)
  })

  // O `auth` do Payload engole a falha do banco e diz "sem conta": quem acabou de pagar iria a "Entrar".
  test('logada, com o banco fora: a página falha, nunca "Entrar"', async () => {
    nav.auth = `JWT ${token}`
    const payload = await getPayload({ config })
    const down = () => Promise.reject(new Error('banco indisponível'))
    const spies = [
      vi.spyOn(payload.db, 'findOne').mockImplementation(down),
      vi.spyOn(payload.db, 'find').mockImplementation(down),
    ]
    try {
      await expect(open()).rejects.toThrow('banco indisponível')
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })

  test('logada, e só a 1ª leitura do banco falha: a compra abre', async () => {
    nav.auth = `JWT ${token}`
    const payload = await getPayload({ config })
    const once = vi.spyOn(payload.db, 'findOne').mockRejectedValueOnce(new Error('caiu 1 vez'))
    try {
      expect(await sent()).toEqual([{ account: userId }, { reference: REF }])
      expect(once).toHaveBeenCalled()
    } finally {
      once.mockRestore()
    }
  })

  test('com login: a tela, só com a conta e a referência', async () => {
    nav.auth = `JWT ${token}`
    expect(await sent()).toEqual([{ account: userId }, { reference: REF }])
  })
})
