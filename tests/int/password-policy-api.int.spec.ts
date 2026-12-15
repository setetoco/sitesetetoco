// @vitest-environment node
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, onTestFinished, test, vi } from 'vitest'

import { PASSWORD_MESSAGES } from '@/lib/auth/passwordPolicy'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * A regra da senha pela API REST de verdade (o caminho do site e do painel): conta criada pelo admin, troca de
 * senha da própria conta e nova senha do "esqueci a senha". A regra em si:
 * tests/int/password-policy.int.spec.ts.
 */
let payload: Payload
let adminEmail: string
let adminId: number | string
const startedAt = new Date()
const GOOD = 'vela-azul-de-sete-dias'
let n = 0
const freshEmail = () => `senha-${Date.now()}-${++n}@exemplo.com.br`
// Um IP por pedido (bloco /64 sorteado, da faixa de documentação), como os outros testes da API:
// com os limites ligados, o cadastro daqui nunca divide o contador "sem IP" com outro pedido.
const group = () => Math.floor(Math.random() * 0x10000).toString(16)
const freshIp = () => `2001:db8:${group()}:${group()}::1`

const call = (method: string, path: string, body: unknown, token?: string) =>
  handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/users${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': freshIp(),
        ...(token ? { Authorization: `JWT ${token}` } : {}),
      },
      body: JSON.stringify(body),
    }),
  })

const expectRefused = async (response: Response, message: string) => {
  expect(response.status).toBe(400)
  expect(JSON.stringify(await response.json())).toContain(message)
}

const countByEmail = async (email: string) =>
  (await payload.count({ collection: 'users', where: { email: { equals: email } } })).totalDocs

beforeAll(async () => {
  payload = await getPayload({ config })
  // O admin nasce antes: num banco vazio o primeiro usuário vira admin (regra do painel).
  adminEmail = freshEmail()
  adminId = (
    await payload.create({
      collection: 'users',
      data: { email: adminEmail, password: GOOD, roles: ['admin'] },
    })
  ).id
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('regra da senha pela API REST', () => {
  test('conta de cliente criada pelo admin (POST /api/users): curta e comum recusadas, nada criado; 8 caracteres bons passam', async () => {
    // O cadastro da cliente é a rota da loja (tests/int/account-signup.int.spec.ts); pela API, só o admin.
    const login = await call('POST', '/login', { email: adminEmail, password: GOOD })
    const { token } = (await login.json()) as { token: string }
    const short = freshEmail()
    await expectRefused(
      await call('POST', '', { email: short, password: 'curta' }, token),
      PASSWORD_MESSAGES.tooShort(8),
    )
    expect(await countByEmail(short)).toBe(0)

    const common = freshEmail()
    await expectRefused(
      await call('POST', '', { email: common, password: '12345678' }, token),
      PASSWORD_MESSAGES.common,
    )
    expect(await countByEmail(common)).toBe(0)

    const ok = freshEmail()
    expect((await call('POST', '', { email: ok, password: 'vela-azul' }, token)).status).toBe(201)
    expect(await countByEmail(ok)).toBe(1)
  })

  test('troca de senha da própria conta: curta recusada, a antiga segue valendo', async () => {
    const email = freshEmail()
    const user = await payload.create({
      collection: 'users',
      data: { email, password: GOOD, roles: ['customer'] },
    })
    const login = await call('POST', '/login', { email, password: GOOD })
    const { token } = (await login.json()) as { token: string }

    await expectRefused(
      await call('PATCH', `/${user.id}`, { password: 'curta' }, token),
      PASSWORD_MESSAGES.tooShort(8),
    )
    // em lote (sem id na rota), a mesma conta: a regra do painel, sem brecha
    await expectRefused(
      await call('PATCH', `?where[id][equals]=${user.id}`, { password: 'curta' }, token),
      PASSWORD_MESSAGES.tooShort(15),
    )
    expect((await call('POST', '/login', { email, password: GOOD })).status).toBe(200)
  })

  test('admin trocando a própria senha: 15 caracteres; 13 recusados', async () => {
    const login = await call('POST', '/login', { email: adminEmail, password: GOOD })
    const { token } = (await login.json()) as { token: string }
    await expectRefused(
      await call('PATCH', `/${adminId}`, { password: 'vela-azul-123' }, token),
      PASSWORD_MESSAGES.tooShort(15),
    )
  })

  test('1º admin pela tela de primeiro acesso (first-register): a regra do painel, 15', async () => {
    // O banco de teste já tem usuários: finge o banco vazio só nas 2 leituras que decidem isso,
    // a do Payload (existe alguém?) e a da regra (contagem). Se o Payload um dia criar o 1º
    // usuário sem o `req` de fora (Local API), a regra seria pulada e isto reprova.
    const exists = vi.spyOn(payload.db, 'findOne').mockResolvedValueOnce(null)
    const count = vi.spyOn(payload, 'count').mockResolvedValueOnce({ totalDocs: 0 })
    onTestFinished(() => {
      exists.mockRestore()
      count.mockRestore()
    })
    const email = freshEmail()
    await expectRefused(
      await call('POST', '/first-register', { email, password: 'vela-azul' }),
      PASSWORD_MESSAGES.tooShort(15),
    )
    expect(exists).toHaveBeenCalledTimes(1)
    expect(await countByEmail(email)).toBe(0)
  })

  test('estranho tentando a senha de outra conta: 403 do acesso, sem dizer nada da regra', async () => {
    const response = await call('PATCH', `/${adminId}`, { password: 'vela-azul' })
    expect(response.status).toBe(403)
    expect(JSON.stringify(await response.json())).not.toContain('caracteres')
  })

  test('nova senha do "esqueci a senha": comum recusada; boa passa', async () => {
    const email = freshEmail()
    await payload.create({
      collection: 'users',
      data: { email, password: GOOD, roles: ['customer'] },
    })
    const token = await payload.forgotPassword({
      collection: 'users',
      data: { email },
      disableEmail: true,
    })
    await expectRefused(
      await call('POST', '/reset-password', { token, password: 'password1' }),
      PASSWORD_MESSAGES.common,
    )
    expect((await call('POST', '/login', { email, password: GOOD })).status).toBe(200)
    expect(
      (await call('POST', '/reset-password', { token, password: 'outra-vela-azul' })).status,
    ).toBe(200)
  })

  test('"esqueci a senha" com token que não existe: a recusa do token, sem a regra da senha', async () => {
    const response = await call('POST', '/reset-password', { token: 'f'.repeat(40), password: '1' })
    expect(response.status).toBe(403)
    expect(JSON.stringify(await response.json())).not.toContain('caracteres')
  })
})
