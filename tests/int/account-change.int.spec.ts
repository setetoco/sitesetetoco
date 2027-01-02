// @vitest-environment node
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { POST as changeRoute } from '@/app/(app)/conta/email/route'
import { POST as signupRoute } from '@/app/(app)/conta/cadastro/route'
import { POST as changeCodeRoute } from '@/app/(app)/conta/email/codigo/route'
import { CURRENT_PASSWORD_WRONG } from '@/collections/Users/hooks/requireCurrentPassword'
import { DO_NOT_SHARE } from '@/lib/auth/account'
import { EMAIL_CHANGE_EMAILS } from '@/lib/auth/emailChange'
import { ACCOUNT_MESSAGES } from '@/lib/auth/accountRoute'
import { CODE_MAX_ATTEMPTS, CODE_RESEND_INTERVAL_MS } from '@/lib/auth/emailCode'
import { LIMITS, resetRateLimiters, TOO_MANY_REQUESTS } from '@/lib/rateLimit'
import config from '@/payload.config'

import { HUMAN_TOKEN } from '../helpers/fakeSiteverify'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { cookieToken } from '../helpers/session'

// O `after` do Next: fora de um pedido ele lança (o trabalho roda na hora); um teste o troca para
// guardar o trabalho e rodar depois da resposta.
const outsideRequest = (_work: () => Promise<void>): void => {
  throw new Error('fora de um pedido')
}
const afterSpy = vi.hoisted(() => ({ run: null as null | ((work: () => Promise<void>) => void) }))
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (work: () => Promise<void>) => (afterSpy.run ?? outsideRequest)(work),
}))

