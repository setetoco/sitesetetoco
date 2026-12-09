import { ValidationError } from 'payload'
import { describe, expect, test, vi } from 'vitest'

import { enforcePasswordPolicy } from '@/collections/Users/hooks/enforcePasswordPolicy'
import { COMMON_PASSWORDS } from '@/lib/auth/commonPasswords'
import { PASSWORD_MESSAGES, passwordProblem } from '@/lib/auth/passwordPolicy'

// Senha mínima (D-0034, P-1705): 15 caracteres no painel, 8 na conta da cliente, até 64, sem
// senha comum. O servidor confere no cadastro, na troca e na nova senha do "esqueci a senha".
const customer = { admin: false, email: 'maria@exemplo.com.br' }
const admin = { admin: true, email: 'dono@exemplo.com.br' }

describe('passwordProblem', () => {
  test('cliente: 8 caracteres bastam; 7 não', () => {
    expect(passwordProblem('vela-azul', customer)).toBeNull()
    expect(passwordProblem('ve1a-az', customer)).toBe(PASSWORD_MESSAGES.tooShort(8))
  })

  test('painel: 15 caracteres; 14 não', () => {
    expect(passwordProblem('vela azul de 7d', admin)).toBeNull()
    expect(passwordProblem('vela azul de 7', admin)).toBe(PASSWORD_MESSAGES.tooShort(15))
  })

  test('conta caracteres (pontos do Unicode), não bytes: acento e emoji valem 1', () => {
    expect(passwordProblem('ação-mãe', customer)).toBeNull()
    expect(passwordProblem('🔥🔥🔥🔥🔥🔥🔥', customer)).toBe(PASSWORD_MESSAGES.tooShort(8))
  })

  test('tamanho na senha como veio e na normalizada: 1 caractere que vira 18 não passa', () => {
    // 'ﷺ' (1 ponto) vira 18 no NFKC: a guardada é a que veio, então conta a menor
    expect(passwordProblem('ﷺ', admin)).toBe(PASSWORD_MESSAGES.tooShort(15))
    expect(passwordProblem(`${'a1'.repeat(25)}ﷺ`, customer)).toBe(PASSWORD_MESSAGES.tooLong)
  })

  test('até 64 caracteres; 65 não', () => {
    expect(passwordProblem('a1'.repeat(32), customer)).toBeNull()
    expect(passwordProblem(`${'a1'.repeat(32)}b`, customer)).toBe(PASSWORD_MESSAGES.tooLong)
  })

  test('senha comum, com qualquer maiúscula: recusa', () => {
    for (const common of ['12345678', 'Password', 'SENHA123', 'flamengo', 'setetoco123']) {
      expect(passwordProblem(common, customer), common).toBe(PASSWORD_MESSAGES.common)
    }
    expect(COMMON_PASSWORDS.size).toBeGreaterThan(2000)
    // só as de 8 ou mais (as menores já caem no tamanho)
    expect(
      [...COMMON_PASSWORDS].every((word) => word.length >= 8 && word === word.toLowerCase()),
    ).toBe(true)
  })

  test('o próprio e-mail ou o nome dele: recusa', () => {
    expect(passwordProblem('maria@exemplo.com.br', customer)).toBe(PASSWORD_MESSAGES.common)
    expect(passwordProblem('MARIA@exemplo.com.br', customer)).toBe(PASSWORD_MESSAGES.common)
    expect(passwordProblem('dono@exemplo.com.br', { ...admin, email: 'dono@exemplo.com.br' })).toBe(
      PASSWORD_MESSAGES.common,
    )
    const longName = { admin: false, email: 'mariadasgracas@exemplo.com.br' }
    expect(passwordProblem('MariaDasGracas', longName)).toBe(PASSWORD_MESSAGES.common)
  })
})

/** Um `req` de fora (REST) com o Payload falso: usuários pelo id, pelo token e a contagem. */
type FakeUser = { id: number; roles: string[]; email: string; token?: string; expires?: string }
type TokenWhere = {
  resetPasswordToken: { equals: string }
  resetPasswordExpiration?: { greater_than: string }
}
function fakeReq({
  users = [] as FakeUser[],
  api = 'REST' as 'REST' | 'local',
  user = undefined as FakeUser | undefined,
} = {}) {
  const payload = {
    count: vi.fn(async () => ({ totalDocs: users.length })),
    findByID: vi.fn(async ({ id }: { id: number }) => users.find((user) => user.id === id) ?? null),
    db: {
      findOne: vi.fn(
        async ({ where }: { where: TokenWhere }) =>
          users.find(
            (user) =>
              user.token === where.resetPasswordToken.equals &&
              // sem o filtro do prazo, o token vencido também é achado
              (!where.resetPasswordExpiration ||
                (user.expires ?? '9999') > where.resetPasswordExpiration.greater_than),
          ) ?? null,
      ),
    },
  }
  return { payload, payloadAPI: api, user, t: (key: string) => key } as never
}

const run = async (
  operation: string,
  args: Record<string, unknown>,
  req = fakeReq(),
): Promise<unknown> => enforcePasswordPolicy({ args: { ...args, req }, operation, req } as never)

async function problemOf(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError)
    return (error as ValidationError).data.errors.map(({ path, message }) => ({ path, message }))
  }
  return null
}

