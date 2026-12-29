// @vitest-environment node
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { MISSING_EMAIL, RESET_TTL_MS } from '@/lib/auth/passwordReset'
import { ROBOT } from '@/lib/turnstileMessages'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { HUMAN_TOKEN, siteverified } from '../helpers/fakeSiteverify'
import { sessionToken } from '../helpers/session'

// O `after` do Next: fora de um pedido ele lança (o trabalho roda na hora); os testes o trocam
// para guardar o trabalho e rodar depois da resposta.
const outsideRequest = (_work: () => Promise<void>): void => {
  throw new Error('fora de um pedido')
}
const afterSpy = vi.hoisted(() => ({ run: null as null | ((work: () => Promise<void>) => void) }))
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (work: () => Promise<void>) => (afterSpy.run ?? outsideRequest)(work),
}))

/**
 * Parte 3.3 do checkout: o "esqueci a senha" (P-1320). A resposta sai antes de saber se o e-mail
 * tem conta, igual para todos; o e-mail é da loja, em português, com o link para a tela da loja
 * e o token depois do `#`.
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-da-cliente-123'
let n = 0
const freshEmail = () => `esqueci-${Date.now()}-${++n}@exemplo.com.br`

const api = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/users${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  })
/** Com o token do anti-robô que a tela manda. */
const forgot = (email: unknown, headers?: Record<string, string>) =>
  api('/forgot-password', { email, turnstileToken: HUMAN_TOKEN }, headers)

type Mail = { to: string; subject: string; html: string }
let mails: Mail[]
/** Espia o envio da loja (`payload.sendEmail`). */
function catchMail() {
  mails = []
  vi.spyOn(payload, 'sendEmail').mockImplementation(async (message) => {
    mails.push(message as Mail)
  })
}
/** Guarda o trabalho do `after` para rodar quando o teste quiser. */
function holdAfter() {
  const held: Array<() => Promise<void>> = []
  afterSpy.run = (work) => void held.push(work)
  return async () => {
    for (const work of held.splice(0)) await work()
  }
}
const account = (email: string) =>
  payload.db.findOne<{
    id: number
    name?: string | null
    emailUnconfirmed?: boolean | null
    resetPasswordToken?: string | null
    resetPasswordExpiration?: string | null
  }>({ collection: 'users', where: { email: { equals: email } } })
const linkIn = (mail: Mail | undefined) => mail?.html.match(/href="([^"]+)"/)?.[1]