/**
 * Parte 3.2 do checkout: a cliente troca a senha só com a senha atual, e o e-mail só com o
 * código mandado ao endereço novo (P-1144, S4, S7, S10; D-0047).
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-da-cliente-123'
let n = 0
const freshEmail = () => `troca-${Date.now()}-${++n}@exemplo.com.br`
const freshIp = () => `198.51.100.${++n % 250}`

const api = (method: string, path: string, body: unknown, token?: string, ip = freshIp()) =>
  handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/users${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': ip,
        ...(token ? { Authorization: `JWT ${token}` } : {}),
      },
      body: JSON.stringify(body),
    }),
  })
const login = (email: string, password: string, ip?: string) =>
  api('POST', '/login', { email, password }, undefined, ip)

const call = (
  route: (r: Request) => Promise<Response>,
  path: string,
  body: unknown,
  token?: string,
) =>
  route(
    new Request(`http://localhost:3000/conta/${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `JWT ${token}` } : {}),
      },
      body: JSON.stringify(body),
    }),
  )
const askChange = (body: unknown, token?: string) => call(changeRoute, 'email', body, token)
const confirmChange = (code: string, token?: string) =>
  call(changeCodeRoute, 'email/codigo', { code }, token)

type Mail = { to: string; subject: string; text: string }
let mails: Mail[]
const codeIn = (mail: Mail | undefined) => mail?.text.match(/^\d{6}$/m)?.[0]
function catchMail() {
  mails = []
  vi.spyOn(payload, 'sendEmail').mockImplementation(async (message) => {
    mails.push(message as Mail)
  })
}
const byEmail = (email: string) =>
  payload.db.findOne<{ id: number; email: string }>({
    collection: 'users',
    where: { email: { equals: email } },
  })

async function customer(password = PASSWORD) {
  const email = freshEmail()
  const { id } = await payload.create({
    collection: 'users',
    data: { name: 'Ana', email, password, roles: ['customer'] },
  })
  const token = cookieToken(await login(email, password))
  return { id, email, token }
}

beforeAll(async () => {
  payload = await getPayload({ config })
  // O admin nasce antes da cliente.
  await payload.create({
    collection: 'users',
    data: {
      email: `troca-admin-${Date.now()}@exemplo.com.br`,
      password: 'senha-do-admin-123456',
      roles: ['admin'],
    },
  })
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  resetRateLimiters()
  await (payload.db as unknown as PostgresAdapter).drizzle.execute(sql`delete from rate_limits`)
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('troca de senha pela conta (PATCH /api/users/:id)', () => {
  test('sem a senha atual ou com a errada: 400 com a frase, e a senha antiga segue valendo', async () => {
    const { id, email, token } = await customer()
    for (const body of [
      { password: 'senha-nova-da-ana-1' },
      { password: 'senha-nova-da-ana-1', currentPassword: 'nao-e-a-senha' },
    ]) {
      const res = await api('PATCH', `/${id}`, body, token)
      expect(res.status).toBe(400)
      expect(JSON.stringify(await res.json())).toContain(CURRENT_PASSWORD_WRONG)
    }
    expect((await login(email, PASSWORD)).status).toBe(200)
    expect((await login(email, 'senha-nova-da-ana-1')).status).toBe(401)
  })

  // Sem id na rota (por filtro), a regra é a mesma: a senha forte o bastante para a regra do
  // painel, que vale ali, ainda pede a senha atual.
  test('pelo filtro, sem id na rota: sem a senha atual ou com a errada, 400, e a senha antiga segue valendo', async () => {
    const { id, email, token } = await customer()
    const NEW = 'senha-nova-bem-comprida-da-ana-1'
    for (const body of [{ password: NEW }, { password: NEW, currentPassword: 'nao-e-a-senha' }]) {
      const res = await api('PATCH', `?where[id][equals]=${id}`, body, token)
      expect(res.status).toBe(400)
      expect(JSON.stringify(await res.json())).toContain(CURRENT_PASSWORD_WRONG)
    }
    expect((await login(email, PASSWORD)).status).toBe(200)
    expect((await login(email, NEW)).status).toBe(401)
  })

  test('com a senha atual: troca, e a nova entra', async () => {
    const { id, email, token } = await customer()
    const res = await api(
      'PATCH',
      `/${id}`,
      { password: 'senha-nova-da-ana-1', currentPassword: PASSWORD },
      token,
    )
    expect(res.status).toBe(200)
    expect((await login(email, 'senha-nova-da-ana-1')).status).toBe(200)
    expect((await login(email, PASSWORD)).status).toBe(401)
  })

  test('a senha de outra conta: o 403 do acesso, sem a regra da senha atual nem gastar o limite', async () => {
    const other = await customer()
    const { token } = await customer()
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    const ip = freshIp()
    for (let i = 0; i <= LIMITS.loginEmail.points; i++) {
      const res = await api('PATCH', `/${other.id}`, { password: 'senha-nova-da-ana-1' }, token, ip)
      expect(res.status).toBe(403)
      expect(JSON.stringify(await res.json())).not.toContain(CURRENT_PASSWORD_WRONG)
    }
    expect((await login(other.email, PASSWORD)).status).toBe(200)
  })

  // O Payload guarda só a sessão de quem trocou (P-1164: a da senha já está resolvida).
  test('trocada a senha, a sessão de outro aparelho sai; a de quem trocou segue', async () => {
    const { id, email, token } = await customer()
    const other = cookieToken(await login(email, PASSWORD))
    const me = async (t: string) => (await (await api('GET', '/me', undefined, t)).json()).user
    expect((await me(other))?.id).toBe(id)
    const body = { password: 'senha-nova-da-ana-1', currentPassword: PASSWORD }
    expect((await api('PATCH', `/${id}`, body, token)).status).toBe(200)
    expect(await me(other)).toBeNull()
    expect((await me(token))?.id).toBe(id)
  })

  // D-0052 (lote da parte 3, D1; P-1164): trocado o e-mail, só o aparelho que trocou segue
  // entrado, como na troca da senha (OWASP ASVS 5, V7.4.3).
  // Revisão do lote (D-0052): o e-mail só fala de WhatsApp quando a loja tem número real.
  test('o aviso da troca: o WhatsApp só com número real; sem ele, o site', () => {
    const site = 'https://loja.example'
    const none = EMAIL_CHANGE_EMAILS.changed(site, null).text
    expect(none).toContain(`fale agora com o atendimento da loja: ${site}`)
    expect(none).not.toContain('WhatsApp')
    const wa = 'https://wa.me/5521999990000'
    expect(EMAIL_CHANGE_EMAILS.changed(site, wa).text).toContain(
      `fale agora com o atendimento da loja pelo WhatsApp: ${wa}`,
    )
  })

  test('trocado o e-mail, a sessão de outro aparelho sai; a de quem trocou segue', async () => {
    const { id, email, token } = await customer()
    const other = cookieToken(await login(email, PASSWORD))
    const me = async (t: string) => (await (await api('GET', '/me', undefined, t)).json()).user
    expect((await me(other))?.id).toBe(id)
    const next = freshEmail()
    catchMail()
    expect((await askChange({ email: next, password: PASSWORD }, token)).status).toBe(200)
    expect((await confirmChange(codeIn(mails[0])!, token)).status).toBe(200)
    expect(await me(other)).toBeNull()
    expect((await me(token))?.id).toBe(id)
    expect((await me(token))?.email).toBe(next)
  })

  test('sem trocar a senha, nada é pedido (o nome muda)', async () => {
    const { id, token } = await customer()
    expect((await api('PATCH', `/${id}`, { name: 'Ana Maria' }, token)).status).toBe(200)
  })

  test('o admin troca a senha da cliente sem a atual dela', async () => {
    const { id, email } = await customer()
    const adminEmail = freshEmail()
    await payload.create({
      collection: 'users',
      data: { email: adminEmail, password: 'senha-do-admin-123456', roles: ['admin'] },
    })
    const token = cookieToken(await login(adminEmail, 'senha-do-admin-123456'))
    expect((await api('PATCH', `/${id}`, { password: 'senha-nova-da-ana-1' }, token)).status).toBe(
      200,
    )
    expect((await login(email, 'senha-nova-da-ana-1')).status).toBe(200)
  })

  // D-0052 (lote da parte 3, D3; P-1173): só a senha atual errada gasta o limite do login da
  // conta; a troca legítima, com a senha certa, devolve o que gastou.
  test('a troca com a senha atual certa não gasta o limite do login da conta', async () => {
    const { id, email, token } = await customer()
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    const ip = freshIp()
    let current = PASSWORD
    for (let i = 0; i <= LIMITS.loginEmail.points; i++) {
      const next = `senha-nova-da-ana-${i}`
      const body = { password: next, currentPassword: current }
      expect((await api('PATCH', `/${id}`, body, token, ip)).status).toBe(200)
      current = next
    }
    expect((await login(email, current, ip)).status).toBe(200)
  })

  test('cada tentativa gasta o limite do login da conta: adivinhar a senha atual por aqui para', async () => {
    const { id, token } = await customer()
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    const ip = freshIp()
    for (let i = 0; i < LIMITS.loginEmail.points; i++) {
      const body = { password: 'senha-nova-da-ana-1', currentPassword: `palpite-${i}` }
      expect((await api('PATCH', `/${id}`, body, token, ip)).status).toBe(400)
    }
    const last = await api(
      'PATCH',
      `/${id}`,
      { password: 'senha-nova-da-ana-1', currentPassword: PASSWORD },
      token,
      ip,
    )
    expect(last.status).toBe(429)
    expect(JSON.stringify(await last.json())).toContain(TOO_MANY_REQUESTS)
  })
})

describe('uma cliente não lê a conta de outra (GET /api/users)', () => {
  const read = (path: string, token?: string) =>
    handleEndpoints({
      config,
      request: new Request(`http://localhost:3000/api/users${path}`, {
        headers: {
          'x-forwarded-for': freshIp(),
          ...(token ? { Authorization: `JWT ${token}` } : {}),
        },
      }),
    })

  test('pelo id: a própria conta vem; a de outra responde como a que não existe, sem o e-mail dela', async () => {
    const me = await customer()
    const other = await customer()
    const mine = await read(`/${me.id}`, me.token)
    expect(mine.status).toBe(200)
    expect(((await mine.json()) as { email: string }).email).toBe(me.email)

    const theirs = await read(`/${other.id}`, me.token)
    const missing = await read('/2147483000', me.token)
    expect(theirs.status).toBe(missing.status)
    expect([403, 404]).toContain(theirs.status)
    const text = await theirs.text()
    expect(text).toBe(await missing.text())
    expect(text).not.toContain(other.email)
  })

  test('pela lista, também com filtro pelo e-mail da outra: só a própria conta', async () => {
    const me = await customer()
    const other = await customer()
    for (const [query, expected] of [
      ['?limit=100', [me.id]],
      [`?where[email][equals]=${encodeURIComponent(other.email)}`, []],
    ] as const) {
      const res = await read(query, me.token)
      expect(res.status).toBe(200)
      const { docs } = (await res.json()) as { docs: { id: number; email: string }[] }
      expect(docs.map((doc) => doc.id)).toEqual(expected)
      expect(JSON.stringify(docs)).not.toContain(other.email)
    }
  })

  test('sem login: nenhuma conta, nem pelo id nem pela lista', async () => {
    const other = await customer()
    const byId = await read(`/${other.id}`)
    expect([401, 403, 404]).toContain(byId.status)
    expect(await byId.text()).not.toContain(other.email)
    const list = await read('?limit=100')
    expect(await list.text()).not.toContain(other.email)
  })
})

describe('o que a cliente muda na própria conta (PATCH /api/users/:id)', () => {
  type Row = Record<string, unknown> & { id: number }
  const row = async (id: number) =>
    (await payload.db.findOne<Row>({ collection: 'users', where: { id: { equals: id } } }))!

  // A trava de edição do painel (5 minutos por documento aberto) fica desligada em `users`: com
  // ela, a conta aberta no painel pelo dono recusava o nome e a senha que a cliente salva.
  test('a conta aberta no painel pelo dono não trava a cliente: ela salva o nome', async () => {
    const { id, token } = await customer()
    const owner = await payload.find({
      collection: 'users',
      where: { roles: { contains: 'admin' } },
      limit: 1,
    })
    // A trava como o painel a grava ao abrir o documento. Se o Payload passar a recusá-la, tanto faz.
    await payload
      .create({
        collection: 'payload-locked-documents',
        data: {
          document: { relationTo: 'users', value: id },
          user: { relationTo: 'users', value: owner.docs[0]!.id },
        } as never,
      })
      .catch(() => undefined)
    expect((await api('PATCH', `/${id}`, { name: 'Ana Maria' }, token)).status).toBe(200)
  })

  // A regra do e-mail da loja vale também no campo da conta (o painel e a API, que só o admin usa).
  test.each([
    // Um endereço que o campo do Payload aceita e a regra da loja recusa.
    ['fora da regra da loja', 'ana&bia@exemplo.com.br'],
    ['comprido demais', `${'a'.repeat(250)}@exemplo.com.br`],
  ])('conta criada pelo admin com e-mail %s: recusada, nada criado', async (_case, email) => {
    const adminEmail = freshEmail()
    await payload.create({
      collection: 'users',
      data: { email: adminEmail, password: 'senha-do-admin-123456', roles: ['admin'] },
    })
    const token = cookieToken(await login(adminEmail, 'senha-do-admin-123456'))
    const res = await api('POST', '', { email, password: PASSWORD, roles: ['customer'] }, token)
    expect(res.status).toBe(400)
    expect(await byEmail(email)).toBeNull()
  })

  test('o admin troca o e-mail de uma conta por um fora da regra da loja: recusado, e o e-mail fica', async () => {
    const { id, email } = await customer()
    const adminEmail = freshEmail()
    await payload.create({
      collection: 'users',
      data: { email: adminEmail, password: 'senha-do-admin-123456', roles: ['admin'] },
    })
    const token = cookieToken(await login(adminEmail, 'senha-do-admin-123456'))
    const res = await api('PATCH', `/${id}`, { email: 'ana&bia@exemplo.com.br' }, token)
    expect(res.status).toBe(400)
    expect((await row(id)).email).toBe(email)
  })

  // A regra vale para o e-mail que entra ou muda: a conta gravada antes dela com um endereço que
  // ela recusa segue salvando o resto e criando a senha nova pelo link.
  test('conta já gravada com um e-mail fora da regra: salva o nome e troca a senha pelo link', async () => {
    const { id, token } = await customer()
    const odd = `ana&bia-${Date.now()}@exemplo.com.br`
    await payload.db.updateOne({ collection: 'users', id, data: { email: odd } })
    expect((await api('PATCH', `/${id}`, { name: 'Ana Maria' }, token)).status).toBe(200)
    const reset = await payload.forgotPassword({
      collection: 'users',
      data: { email: odd },
      disableEmail: true,
    })
    const res = await api('POST', '/reset-password', {
      token: reset,
      password: 'senha-nova-do-link-1',
    })
    expect(res.status).toBe(200)
  })

  test('a data de criação: o pedido não a muda', async () => {
    const { id, token } = await customer()
    const before = (await row(id)).createdAt
    const res = await api('PATCH', `/${id}`, { createdAt: '2001-01-01T00:00:00.000Z' }, token)
    expect(res.status).toBe(200)
    expect((await row(id)).createdAt).toEqual(before)
  })

  // O nome que a cliente troca passa pela regra das telas (a do cadastro e da Entrega).
  test.each([
    ['vazio', ''],
    ['só de espaços', '   '],
    ['só com o primeiro nome', 'Maria'],
    ['com uma parte sem letra', 'Maria 2'],
    ['com emoji', 'Ana Silva🌿'],
    ['com 81 caracteres', `Maria ${'a'.repeat(75)}`],
    ['que não é texto', null],
  ])('nome %s: recusado, e o nome da conta fica', async (_case, name) => {
    const { id, token } = await customer()
    expect((await api('PATCH', `/${id}`, { name }, token)).status).toBe(400)
    expect((await row(id)).name).toBe('Ana')
  })

  test('nome e sobrenome com 80 caracteres: salva', async () => {
    const { id, token } = await customer()
    const name = `Maria ${'a'.repeat(74)}`
    expect((await api('PATCH', `/${id}`, { name }, token)).status).toBe(200)
    expect((await row(id)).name).toBe(name)
  })

  test('a conta com um nome de antes da regra (uma palavra) segue salvando o resto, e o nome fica', async () => {
    const { id, token } = await customer()
    const body = { name: 'Ana', password: 'senha-nova-da-ana-1', currentPassword: PASSWORD }
    expect((await api('PATCH', `/${id}`, body, token)).status).toBe(200)
    expect((await row(id)).name).toBe('Ana')
    // sem o nome no pedido também: o Payload confere o campo com o que está gravado
    const again = { password: 'senha-nova-da-ana-2', currentPassword: 'senha-nova-da-ana-1' }
    expect((await api('PATCH', `/${id}`, again, token)).status).toBe(200)
  })

  // Cada campo que só o servidor grava, mandado pela dona da conta: o pedido não o muda.
  test.each<[string, Record<string, unknown>]>([
    ['o papel', { roles: ['admin'] }],
    ['o e-mail por confirmar', { emailUnconfirmed: true }],
    ['o código do e-mail', { emailCode: { hash: 'x', attempts: 3, sentInWindow: 7 } }],
    ['a troca de e-mail', { emailChange: { email: 'outra@exemplo.com.br', hash: 'x' } }],
    ['a cota do "esqueci a senha"', { passwordReset: { sentInWindow: 7 } }],
    ['o resumo da senha', { hash: 'x', salt: 'y' }],
    ['o link de senha nova', { resetPasswordToken: 'x', resetPasswordExpiration: '2999-01-01' }],
    ['as sessões', { sessions: [] }],
  ])('%s: o pedido não muda', async (_case, body) => {
    const { id, token } = await customer()
    const before = await row(id)
    await api('PATCH', `/${id}`, body, token)
    const after = await row(id)
    for (const field of Object.keys(body)) expect(after[field]).toEqual(before[field])
  })
})

describe('troca de e-mail (POST /conta/email e /conta/email/codigo)', () => {
  test('sem login: 401', async () => {
    expect((await askChange({ email: freshEmail(), password: PASSWORD })).status).toBe(401)
    expect((await confirmChange('123456')).status).toBe(401)
  })

  // O `auth` do Payload engole a falha do banco e diz "sem conta": a cliente logada leria
  // "Entre na sua conta para continuar." (P-1323).
  test.each([
    [
      'o pedido da troca',
      (token: string) => askChange({ email: freshEmail(), password: PASSWORD }, token),
    ],
    ['o código da troca', (token: string) => confirmChange('123456', token)],
  ])('o banco falha ao ler a conta, em %s: 503, nunca "sem login"', async (_case, ask) => {
    const { token } = await customer()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const down = () => Promise.reject(new Error('banco fora'))
    vi.spyOn(payload.db, 'find').mockImplementation(down)
    vi.spyOn(payload.db, 'findOne').mockImplementation(down)
    const res = await ask(token)
    vi.restoreAllMocks()
    expect(res.status).toBe(503)
  })

  test('senha atual errada: 400 com a frase, nada sai', async () => {
    const { token } = await customer()
    catchMail()
    const res = await askChange({ email: freshEmail(), password: 'nao-e-a-senha' }, token)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: CURRENT_PASSWORD_WRONG, field: 'password' })
    expect(mails).toHaveLength(0)
  })

  test('com a senha: o código vai ao endereço novo; o e-mail só muda com ele, e o antigo é avisado', async () => {
    const { id, email, token } = await customer()
    const next = freshEmail()
    catchMail()
    const res = await askChange({ email: next.toUpperCase(), password: PASSWORD }, token)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(mails).toHaveLength(1)
    expect(mails[0]!.to).toBe(next)
    // O aviso contra golpe (D-0052).
    expect(mails[0]!.text).toContain(DO_NOT_SHARE)
    expect((await byEmail(email))?.id).toBe(id)
    const ok = await confirmChange(codeIn(mails[0])!, token)
    expect(ok.status).toBe(200)
    expect((await byEmail(next))?.id).toBe(id)
    expect(await byEmail(email)).toBeNull()
    expect(mails[1]).toMatchObject({ to: email })
    expect(codeIn(mails[1])).toBeUndefined()
    // Diz onde pedir ajuda: o atendimento da loja (D-0052).
    expect(mails[1]!.text).toContain('fale agora com o atendimento da loja')
    expect((await login(next, PASSWORD)).status).toBe(200)
    // O código é gasto.
    expect((await confirmChange(codeIn(mails[0])!, token)).status).toBe(400)
  })

  test('endereço que já tem conta: a mesma resposta, nada sai e nada muda', async () => {
    const { id, email, token } = await customer()
    const other = await customer()
    catchMail()
    const res = await askChange({ email: other.email, password: PASSWORD }, token)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(mails).toHaveLength(0)
    expect((await confirmChange('123456', token)).status).toBe(400)
    expect((await byEmail(email))?.id).toBe(id)
  })

  test('endereço com dona e sem dona deixam o mesmo rastro na conta de quem pede (cota e troca pendente)', async () => {
    const { token } = await customer()
    const taken = await customer()
    catchMail()
    const later = (k: number) =>
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + k * (CODE_RESEND_INTERVAL_MS + 1_000))
    // Um pedido livre, com código.
    await askChange({ email: freshEmail(), password: PASSWORD }, token)
    const freeCode = codeIn(mails[0])!
    // Depois do minuto, um endereço com dona: gasta o minuto e troca a pendente, como o livre.
    later(1)
    await askChange({ email: taken.email, password: PASSWORD }, token)
    vi.mocked(Date.now).mockRestore()
    later(1)
    await askChange({ email: freshEmail(), password: PASSWORD }, token)
    vi.mocked(Date.now).mockRestore()
    expect(mails).toHaveLength(1)
    expect((await confirmChange(freeCode, token)).status).toBe(400)
  })

  test('o cadastro alheio com o e-mail da dona ("já tem conta") não gasta a cota da troca', async () => {
    const { email, token } = await customer()
    catchMail()
    const start = Date.now()
    for (let i = 0; i < 6; i++) {
      vi.spyOn(Date, 'now').mockReturnValue(start + i * (CODE_RESEND_INTERVAL_MS + 1_000))
      await signupRoute(
        new Request('http://localhost:3000/conta/cadastro', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Outra',
            email,
            password: 'outra-senha-456',
            turnstileToken: HUMAN_TOKEN,
          }),
        }),
      )
    }
    vi.mocked(Date.now).mockRestore()
    const before = mails.length
    await askChange({ email: freshEmail(), password: PASSWORD }, token)
    expect(mails).toHaveLength(before + 1)
  })

  test('trocado o e-mail, o link do "esqueci a senha" que foi ao antigo não vale mais', async () => {
    const { email, token } = await customer()
    const resetToken = await payload.forgotPassword({
      collection: 'users',
      data: { email },
      disableEmail: true,
    })
    catchMail()
    await askChange({ email: freshEmail(), password: PASSWORD }, token)
    expect((await confirmChange(codeIn(mails[0])!, token)).status).toBe(200)
    const reset = await api('POST', '/reset-password', {
      token: resetToken,
      password: 'senha-do-link-antigo-1',
    })
    expect(reset.status).toBeGreaterThanOrEqual(400)
  })

  test('banco fora na troca: 503, nunca "código errado"', async () => {
    const { token } = await customer()
    catchMail()
    await askChange({ email: freshEmail(), password: PASSWORD }, token)
    const real = payload.db.updateOne.bind(payload.db)
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if ((args.data as { email?: unknown }).email) throw new Error('banco fora')
      return real(args)
    })
    const res = await confirmChange(codeIn(mails[0])!, token)
    expect(res.status).toBe(503)
  })

  test('endereço com cadastro por confirmar (de qualquer pessoa): o código sai; com ele, o e-mail troca e a conta por confirmar some', async () => {
    const { id, token } = await customer()
    const next = freshEmail()
    // Alguém cadastra o endereço e nunca confirma: ele não fica preso a essa conta.
    const squatter = await payload.create({
      collection: 'users',
      data: { email: next, password: 'senha-de-quem-ocupa-1', emailUnconfirmed: true },
      context: { publicSignup: true },
    })
    catchMail()
    expect((await askChange({ email: next, password: PASSWORD }, token)).status).toBe(200)
    expect(mails.map((mail) => mail.to)).toEqual([next])
    expect((await confirmChange(codeIn(mails[0])!, token)).status).toBe(200)
    expect((await byEmail(next))?.id).toBe(id)
    expect(
      await payload.db.findOne({ collection: 'users', where: { id: { equals: squatter.id } } }),
    ).toBeNull()
  })

  test('a conta por confirmar só sai com a troca confirmada: código errado não apaga nada', async () => {
    const { token } = await customer()
    const next = freshEmail()
    const squatter = await payload.create({
      collection: 'users',
      data: { email: next, password: 'senha-de-quem-ocupa-1', emailUnconfirmed: true },
      context: { publicSignup: true },
    })
    catchMail()
    await askChange({ email: next, password: PASSWORD }, token)
    const wrong = codeIn(mails[0]) === '000000' ? '111111' : '000000'
    expect((await confirmChange(wrong, token)).status).toBe(400)
    expect((await byEmail(next))?.id).toBe(squatter.id)
  })

  test('a troca falha no meio (banco): a conta por confirmar fica, e o e-mail não muda', async () => {
    const { id, email, token } = await customer()
    const next = freshEmail()
    const squatter = await payload.create({
      collection: 'users',
      data: { email: next, password: 'senha-de-quem-ocupa-1', emailUnconfirmed: true },
      context: { publicSignup: true },
    })
    catchMail()
    await askChange({ email: next, password: PASSWORD }, token)
    const real = payload.db.updateOne.bind(payload.db)
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) =>
      (args.data as { email?: string }).email === next
        ? Promise.reject(new Error('banco fora'))
        : real(args),
    )
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect((await confirmChange(codeIn(mails[0])!, token)).status).toBe(503)
    expect((await byEmail(next))?.id).toBe(squatter.id)
    expect((await byEmail(email))?.id).toBe(id)
  })

  test('o pedido com a senha atual certa não gasta o limite do login da conta (D-0052)', async () => {
    const { email, token } = await customer()
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    const ip = freshIp()
    catchMail()
    const ask = () =>
      changeRoute(
        new Request('http://localhost:3000/conta/email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-forwarded-for': ip,
            Authorization: `JWT ${token}`,
          },
          body: JSON.stringify({ email: freshEmail(), password: PASSWORD }),
        }),
      )
    // Até o limite da própria troca (por conta, o menor: `emailChangeAccount`); o do login da conta
    // fica inteiro.
    for (let i = 0; i < LIMITS.emailChangeAccount.points; i++) {
      expect((await ask()).status).toBe(200)
    }
    for (let i = 0; i < LIMITS.loginEmail.points; i++)
      expect((await login(email, PASSWORD, ip)).status).toBe(200)
  })

  test('cada senha atual errada gasta o limite do login da conta: adivinhar por aqui para', async () => {
    const { email, token } = await customer()
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    const ip = freshIp()
    const ask = (password: string) =>
      changeRoute(
        new Request('http://localhost:3000/conta/email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-forwarded-for': ip,
            Authorization: `JWT ${token}`,
          },
          body: JSON.stringify({ email: freshEmail(), password }),
        }),
      )
    for (let i = 0; i < LIMITS.loginEmail.points; i++)
      expect((await ask(`palpite-${i}`)).status).toBe(400)
    // O limite do login da conta acabou: nem a senha certa entra deste IP.
    expect((await login(email, PASSWORD, ip)).status).toBe(429)
  })

  test('o endereço ganha dona entre o pedido e o código: não troca', async () => {
    const { id, email, token } = await customer()
    const next = freshEmail()
    catchMail()
    await askChange({ email: next, password: PASSWORD }, token)
    await payload.create({ collection: 'users', data: { email: next, password: PASSWORD } })
    const res = await confirmChange(codeIn(mails[0])!, token)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: ACCOUNT_MESSAGES.wrongCode })
    expect((await byEmail(email))?.id).toBe(id)
  })

  test(`código errado: o mesmo 400; depois de ${CODE_MAX_ATTEMPTS} erros nem o certo vale`, async () => {
    const { token } = await customer()
    catchMail()
    await askChange({ email: freshEmail(), password: PASSWORD }, token)
    const code = codeIn(mails[0])!
    const wrong = code === '000000' ? '111111' : '000000'
    for (let i = 0; i < CODE_MAX_ATTEMPTS; i++) {
      expect((await confirmChange(wrong, token)).status).toBe(400)
    }
    expect((await confirmChange(code, token)).status).toBe(400)
  })

  test('o código de uma conta não troca o e-mail de outra', async () => {
    const a = await customer()
    const b = await customer()
    catchMail()
    await askChange({ email: freshEmail(), password: PASSWORD }, a.token)
    const codeA = codeIn(mails[0])!
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + CODE_RESEND_INTERVAL_MS + 1_000)
    await askChange({ email: freshEmail(), password: PASSWORD }, b.token)
    vi.mocked(Date.now).mockRestore()
    const codeB = codeIn(mails[1])!
    if (codeA !== codeB) expect((await confirmChange(codeA, b.token)).status).toBe(400)
    expect((await byEmail(b.email))?.id).toBe(b.id)
  })

  test('a resposta sai antes do trabalho: nada é procurado nem enviado até o `after` rodar', async () => {
    const { token } = await customer()
    const works: (() => Promise<void>)[] = []
    afterSpy.run = (work) => void works.push(work)
    try {
      catchMail()
      const res = await askChange({ email: freshEmail(), password: PASSWORD }, token)
      expect(res.status).toBe(200)
      expect(works).toHaveLength(1)
      expect(mails).toHaveLength(0)
      await works[0]!()
      expect(mails).toHaveLength(1)
    } finally {
      afterSpy.run = null
    }
  })
})