describe('enforcePasswordPolicy (hook beforeOperation de Users)', () => {
  const someone = { id: 1, roles: ['customer'], email: 'ana@exemplo.com.br', token: 'tok-ana' }
  const owner = { id: 2, roles: ['admin'], email: 'dono@exemplo.com.br', token: 'tok-dono' }

  test('cadastro de cliente: 8 bastam; curta recusa no campo password', async () => {
    const req = fakeReq({ users: [owner] })
    expect(
      await problemOf(run('create', { data: { email: 'x@y.br', password: 'vela-azul' } }, req)),
    ).toBeNull()
    expect(
      await problemOf(run('create', { data: { email: 'x@y.br', password: 'curta' } }, req)),
    ).toEqual([{ path: 'password', message: PASSWORD_MESSAGES.tooShort(8) }])
  })

  test('1º usuário (vira admin) e conta criada como admin: 15', async () => {
    const empty = fakeReq()
    expect(
      await problemOf(
        run('create', { data: { email: 'dono@y.br', password: 'vela-azul' } }, empty),
      ),
    ).toEqual([{ path: 'password', message: PASSWORD_MESSAGES.tooShort(15) }])
    const req = fakeReq({ users: [owner] })
    expect(
      await problemOf(
        run('create', { data: { email: 'b@y.br', password: 'vela-azul', roles: ['admin'] } }, req),
      ),
    ).toEqual([{ path: 'password', message: PASSWORD_MESSAGES.tooShort(15) }])
  })

  test('troca de senha: vale o perfil da conta (e o novo, se vier); sem senha no pedido, nada', async () => {
    const req = fakeReq({ users: [someone, owner], user: owner })
    expect(
      await problemOf(run('update', { id: 1, data: { password: 'vela-azul' } }, req)),
    ).toBeNull()
    expect(await problemOf(run('update', { id: 2, data: { password: 'vela-azul' } }, req))).toEqual(
      [{ path: 'password', message: PASSWORD_MESSAGES.tooShort(15) }],
    )
    expect(
      await problemOf(
        run('update', { id: 1, data: { password: 'vela-azul', roles: ['admin'] } }, req),
      ),
    ).toEqual([{ path: 'password', message: PASSWORD_MESSAGES.tooShort(15) }])
    expect(await problemOf(run('update', { id: 2, data: { name: 'Dono' } }, req))).toBeNull()
    // o e-mail da conta conta, mesmo sem vir no pedido
    expect(
      await problemOf(run('update', { id: 1, data: { password: 'ana@exemplo.com.br' } }, req)),
    ).toEqual([{ path: 'password', message: PASSWORD_MESSAGES.common }])
    // id que não existe: a regra do painel
    expect(
      await problemOf(run('update', { id: 99, data: { password: 'vela-azul' } }, req)),
    ).toEqual([{ path: 'password', message: PASSWORD_MESSAGES.tooShort(15) }])
  })

  test('a própria cliente trocando a senha dela: a regra da conta', async () => {
    const req = fakeReq({ users: [someone, owner], user: someone })
    expect(await problemOf(run('update', { id: 1, data: { password: 'curta' } }, req))).toEqual([
      { path: 'password', message: PASSWORD_MESSAGES.tooShort(8) },
    ])
  })

  test('estranho (sem login ou outra conta): nada é conferido nem lido; o acesso do Payload recusa', async () => {
    // Responder pela regra contaria se a conta do id é de admin ou qual é o e-mail dela.
    for (const user of [undefined, someone]) {
      const req = fakeReq({ users: [someone, owner], user })
      expect(
        await problemOf(run('update', { id: 2, data: { password: 'dono@exemplo.com.br' } }, req)),
      ).toBeNull()
      expect(
        (req as { payload: { findByID: ReturnType<typeof vi.fn> } }).payload.findByID,
      ).not.toHaveBeenCalled()
    }
  })

  test('troca em lote (sem id): a regra do painel, a mais forte, para quem for (sem procurar conta, nada vaza)', async () => {
    for (const user of [owner, someone, undefined]) {
      const req = fakeReq({ users: [someone], user })
      expect(
        await problemOf(
          run('update', { where: { id: { equals: 1 } }, data: { password: '123' } }, req),
        ),
      ).toEqual([{ path: 'password', message: PASSWORD_MESSAGES.tooShort(15) }])
    }
  })

  test('nova senha do "esqueci a senha": o perfil da dona do token', async () => {
    const req = fakeReq({ users: [someone, owner] })
    expect(
      await problemOf(
        run('resetPassword', { data: { token: 'tok-ana', password: 'vela-azul' } }, req),
      ),
    ).toBeNull()
    expect(
      await problemOf(
        run('resetPassword', { data: { token: 'tok-dono', password: 'vela-azul' } }, req),
      ),
    ).toEqual([{ path: 'password', message: PASSWORD_MESSAGES.tooShort(15) }])
  })

  test('"esqueci a senha" sem token, com token que não existe ou vencido: nada da regra (o Payload recusa o token; a resposta não conta se ele vale nem de quem é)', async () => {
    const expired = { ...someone, id: 3, token: 'tok-velho', expires: '2000-01-01T00:00:00.000Z' }
    const req = fakeReq({ users: [someone, owner, expired] })
    for (const data of [
      { password: '123' },
      { token: 'nada', password: '123' },
      { token: 'tok-velho', password: '123' },
    ])
      expect(await problemOf(run('resetPassword', { data }, req))).toBeNull()
  })

  test('login e leitura não passam pela regra; a Local API (servidor, seed, testes) também não', async () => {
    expect(await problemOf(run('login', { data: { email: 'a@b.br', password: 'x' } }))).toBeNull()
    const local = fakeReq({ api: 'local' })
    expect(
      await problemOf(run('create', { data: { email: 'a@b.br', password: 'x' } }, local)),
    ).toBeNull()
  })

  test('devolve os args (o Payload segue com eles)', async () => {
    const args = { data: { email: 'x@y.br', password: 'vela-azul' } }
    const req = fakeReq({ users: [owner] })
    expect(await run('create', args, req)).toMatchObject(args)
  })
})