beforeAll(async () => {
  payload = await getPayload({ config })
  // O admin nasce antes da cliente.
  await payload.create({
    collection: 'users',
    data: {
      email: `esqueci-admin-${Date.now()}@exemplo.com.br`,
      password: PASSWORD,
      roles: ['admin'],
    },
  })
})
afterEach(() => {
  afterSpy.run = null
  vi.restoreAllMocks()
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('"esqueci a senha" (POST /api/users/forgot-password)', () => {
  test('a resposta sai antes do trabalho: sem token nem e-mail até depois dela', async () => {
    const email = freshEmail()
    await payload.create({ collection: 'users', data: { email, password: PASSWORD } })
    catchMail()
    const runAfter = holdAfter()
    const res = await forgot(email)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ message: expect.any(String) })
    expect((await account(email))?.resetPasswordToken).toBeFalsy()
    expect(mails).toHaveLength(0)
    await runAfter()
    expect((await account(email))?.resetPasswordToken).toBeTruthy()
    expect(mails).toHaveLength(1)
  })

  test('e-mail com conta e sem conta: a mesma resposta; só a conta recebe', async () => {
    const email = freshEmail()
    await payload.create({ collection: 'users', data: { email, password: PASSWORD } })
    catchMail()
    const known = await forgot(` ${email.toUpperCase()} `)
    const unknown = await forgot(freshEmail())
    expect(unknown.status).toBe(known.status)
    expect(await unknown.json()).toEqual(await known.json())
    expect(mails.map((mail) => mail.to)).toEqual([email])
  })

  test('o e-mail: em português, link para a tela da loja com o token depois do #', async () => {
    const email = freshEmail()
    await payload.create({
      collection: 'users',
      data: { name: 'Maria <b>', email, password: PASSWORD },
    })
    catchMail()
    await forgot(email)
    const mail = mails[0]!
    expect(mail.subject).toBe('Loja 7 Toco: crie uma nova senha')
    const { resetPasswordToken: token, resetPasswordExpiration } = (await account(email))!
    expect(linkIn(mail)).toBe(`${payload.config.serverURL}/reset-password#token=${token}`)
    expect(mail.html).not.toContain('/admin')
    // Nada do que está na conta (nem o nome) vai no e-mail.
    expect(mail.html).not.toContain('Maria')
    expect(mail.html).toContain('1 hora')
    // "Link", não "botão" (o e-mail mostra um link), e o aviso contra golpe (D-0052).
    expect(mail.html).toContain('Se o link não abrir')
    expect(mail.html).toContain('Não compartilhe este link com ninguém.')
    const ttl = Date.parse(resetPasswordExpiration!) - Date.now()
    expect(ttl).toBeGreaterThan(RESET_TTL_MS - 60_000)
    expect(ttl).toBeLessThanOrEqual(RESET_TTL_MS)
  })

  test('o link usa o endereço da loja, nunca o Host do pedido', async () => {
    const email = freshEmail()
    await payload.create({ collection: 'users', data: { email, password: PASSWORD } })
    catchMail()
    await forgot(email, {
      Host: 'atacante.example',
      'X-Forwarded-Host': 'atacante.example',
      Origin: 'https://atacante.example',
    })
    expect(linkIn(mails[0])).toMatch(new RegExp(`^${payload.config.serverURL}/reset-password#`))
    expect(mails[0]!.html).not.toContain('atacante')
  })

  test('o token do e-mail troca a senha, e ela entra com a nova', async () => {
    const email = freshEmail()
    await payload.create({ collection: 'users', data: { email, password: PASSWORD } })
    catchMail()
    await forgot(email)
    const token = linkIn(mails[0])!.split('#token=')[1]
    const res = await api('/reset-password', { token, password: 'senha-nova-do-link-1' })
    expect(res.status).toBe(200)
    expect((await api('/login', { email, password: 'senha-nova-do-link-1' })).status).toBe(200)
  })

  test('conta por confirmar também recebe (a senha nova pelo link confirma o e-mail)', async () => {
    const email = freshEmail()
    await payload.create({
      collection: 'users',
      data: { email, password: PASSWORD, emailUnconfirmed: true },
      context: { publicSignup: true },
    })
    catchMail()
    await forgot(email)
    expect(mails.map((mail) => mail.to)).toEqual([email])
  })

  // O nome da conta preenche a Identificação da compra: o de um cadastro que ninguém confirmou
  // pode ser de outra pessoa, e não fica com quem provou ser a dona do e-mail.
  test('a senha nova pelo link numa conta por confirmar: confirma o e-mail e tira o nome do cadastro', async () => {
    const email = freshEmail()
    await payload.create({
      collection: 'users',
      data: { name: 'Outra Pessoa', email, password: PASSWORD, emailUnconfirmed: true },
      context: { publicSignup: true },
    })
    catchMail()
    await forgot(email)
    const token = linkIn(mails[0])!.split('#token=')[1]
    expect((await api('/reset-password', { token, password: 'senha-nova-do-link-1' })).status).toBe(
      200,
    )
    const after = await account(email)
    expect(after?.emailUnconfirmed).toBe(false)
    expect(after?.name ?? null).toBeNull()
  })

  // O aparelho pode ter outra conta logada: a regra do nome de quem está logada (`validateName`)
  // não se aplica à conta do link.
  test('a senha nova pelo link com outra cliente logada no aparelho: confirma e tira o nome do mesmo jeito', async () => {
    const other = freshEmail()
    await payload.create({
      collection: 'users',
      data: { name: 'Bia Lima', email: other, password: PASSWORD, roles: ['customer'] },
    })
    const session = await sessionToken(payload, { email: other, password: PASSWORD })
    const email = freshEmail()
    await payload.create({
      collection: 'users',
      data: { name: 'Outra Pessoa', email, password: PASSWORD, emailUnconfirmed: true },
      context: { publicSignup: true },
    })
    catchMail()
    await forgot(email)
    const token = linkIn(mails[0])!.split('#token=')[1]
    const res = await api(
      '/reset-password',
      { token, password: 'senha-nova-do-link-1' },
      { Authorization: `JWT ${session}` },
    )
    expect(res.status).toBe(200)
    const after = await account(email)
    expect(after?.emailUnconfirmed).toBe(false)
    expect(after?.name ?? null).toBeNull()
    expect((await account(other))?.name).toBe('Bia Lima')
  })

  test('a senha nova pelo link numa conta confirmada: o nome fica', async () => {
    const email = freshEmail()
    await payload.create({
      collection: 'users',
      data: { name: 'Ana Souza', email, password: PASSWORD },
    })
    catchMail()
    await forgot(email)
    const token = linkIn(mails[0])!.split('#token=')[1]
    expect((await api('/reset-password', { token, password: 'senha-nova-do-link-1' })).status).toBe(
      200,
    )
    expect((await account(email))?.name).toBe('Ana Souza')
  })

  /** Pede o "esqueci a senha" como se fosse `ms` depois de agora. */
  async function forgotAt(ms: number, email: string) {
    vi.useFakeTimers({ now: new Date(start + ms), toFake: ['Date'] })
    try {
      await forgot(email)
    } finally {
      vi.useRealTimers()
    }
  }
  let start = Date.now()
  const MIN = 60_000

  test('a espera entre os e-mails do mesmo endereço dobra: 1, 2, 4 minutos', async () => {
    const email = freshEmail()
    await payload.create({ collection: 'users', data: { email, password: PASSWORD } })
    catchMail()
    start = Date.now()
    await forgotAt(0, email)
    await forgotAt(30_000, email)
    expect(mails).toHaveLength(1)
    await forgotAt(MIN + 1_000, email)
    expect(mails).toHaveLength(2)
    await forgotAt(MIN + 1_000 + 2 * MIN - 5_000, email)
    expect(mails).toHaveLength(2)
    await forgotAt(MIN + 1_000 + 2 * MIN + 1_000, email)
    expect(mails).toHaveLength(3)
    await forgotAt(3 * MIN + 2_000 + 4 * MIN - 5_000, email)
    expect(mails).toHaveLength(3)
    await forgotAt(3 * MIN + 2_000 + 4 * MIN + 1_000, email)
    expect(mails).toHaveLength(4)
  })

  test('sem teto no dia: a espera para em uma hora; e recomeça em 24 horas', async () => {
    const email = freshEmail()
    const { id } = await payload.create({
      collection: 'users',
      data: { email, password: PASSWORD },
    })
    const quota = (sentAgo: number, windowAgo: number) =>
      payload.db.updateOne({
        collection: 'users',
        where: { id: { equals: id } },
        data: {
          passwordReset: {
            sentAt: new Date(Date.now() - sentAgo).toISOString(),
            windowStartedAt: new Date(Date.now() - windowAgo).toISOString(),
            sentInWindow: 20,
          },
          // O intervalo do próprio Payload (15 s) é de antes do salto no tempo.
          resetPasswordRequestedAt: null,
        },
      })
    catchMail()
    await quota(59 * MIN, 23 * 60 * MIN)
    await forgot(email)
    expect(mails).toHaveLength(0)
    await quota(61 * MIN, 23 * 60 * MIN)
    await forgot(email)
    expect(mails).toHaveLength(1)
    // Outras 24 horas: volta ao minuto (e o minuto vale também na virada).
    await quota(30_000, 25 * 60 * MIN)
    await forgot(email)
    expect(mails).toHaveLength(1)
    await quota(2 * MIN, 25 * 60 * MIN)
    await forgot(email)
    expect(mails).toHaveLength(2)
  })

  test('o cadastro e o "reenviar" não gastam a cota: quem gastou os códigos do dia no e-mail de outra pessoa não tira dela o link', async () => {
    const pending = freshEmail()
    const confirmed = freshEmail()
    const spent = {
      sentAt: new Date(Date.now() - 30 * MIN).toISOString(),
      windowStartedAt: new Date(Date.now() - 60 * MIN).toISOString(),
      sentInWindow: 5,
    }
    await payload.create({
      collection: 'users',
      data: { email: pending, password: PASSWORD, emailUnconfirmed: true },
      context: { publicSignup: true },
    })
    await payload.create({ collection: 'users', data: { email: confirmed, password: PASSWORD } })
    for (const email of [pending, confirmed])
      await payload.db.updateOne({
        collection: 'users',
        where: { email: { equals: email } },
        data: { emailCode: spent },
      })
    catchMail()
    await forgot(pending)
    await forgot(confirmed)
    // Também a conta por confirmar: a senha nova pelo link confirma o e-mail da dona.
    expect(mails.map((mail) => mail.to)).toEqual([pending, confirmed])
  })

  // Um envio lento não segura conexão do banco: quando o e-mail sai, o token já está gravado e
  // à vista de qualquer outra conexão (a transação do Payload já fechou).
  test('o link só sai depois de o token estar gravado', async () => {
    const email = freshEmail()
    await payload.create({ collection: 'users', data: { email, password: PASSWORD } })
    const seen: Array<string | null | undefined> = []
    vi.spyOn(payload, 'sendEmail').mockImplementation(async () => {
      seen.push((await account(email))?.resetPasswordToken)
    })
    await forgot(email)
    expect(seen).toEqual([expect.stringMatching(/^[0-9a-f]{40}$/)])
  })

  test('envio que falha: a resposta é a mesma, e o log não leva o e-mail', async () => {
    const email = freshEmail()
    await payload.create({ collection: 'users', data: { email, password: PASSWORD } })
    vi.spyOn(payload, 'sendEmail').mockRejectedValue(new Error(`recusado: ${email}`))
    const logged = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    const res = await forgot(email)
    expect(res.status).toBe(200)
    expect(logged).toHaveBeenCalled()
    expect(JSON.stringify(logged.mock.calls)).not.toContain(email)
    // O envio que falhou devolve a espera: ela pede de novo na hora.
    catchMail()
    await forgot(email)
    expect(mails).toHaveLength(1)
  })

  // Anti-robô (decisão 7 da parte 6): sem o token aceito, nada de token de troca nem e-mail.
  test.each([
    ['sem token', {}],
    ['token recusado pela Cloudflare', { turnstileToken: 'token-de-robo' }],
    ['token que não é texto', { turnstileToken: 123 }],
  ])('%s: 403 com o texto do anti-robô, nada gravado nem mandado', async (_name, extra) => {
    const email = freshEmail()
    await payload.create({ collection: 'users', data: { email, password: PASSWORD } })
    catchMail()
    const runAfter = holdAfter()
    const res = await api('/forgot-password', { email, ...extra })
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: ROBOT })
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    await runAfter()
    expect((await account(email))?.resetPasswordToken).toBeFalsy()
    expect(mails).toHaveLength(0)
  })

  test('o token vai à Cloudflare com o IP do pedido', async () => {
    siteverified.length = 0
    const res = await forgot(freshEmail(), { 'x-forwarded-for': '203.0.113.7' })
    expect(res.status).toBe(200)
    expect(siteverified).toEqual([{ response: HUMAN_TOKEN, remoteip: '203.0.113.7' }])
  })

  test('sem e-mail: 400, com a frase em português', async () => {
    const res = await forgot('')
    expect(res.status).toBe(400)
    expect(JSON.stringify(await res.json())).toContain(MISSING_EMAIL)
    expect((await api('/forgot-password', {})).status).toBe(400)
    expect((await forgot(123)).status).toBe(400)
  })
})
