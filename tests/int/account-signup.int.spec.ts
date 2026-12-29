// @vitest-environment node
import { AuthenticationError, getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { POST as signupRoute } from '@/app/(app)/conta/cadastro/route'
import { POST as codeRoute } from '@/app/(app)/conta/codigo/route'
import { POST as resendRoute } from '@/app/(app)/conta/reenviar/route'
import { DO_NOT_SHARE } from '@/lib/auth/account'
import { ACCOUNT_MESSAGES } from '@/lib/auth/accountRoute'
import {
  ACCOUNT_EMAIL_WINDOW_MS,
  ACCOUNT_EMAILS_PER_DAY,
  CODE_MAX_ATTEMPTS,
  CODE_RESEND_INTERVAL_MS,
  CODE_TTL_MS,
} from '@/lib/auth/emailCode'
import { hashPassword } from '@/lib/auth/password'
import { PASSWORD_MESSAGES } from '@/lib/auth/passwordPolicy'
import { CODE_REFUSAL_MS } from '@/lib/auth/steadyTime'
import { ROBOT } from '@/lib/turnstileMessages'
import { EMAIL_CHANGE_BLOCKED } from '@/collections/Users/hooks/keepEmail'
import { refuseUnconfirmedEmail } from '@/collections/Users/hooks/refuseUnconfirmedEmail'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { HUMAN_TOKEN, siteverified } from '../helpers/fakeSiteverify'
import { cookieToken } from '../helpers/session'

// Conta cada comparação de código e cada PBKDF2 de equalWork (o resto dos módulos é o de verdade).
const compared = vi.hoisted(() => ({ count: 0, equalWork: 0, failHash: false }))
vi.mock('@/lib/auth/password', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/auth/password')>()
  return {
    ...real,
    equalWork: (...args: Parameters<typeof real.equalWork>) => {
      compared.equalWork++
      return real.equalWork(...args)
    },
    hashPassword: (...args: Parameters<typeof real.hashPassword>) => {
      if (compared.failHash) return Promise.reject(new Error('falha no meio'))
      return real.hashPassword(...args)
    },
  }
})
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
// O tempo mínimo da recusa do código: aqui só se anota o pedido de espera (a espera de verdade é
// provada em tests/int/steady-time.int.spec.ts).
const steady = vi.hoisted(() => ({ floors: [] as number[] }))
vi.mock('@/lib/auth/steadyTime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/steadyTime')>()),
  settleAt: async (_startedAt: number, floorMs: number) => {
    steady.floors.push(floorMs)
  },
}))
vi.mock('@/lib/auth/emailCode', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/auth/emailCode')>()
  return {
    ...real,
    codeMatches: (...args: Parameters<typeof real.codeMatches>) => {
      compared.count++
      return real.codeMatches(...args)
    },
  }
})

/**
 * Parte 3.1 do checkout: cadastro da cliente pela rota da loja, com o e-mail confirmado por
 * código (D-0047). A resposta nunca diz se o e-mail tem conta (P-1144, S2; P-1208).
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-da-cliente-123'
let n = 0
const freshEmail = () => `cadastro-${Date.now()}-${++n}@exemplo.com.br`

const call = (route: (r: Request) => Promise<Response>, path: string, body: unknown) =>
  route(
    new Request(`http://localhost:3000/conta/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )
/** Com o token do anti-robô que a tela manda, salvo se o teste já pôs um (ou mandou texto). */
const withHuman = (body: unknown) =>
  body && typeof body === 'object' && !('turnstileToken' in body)
    ? { ...body, turnstileToken: HUMAN_TOKEN }
    : body
const signup = (body: unknown) => call(signupRoute, 'cadastro', withHuman(body))
const confirm = (email: string, code: string, password = PASSWORD) =>
  call(codeRoute, 'codigo', { email, code, password })
/** Como a tela manda: o e-mail, o nome e a senha que estão nela, e o token do anti-robô. */
const resend = (
  email: string,
  token: string | null = HUMAN_TOKEN,
  typed: { name?: string; password?: string } = { name: 'Ana Souza', password: PASSWORD },
) =>
  call(
    resendRoute,
    'reenviar',
    token === null ? { email, ...typed } : { email, ...typed, turnstileToken: token },
  )

const api = (method: string, path: string, body: unknown, token?: string) =>
  handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/users${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `JWT ${token}` } : {}),
      },
      body: JSON.stringify(body),
    }),
  })
const login = (email: string, password: string) => api('POST', '/login', { email, password })
/** O corpo da senha errada: toda recusa do login tem de ser igual a ele. */
const wrongPasswordBody = async () => {
  const email = freshEmail()
  await payload.create({ collection: 'users', data: { email, password: PASSWORD } })
  return (await login(email, 'senha-errada-000')).json()
}

type Mail = { to: string; subject: string; text: string }
let mails: Mail[]
const codeIn = (mail: Mail | undefined) => mail?.text.match(/^\d{6}$/m)?.[0]
const account = (email: string) =>
  payload.db.findOne<{
    id: number
    name?: string
    emailUnconfirmed?: boolean | null
    roles?: string[]
    emailCode?: {
      hash?: string | null
      attempts?: number | null
      sentAt?: string | null
      sentInWindow?: number | null
    }
  }>({ collection: 'users', where: { email: { equals: email } } })

beforeAll(async () => {
  payload = await getPayload({ config })
  // O admin nasce antes da cliente.
  await payload.create({
    collection: 'users',
    data: {
      email: `cadastro-admin-${Date.now()}@exemplo.com.br`,
      password: PASSWORD,
      roles: ['admin'],
    },
  })
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => deleteDocsCreatedSince(startedAt))

/** Espia o envio: guarda os e-mails em vez de mandar. */
function catchMail() {
  mails = []
  vi.spyOn(payload, 'sendEmail').mockImplementation(async (message) => {
    mails.push(message as Mail)
  })
}

describe('cadastro (POST /conta/cadastro)', () => {
  test('e-mail novo: cria a conta não confirmada, cliente, e manda o código; a resposta é só "ok"', async () => {
    catchMail()
    const email = freshEmail()
    const res = await signup({ name: 'Maria Lima', email: email.toUpperCase(), password: PASSWORD })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    const user = await account(email)
    expect(user).toMatchObject({ name: 'Maria Lima', emailUnconfirmed: true, roles: ['customer'] })
    expect(mails).toHaveLength(1)
    expect(mails[0]!.to).toBe(email)
    const code = codeIn(mails[0])
    expect(code).toMatch(/^\d{6}$/)
    // O código fora do assunto (fica no painel do Resend e na prévia) e nada do que a pessoa
    // digitou no e-mail (o cadastro não manda texto de terceiros pela loja).
    expect(mails[0]!.subject).not.toContain(code)
    expect(JSON.stringify(mails[0])).not.toContain('Maria')
    // O aviso contra golpe (D-0052).
    expect(mails[0]!.text).toContain(DO_NOT_SHARE)
    expect(DO_NOT_SHARE).toMatch(/^Não compartilhe este código com ninguém/)
    // Só o resumo no banco, nunca o código.
    expect(user!.emailCode?.hash).toBeTruthy()
    expect(JSON.stringify(user)).not.toContain(`"${code}"`)
  })

  test('e-mail de conta confirmada: a mesma resposta, nada muda e a dona recebe "você já tem conta"', async () => {
    const email = freshEmail()
    const { id } = await payload.create({
      collection: 'users',
      data: { name: 'Dona Certa', email, password: PASSWORD },
    })
    catchMail()
    const res = await signup({ name: 'Outra Pessoa', email, password: 'outra-senha-456' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(await account(email)).toMatchObject({ id, name: 'Dona Certa' })
    expect(mails).toHaveLength(1)
    expect(mails[0]!.subject).toBe('Loja 7 Toco: você já tem conta')
    expect(codeIn(mails[0])).toBeUndefined()
    // A senha não mudou: a dona entra com a dela.
    expect((await login(email, PASSWORD)).status).toBe(200)
    expect((await login(email, 'outra-senha-456')).status).toBe(401)
  })

  test('e-mail novo, conta por confirmar e conta confirmada: a mesma resposta, lado a lado', async () => {
    catchMail()
    const pending = freshEmail()
    await signup({ name: 'Ana Souza', email: pending, password: PASSWORD })
    const confirmed = freshEmail()
    await payload.create({
      collection: 'users',
      data: { name: 'Dona Certa', email: confirmed, password: PASSWORD },
    })
    const seen: { status: number; body: string; headers: [string, string][] }[] = []
    for (const email of [freshEmail(), pending, confirmed]) {
      const res = await signup({ name: 'Maria Lima', email, password: 'outra-senha-456' })
      seen.push({
        status: res.status,
        body: await res.text(),
        headers: [...res.headers.entries()].sort(([one], [other]) => one.localeCompare(other)),
      })
    }
    expect(seen[0]).toEqual({ status: 200, body: '{"ok":true}', headers: seen[0]!.headers })
    expect(seen[1]).toEqual(seen[0])
    expect(seen[2]).toEqual(seen[0])
  })

  test('conta que ninguém confirmou: troca nome e senha e manda um código novo', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Primeira Vez', email, password: PASSWORD })
    const first = codeIn(mails[0])
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + CODE_RESEND_INTERVAL_MS + 1_000)
    await signup({ name: 'Segunda Vez', email, password: 'nova-senha-789' })
    expect(mails).toHaveLength(2)
    const second = codeIn(mails[1])
    expect((await account(email))?.name).toBe('Segunda Vez')
    vi.mocked(Date.now).mockRestore()
    // O código antigo não vale mais; o novo confirma com a senha nova, e ela entra.
    if (first !== second) expect((await confirm(email, first!, 'nova-senha-789')).status).toBe(400)
    expect((await confirm(email, second!, 'nova-senha-789')).status).toBe(200)
    expect((await login(email, 'nova-senha-789')).status).toBe(200)
  })

  test('antes da conta do dono: o cadastro da loja não cria a conta (P-2407)', async () => {
    const email = freshEmail()
    catchMail()
    vi.spyOn(payload, 'count').mockResolvedValue({ totalDocs: 0 })
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    expect((await signup({ name: 'Ana Souza', email, password: PASSWORD })).status).toBe(200)
    expect(await account(email)).toBeNull()
    expect(mails).toHaveLength(0)
  })

  test('dois cadastros seguidos do mesmo e-mail: um e-mail só dentro do intervalo', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Ana Souza', email, password: PASSWORD })
    await signup({ name: 'Ana Souza', email, password: PASSWORD })
    expect(mails).toHaveLength(1)
  })

  test('outra pessoa cadastra o mesmo e-mail dentro do minuto: nada muda, e a dona confirma com o código e a senha dela', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Dona Certa', email, password: PASSWORD })
    const code = codeIn(mails[0])!
    await signup({ name: 'Intrusa Silva', email, password: 'senha-da-intrusa-1' })
    expect(mails).toHaveLength(1)
    expect((await account(email))?.name).toBe('Dona Certa')
    expect((await confirm(email, code)).status).toBe(200)
    expect((await login(email, PASSWORD)).status).toBe(200)
    expect((await login(email, 'senha-da-intrusa-1')).status).toBe(401)
  })

  test('depois do minuto, o cadastro alheio troca a senha só com um código novo, que vai para a dona: sem a senha nova, ninguém confirma; ela cadastra de novo e confirma', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Dona Certa', email, password: PASSWORD })
    const later = (n: number) =>
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + n * (CODE_RESEND_INTERVAL_MS + 1_000))
    later(1)
    await signup({ name: 'Intrusa Silva', email, password: 'senha-da-intrusa-1' })
    vi.mocked(Date.now).mockRestore()
    expect(mails).toHaveLength(2)
    // O código novo foi para a dona; com a senha dela, não confirma.
    expect((await confirm(email, codeIn(mails[1])!)).status).toBe(400)
    expect((await account(email))?.emailUnconfirmed).toBe(true)
    // Quem trocou a senha não entra (não tem o código).
    expect((await login(email, 'senha-da-intrusa-1')).status).toBe(401)
    later(2)
    await signup({ name: 'Dona Certa', email, password: PASSWORD })
    vi.mocked(Date.now).mockRestore()
    expect((await confirm(email, codeIn(mails[2])!)).status).toBe(200)
    expect((await login(email, PASSWORD)).status).toBe(200)
  })

  test('o código novo não saiu (envio falhou): a senha e o nome da conta pendente não mudam', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Dona Certa', email, password: PASSWORD })
    const stored = () =>
      payload.db.findOne<{ id: number; hash?: string; name?: string }>({
        collection: 'users',
        where: { email: { equals: email } },
      })
    const before = await stored()
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + CODE_RESEND_INTERVAL_MS + 1_000)
    vi.spyOn(payload, 'sendEmail').mockRejectedValueOnce(new Error('Resend fora'))
    await signup({ name: 'Intrusa Silva', email, password: 'senha-da-intrusa-1' })
    vi.mocked(Date.now).mockRestore()
    const after = await stored()
    expect(after?.hash).toBe(before?.hash)
    expect(after?.name).toBe('Dona Certa')
  })

  test('o código saiu e a senha nova não foi gravada (falha no meio): o código que saiu não vale com senha nenhuma', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Ana Souza', email, password: PASSWORD })
    const later = Date.now() + CODE_RESEND_INTERVAL_MS + 1_000
    vi.spyOn(Date, 'now').mockReturnValue(later)
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    compared.failHash = true
    try {
      await signup({ name: 'Ana Souza', email, password: 'senha-nova-da-ana-1' })
    } finally {
      compared.failHash = false
    }
    expect(mails).toHaveLength(2)
    const sent = codeIn(mails[1])!
    // Nem com a senha antiga (quem a sabe não recebeu este código) nem com a nova (não gravada).
    expect((await confirm(email, sent, PASSWORD)).status).toBe(400)
    expect((await confirm(email, sent, 'senha-nova-da-ana-1')).status).toBe(400)
    // Ela pede de novo na hora: o minuto voltou.
    await signup({ name: 'Ana Souza', email, password: 'senha-nova-da-ana-1' })
    vi.mocked(Date.now).mockRestore()
    expect(mails).toHaveLength(3)
    expect((await confirm(email, codeIn(mails[2])!, 'senha-nova-da-ana-1')).status).toBe(200)
  })

  test('a dona confirma no meio de um cadastro alheio: a senha alheia nunca entra na conta confirmada', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Dona Certa', email, password: PASSWORD })
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + CODE_RESEND_INTERVAL_MS + 1_000)
    // O cadastro alheio leu a conta por confirmar; enquanto o código dele sai, a dona confirma.
    vi.spyOn(payload, 'sendEmail').mockImplementationOnce(async () => {
      const user = await account(email)
      await payload.db.updateOne({
        collection: 'users',
        id: user!.id,
        data: { emailUnconfirmed: false },
      })
    })
    await signup({ name: 'Intrusa Silva', email, password: 'senha-da-intrusa-1' })
    vi.mocked(Date.now).mockRestore()
    expect((await account(email))?.name).toBe('Dona Certa')
    expect((await login(email, PASSWORD)).status).toBe(200)
    expect((await login(email, 'senha-da-intrusa-1')).status).toBe(401)
  })

  test(`no máximo ${ACCOUNT_EMAILS_PER_DAY} e-mails por endereço em 24 horas; depois, de novo`, async () => {
    const email = freshEmail()
    const { id } = await payload.create({
      collection: 'users',
      data: { email, password: PASSWORD },
    })
    catchMail()
    const start = Date.now()
    const at = (ms: number) => vi.spyOn(Date, 'now').mockReturnValue(start + ms)
    for (let i = 0; i <= ACCOUNT_EMAILS_PER_DAY; i++) {
      at(i * (CODE_RESEND_INTERVAL_MS + 1_000))
      await signup({ name: 'Outra Pessoa', email, password: PASSWORD })
    }
    expect(mails).toHaveLength(ACCOUNT_EMAILS_PER_DAY)
    at(ACCOUNT_EMAIL_WINDOW_MS + 1_000)
    await signup({ name: 'Outra Pessoa', email, password: PASSWORD })
    expect(mails).toHaveLength(ACCOUNT_EMAILS_PER_DAY + 1)
    expect((await account(email))?.id).toBe(id)
  })

  test('a resposta sai antes do trabalho: sem conta nem e-mail até o `after` rodar', async () => {
    const works: (() => Promise<void>)[] = []
    afterSpy.run = (work) => void works.push(work)
    try {
      catchMail()
      const email = freshEmail()
      const res = await signup({ name: 'Ana Souza', email, password: PASSWORD })
      expect(res.status).toBe(200)
      expect(works).toHaveLength(1)
      expect(await account(email)).toBeNull()
      expect(mails).toHaveLength(0)
      await works[0]!()
      expect((await account(email))?.emailUnconfirmed).toBe(true)
      expect(mails).toHaveLength(1)
    } finally {
      afterSpy.run = null
    }
  })

  test('senha fora da regra: 400 com a frase da regra, sem criar nada nem mandar e-mail', async () => {
    const email = freshEmail()
    catchMail()
    const res = await signup({ name: 'Ana Souza', email, password: 'curta' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: PASSWORD_MESSAGES.tooShort(8), field: 'password' })
    expect(await account(email)).toBeNull()
    expect(mails).toHaveLength(0)
  })

  test.each([
    ['sem nome', { email: 'a@exemplo.com.br', password: PASSWORD }],
    ['e-mail inválido', { name: 'Ana Souza', email: 'nao-e-email', password: PASSWORD }],
    // O nome da conta é o da Entrega: nome e sobrenome, cada parte com letra, até 80 caracteres.
    ['só o primeiro nome', { name: 'Ana', email: 'a@exemplo.com.br', password: PASSWORD }],
    ['sobrenome sem letra', { name: 'Ana 2', email: 'a@exemplo.com.br', password: PASSWORD }],
    [
      'nome comprido demais',
      { name: `Ana ${'x'.repeat(77)}`, email: 'a@exemplo.com.br', password: PASSWORD },
    ],
  ])('%s: 400, sem conta e sem e-mail', async (_name, body) => {
    catchMail()
    const res = await signup(body)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: ACCOUNT_MESSAGES.invalid })
    expect(await account('a@exemplo.com.br')).toBeFalsy()
    expect(mails).toHaveLength(0)
  })

  test('papel de admin no corpo: ignorado, a conta nasce cliente', async () => {
    catchMail()
    const email = freshEmail()
    const res = await signup({ name: 'Ana Souza', email, password: PASSWORD, roles: ['admin'] })
    expect(res.status).toBe(200)
    expect((await account(email))?.roles).toEqual(['customer'])
  })

  test('nome no limite (80 caracteres): aceito, e gravado sem os espaços das pontas', async () => {
    catchMail()
    const email = freshEmail()
    const name = `Ana ${'x'.repeat(76)}`
    expect((await signup({ name: `  ${name} `, email, password: PASSWORD })).status).toBe(200)
    expect((await account(email))?.name).toBe(name)
  })

  test('corpo ilegível: 400', async () => {
    expect((await signup('{nao é json')).status).toBe(400)
  })

  test('o envio do e-mail falha: a resposta é a mesma, e o log não leva o e-mail', async () => {
    vi.spyOn(payload, 'sendEmail').mockRejectedValue(new Error('Resend fora'))
    const error = vi.spyOn(payload.logger, 'error')
    const email = freshEmail()
    const res = await signup({ name: 'Ana Souza', email, password: PASSWORD })
    expect(res.status).toBe(200)
    expect(error).toHaveBeenCalled()
    expect(JSON.stringify(error.mock.calls)).not.toContain(email)
  })

  test('o envio falhou: devolve o minuto (o "reenviar" manda na hora), mas a cota do dia fica gasta', async () => {
    vi.spyOn(payload, 'sendEmail').mockRejectedValueOnce(new Error('Resend fora'))
    const email = freshEmail()
    await signup({ name: 'Ana Souza', email, password: PASSWORD })
    const after = await account(email)
    expect(after?.emailCode?.sentAt ?? null).toBeNull()
    expect(after?.emailCode?.sentInWindow).toBe(1)
    catchMail()
    await resend(email)
    expect(mails).toHaveLength(1)
    expect((await confirm(email, codeIn(mails[0])!)).status).toBe(200)
  })

  test('o cadastro público não passa pela API do Payload (POST /api/users só o admin)', async () => {
    const res = await handleEndpoints({
      config,
      request: new Request('http://localhost:3000/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: freshEmail(), password: PASSWORD }),
      }),
    })
    expect(res.status).toBe(403)
  })
})

describe('código (POST /conta/codigo) e entrada', () => {
  async function pending() {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Ana Souza', email, password: PASSWORD })
    return { email, code: codeIn(mails.at(-1))! }
  }

  test('antes do código a conta não entra, nem com a senha certa: o mesmo erro da senha errada; depois, entra', async () => {
    const { email, code } = await pending()
    const wrong = await wrongPasswordBody()
    for (const password of [PASSWORD, 'senha-errada-000']) {
      compared.equalWork = 0
      const before = await login(email, password)
      expect(before.status).toBe(401)
      expect(await before.json()).toEqual(wrong)
      // Recusado antes da senha (`guardLogin`), com o mesmo PBKDF2 da senha conferida.
      expect(compared.equalWork).toBe(1)
    }
    const res = await confirm(email.toUpperCase(), code)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect((await account(email))?.emailUnconfirmed).toBe(false)
    expect((await login(email, PASSWORD)).status).toBe(200)
  })

  test('outra senha não gasta as tentativas da dona: muitos erros, e o código dela ainda confirma', async () => {
    const { email, code } = await pending()
    for (let i = 0; i < CODE_MAX_ATTEMPTS + 2; i++) {
      expect((await confirm(email, code, `outra-senha-${i}`)).status).toBe(400)
    }
    expect((await account(email))?.emailCode?.attempts).toBe(0)
    expect((await account(email))?.emailUnconfirmed).toBe(true)
    expect((await confirm(email, code)).status).toBe(200)
  })

  test.each([
    ['antes da 1ª gravação', 0, 0],
    ['entre as 2 gravações', 1, 1],
  ])(
    'a senha da conta trocada no meio da confirmação (%s): não confirma',
    async (_name, at, attempts) => {
      const { email, code } = await pending()
      const write = payload.db.updateOne.bind(payload.db)
      let writes = 0
      vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
        if (writes++ === at) {
          await write({
            collection: 'users',
            where: { email: { equals: email } },
            data: await hashPassword(payload, 'senha-de-outro-cadastro-9'),
          })
        }
        return write(args)
      })
      expect((await confirm(email, code)).status).toBe(400)
      vi.restoreAllMocks()
      expect(await account(email)).toMatchObject({
        emailUnconfirmed: true,
        emailCode: { attempts },
      })
      expect((await login(email, 'senha-de-outro-cadastro-9')).status).toBe(401)
    },
  )

  test('toda recusa faz as mesmas idas ao banco e espera o mesmo tempo mínimo; a confirmação não espera', async () => {
    const { email: pendingEmail, code } = await pending()
    const confirmedEmail = freshEmail()
    await payload.create({
      collection: 'users',
      data: { email: confirmedEmail, password: PASSWORD },
    })
    const trips = async (email: string, password: string) => {
      const reads = vi.spyOn(payload.db, 'findOne')
      const writes = vi.spyOn(payload.db, 'updateOne')
      steady.floors.length = 0
      const res = await confirm(email, code === '000000' ? '111111' : '000000', password)
      const seen = {
        status: res.status,
        reads: reads.mock.calls.filter(([args]) => args.collection === 'users').length,
        writes: writes.mock.calls.filter(([args]) => args.collection === 'users').length,
        floors: [...steady.floors],
      }
      reads.mockRestore()
      writes.mockRestore()
      return seen
    }
    const refusal = { status: 400, reads: 1, writes: 1, floors: [CODE_REFUSAL_MS] }
    expect(await trips(confirmedEmail, PASSWORD)).toEqual(refusal)
    expect(await trips(freshEmail(), PASSWORD)).toEqual(refusal)
    expect(await trips(pendingEmail, 'outra-senha-000')).toEqual(refusal)
    expect(await trips(pendingEmail, PASSWORD)).toEqual(refusal)
    // Nenhuma recusa mexeu na conta confirmada.
    expect((await account(confirmedEmail))?.emailCode?.attempts ?? null).toBeNull()
    steady.floors.length = 0
    expect((await confirm(pendingEmail, code)).status).toBe(200)
    expect(steady.floors).toEqual([])
  })

  test('código certo duas vezes: a 2ª é recusada (o código é gasto)', async () => {
    const { email, code } = await pending()
    expect((await confirm(email, code)).status).toBe(200)
    expect((await confirm(email, code)).status).toBe(400)
  })

  test(`código errado: o mesmo 400; depois de ${CODE_MAX_ATTEMPTS} erros nem o certo vale`, async () => {
    const { email, code } = await pending()
    const wrong = code === '000000' ? '111111' : '000000'
    for (let i = 0; i < CODE_MAX_ATTEMPTS; i++) {
      const res = await confirm(email, wrong)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: ACCOUNT_MESSAGES.wrongSignUpCode })
    }
    expect((await confirm(email, code)).status).toBe(400)
  })

  test('muitos códigos ao mesmo tempo: cada comparação gasta uma tentativa, nunca mais que o limite', async () => {
    const { email, code } = await pending()
    const wrong = code === '000000' ? '111111' : '000000'
    compared.count = 0
    const results = await Promise.all(Array.from({ length: 12 }, () => confirm(email, wrong)))
    expect(results.every((r) => r.status === 400)).toBe(true)
    const attempts = (await account(email))?.emailCode?.attempts ?? 0
    expect(compared.count).toBe(attempts)
    expect(attempts).toBeLessThanOrEqual(CODE_MAX_ATTEMPTS)
  })

  test('código vencido: recusado', async () => {
    const { email, code } = await pending()
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + CODE_TTL_MS + 1_000)
    expect((await confirm(email, code)).status).toBe(400)
  })

  test('e-mail sem conta e conta já confirmada: o mesmo 400', async () => {
    expect(await (await confirm(freshEmail(), '123456')).json()).toEqual({
      error: ACCOUNT_MESSAGES.wrongSignUpCode,
    })
    const email = freshEmail()
    await payload.create({ collection: 'users', data: { email, password: PASSWORD } })
    expect((await confirm(email, '123456')).status).toBe(400)
  })

  test('código fora do formato: 400 sem gastar tentativa', async () => {
    const { email } = await pending()
    expect((await confirm(email, '12a456')).status).toBe(400)
    expect((await account(email))?.emailCode?.attempts).toBe(0)
  })

  test('o código de uma conta não confirma outra', async () => {
    const a = await pending()
    const b = await pending()
    if (a.code !== b.code) expect((await confirm(b.email, a.code)).status).toBe(400)
    expect((await confirm(b.email, b.code)).status).toBe(200)
  })
})

describe('o código e a contagem dos e-mails', () => {
  test('conferir o código não desfaz a contagem gravada depois da leitura (um envio ao mesmo tempo)', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Ana Souza', email, password: PASSWORD })
    const code = codeIn(mails[0])!
    const sentAt = new Date(Date.now() + 5_000).toISOString()
    // Um envio grava a contagem entre a leitura da conta e cada escrita do código.
    const real = payload.db.updateOne.bind(payload.db)
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if (JSON.stringify(args.data).includes('attempts'))
        await real({
          collection: 'users',
          where: { email: { equals: email } },
          data: { emailCode: { sentAt, sentInWindow: 4 } },
        })
      return real(args)
    })
    const wrong = code === '000000' ? '111111' : '000000'
    expect((await confirm(email, wrong)).status).toBe(400)
    expect((await account(email))?.emailCode).toMatchObject({ sentInWindow: 4 })
    expect(Date.parse((await account(email))!.emailCode!.sentAt!)).toBe(Date.parse(sentAt))
    await real({
      collection: 'users',
      where: { email: { equals: email } },
      data: { emailCode: { sentInWindow: 2 } },
    })
    expect((await confirm(email, code)).status).toBe(200)
    expect((await account(email))?.emailCode).toMatchObject({ sentInWindow: 4 })
  })
})

// Anti-robô (decisão 7 da parte 6): sem um token aceito pela Cloudflare, nenhum e-mail sai.
describe('anti-robô no cadastro e no reenviar', () => {
  test.each([
    ['sem token', { turnstileToken: undefined }],
    ['token vazio', { turnstileToken: '' }],
    ['token recusado pela Cloudflare', { turnstileToken: 'token-de-robo' }],
    ['token longo demais', { turnstileToken: 'x'.repeat(2049) }],
  ])(
    'cadastro %s: 403 com o texto do anti-robô, nenhuma conta e nenhum e-mail',
    async (_name, extra) => {
      catchMail()
      const email = freshEmail()
      const res = await signup({ name: 'Robô Silva', email, password: PASSWORD, ...extra })
      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({ error: ROBOT })
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(await account(email)).toBeNull()
      expect(mails).toHaveLength(0)
    },
  )

  test('cadastro: o token vai à Cloudflare com o IP do pedido; aceito, segue', async () => {
    catchMail()
    siteverified.length = 0
    const email = freshEmail()
    const res = await signupRoute(
      new Request('http://localhost:3000/conta/cadastro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.9' },
        body: JSON.stringify({
          name: 'Ana Souza',
          email,
          password: PASSWORD,
          turnstileToken: HUMAN_TOKEN,
        }),
      }),
    )
    expect(res.status).toBe(200)
    expect(siteverified).toEqual([{ response: HUMAN_TOKEN, remoteip: '203.0.113.9' }])
    expect(mails).toHaveLength(1)
  })

  test('token longo demais nem vai à Cloudflare', async () => {
    siteverified.length = 0
    const res = await signup({
      name: 'Robô Silva',
      email: freshEmail(),
      password: PASSWORD,
      turnstileToken: 'x'.repeat(2049),
    })
    expect(res.status).toBe(403)
    expect(siteverified).toEqual([])
  })

  test('cadastro com a senha fora da regra: a frase da regra, sem ir à Cloudflare', async () => {
    siteverified.length = 0
    const res = await signup({
      name: 'Ana Souza',
      email: freshEmail(),
      password: 'curta',
      turnstileToken: '',
    })
    expect(res.status).toBe(400)
    expect(siteverified).toEqual([])
  })

  test.each([
    ['sem token', null],
    ['token recusado', 'token-de-robo'],
  ])('reenviar %s: 403, e nenhum código novo', async (_name, token) => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Ana Souza', email, password: PASSWORD })
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + CODE_RESEND_INTERVAL_MS + 1_000)
    const res = await resend(email, token)
    vi.mocked(Date.now).mockRestore()
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: ROBOT })
    expect(mails).toHaveLength(1)
  })
})

describe('reenviar (POST /conta/reenviar)', () => {
  test('conta pendente: código novo depois do intervalo; sempre "ok", com ou sem conta', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Ana Souza', email, password: PASSWORD })
    expect(await (await resend(email)).json()).toEqual({ ok: true })
    expect(mails).toHaveLength(1)
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + CODE_RESEND_INTERVAL_MS + 1_000)
    await resend(email)
    expect(mails).toHaveLength(2)
    vi.mocked(Date.now).mockRestore()
    expect((await confirm(email, codeIn(mails[1])!)).status).toBe(200)
  })

  test('e-mail sem conta ou já confirmado: "ok" e nenhum e-mail', async () => {
    catchMail()
    expect((await resend(freshEmail())).status).toBe(200)
    const email = freshEmail()
    await payload.create({ collection: 'users', data: { email, password: PASSWORD } })
    expect((await resend(email)).status).toBe(200)
    expect(mails).toHaveLength(0)
  })
})

// O código só confirma com a senha da conta: se o "reenviar" mandasse só o código, a tela que
// guarda outra senha (cadastro refeito, outra aba, página recarregada) nunca mais confirmaria.
describe('reenviar grava o nome e a senha da tela junto com o código novo', () => {
  const later = (n: number) =>
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + n * (CODE_RESEND_INTERVAL_MS + 1_000))

  test('depois de um cadastro alheio, o "reenviar" da dona devolve a senha e o nome dela, e o código novo confirma', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Dona Certa', email, password: PASSWORD })
    later(1)
    await signup({ name: 'Intrusa Silva', email, password: 'senha-da-intrusa-1' })
    vi.mocked(Date.now).mockRestore()
    later(2)
    expect(
      (await resend(email, HUMAN_TOKEN, { name: 'Dona Certa', password: PASSWORD })).status,
    ).toBe(200)
    vi.mocked(Date.now).mockRestore()
    expect(mails).toHaveLength(3)
    expect((await account(email))?.name).toBe('Dona Certa')
    expect((await confirm(email, codeIn(mails[2])!)).status).toBe(200)
    expect((await login(email, PASSWORD)).status).toBe(200)
    expect((await login(email, 'senha-da-intrusa-1')).status).toBe(401)
  })

  test('dentro do minuto: nenhum e-mail, e a senha e o nome ficam como estavam', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Dona Certa', email, password: PASSWORD })
    const res = await resend(email, HUMAN_TOKEN, {
      name: 'Outra Pessoa',
      password: 'outra-senha-longa-1',
    })
    expect(await res.json()).toEqual({ ok: true })
    expect(mails).toHaveLength(1)
    expect((await account(email))?.name).toBe('Dona Certa')
    expect((await confirm(email, codeIn(mails[0])!)).status).toBe(200)
    expect((await login(email, 'outra-senha-longa-1')).status).toBe(401)
  })

  test('o código novo não saiu (envio falhou): a senha e o nome não mudam', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Dona Certa', email, password: PASSWORD })
    const code = codeIn(mails[0])!
    const stored = () =>
      payload.db.findOne<{ id: number; hash?: string; name?: string }>({
        collection: 'users',
        where: { email: { equals: email } },
      })
    const before = await stored()
    expect(before?.hash).toBeTruthy()
    vi.spyOn(payload, 'sendEmail').mockRejectedValue(new Error('envio fora'))
    vi.spyOn(payload.logger, 'error').mockImplementation(() => {})
    later(1)
    await resend(email, HUMAN_TOKEN, { name: 'Outra Pessoa', password: 'outra-senha-longa-1' })
    vi.mocked(Date.now).mockRestore()
    expect((await account(email))?.name).toBe('Dona Certa')
    expect((await stored())?.hash).toBe(before?.hash)
    // O código antigo já foi trocado pelo que não saiu: nenhum confirma, e a senha é a de antes.
    expect((await confirm(email, code, 'outra-senha-longa-1')).status).toBe(400)
  })

  test('senha fora da regra: 400 com a frase da regra no campo da senha, sem e-mail nem troca', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Dona Certa', email, password: PASSWORD })
    later(1)
    siteverified.length = 0
    const res = await resend(email, HUMAN_TOKEN, { name: 'Dona Certa', password: 'curta' })
    vi.mocked(Date.now).mockRestore()
    expect(siteverified).toEqual([])
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: PASSWORD_MESSAGES.tooShort(8), field: 'password' })
    expect(mails).toHaveLength(1)
    expect((await confirm(email, codeIn(mails[0])!)).status).toBe(200)
  })

  test.each([
    ['sem senha', { name: 'Dona Certa' }],
    ['sem nome', { password: PASSWORD }],
    ['nome vazio', { name: '  ', password: PASSWORD }],
  ])('%s: 400, sem e-mail', async (_, typed) => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Dona Certa', email, password: PASSWORD })
    later(1)
    const res = await resend(email, HUMAN_TOKEN, typed)
    vi.mocked(Date.now).mockRestore()
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: ACCOUNT_MESSAGES.invalid })
    expect(mails).toHaveLength(1)
  })

  test('e-mail sem conta: "ok", e nenhuma conta nasce; conta confirmada: "ok", e a senha não muda', async () => {
    catchMail()
    const absent = freshEmail()
    expect((await resend(absent)).status).toBe(200)
    expect(await account(absent)).toBeNull()
    const email = freshEmail()
    await payload.create({ collection: 'users', data: { email, password: PASSWORD } })
    const res = await resend(email, HUMAN_TOKEN, {
      name: 'Outra Pessoa',
      password: 'outra-senha-longa-1',
    })
    expect(res.status).toBe(200)
    expect(mails).toHaveLength(0)
    expect((await login(email, PASSWORD)).status).toBe(200)
    expect((await login(email, 'outra-senha-longa-1')).status).toBe(401)
  })
})

describe('reenviar ao mesmo tempo', () => {
  test('dois "reenviar" juntos (o clique duplo): um e-mail só, e o código dele vale', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Ana Souza', email, password: PASSWORD })
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + CODE_RESEND_INTERVAL_MS + 1_000)
    await Promise.all([resend(email), resend(email), resend(email)])
    vi.mocked(Date.now).mockRestore()
    expect(mails).toHaveLength(2)
    expect((await confirm(email, codeIn(mails[1])!)).status).toBe(200)
  })
})

describe('login', () => {
  test('e-mail sem conta: o mesmo erro da senha errada, com o mesmo trabalho da senha', async () => {
    const wrong = await wrongPasswordBody()
    compared.equalWork = 0
    const res = await login(freshEmail(), PASSWORD)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual(wrong)
    expect(compared.equalWork).toBe(1)
  })

  test('sem senha: a mesma resposta para e-mail com conta e sem conta (a validação do Payload)', async () => {
    const email = freshEmail()
    await payload.create({ collection: 'users', data: { email, password: PASSWORD } })
    const known = await api('POST', '/login', { email })
    const unknown = await api('POST', '/login', { email: freshEmail() })
    const blank = await api('POST', '/login', { email, password: '   ' })
    expect(known.status).toBe(unknown.status)
    expect(blank.status).toBe(unknown.status)
    const body = await unknown.json()
    expect(await known.json()).toEqual(body)
    expect(await blank.json()).toEqual(body)
  })

  test('conta confirmada: entra, sem trabalho a mais', async () => {
    const email = freshEmail()
    await payload.create({ collection: 'users', data: { email, password: PASSWORD } })
    compared.equalWork = 0
    expect((await login(` ${email.toUpperCase()} `, PASSWORD)).status).toBe(200)
    expect(compared.equalWork).toBe(0)
  })
})

describe('"esqueci a senha" na conta pendente', () => {
  test('a senha nova pelo link do e-mail confirma o e-mail, e ela entra', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Ana Souza', email, password: PASSWORD })
    const token = await payload.forgotPassword({
      collection: 'users',
      data: { email },
      disableEmail: true,
    })
    const res = await api('POST', '/reset-password', { token, password: 'senha-nova-do-link-1' })
    expect(res.status).toBe(200)
    const user = await account(email)
    expect(user?.emailUnconfirmed).toBe(false)
    expect(user?.emailCode?.hash).toBeNull()
    expect((await login(email, 'senha-nova-do-link-1')).status).toBe(200)
  })
})

describe('troca do e-mail da conta', () => {
  async function customer() {
    const email = freshEmail()
    const { id } = await payload.create({
      collection: 'users',
      data: { name: 'Ana Souza', email, password: PASSWORD },
    })
    const token = cookieToken(await login(email, PASSWORD))
    return { id, email, token }
  }

  test('a cliente não troca o próprio e-mail (403); o resto da conta, sim', async () => {
    const { id, email, token } = await customer()
    const res = await api('PATCH', `/${id}`, { email: freshEmail() }, token)
    expect(res.status).toBe(403)
    expect(JSON.stringify(await res.json())).toContain(EMAIL_CHANGE_BLOCKED)
    expect((await account(email))?.id).toBe(id)
    const same = await api(
      'PATCH',
      `/${id}`,
      { name: 'Ana Maria', email: email.toUpperCase() },
      token,
    )
    expect(same.status).toBe(200)
    expect((await account(email))?.name).toBe('Ana Maria')
  })

  test('a cliente não escreve o grupo do código (`emailCode`)', async () => {
    const { id, email, token } = await customer()
    const res = await api('PATCH', `/${id}`, { emailCode: { sentInWindow: 0, hash: 'x' } }, token)
    expect(res.status).toBeLessThan(500)
    expect((await account(email))?.emailCode?.hash ?? null).toBeNull()
  })

  test('o admin troca', async () => {
    const { id } = await customer()
    const adminEmail = freshEmail()
    await payload.create({
      collection: 'users',
      data: { email: adminEmail, password: 'senha-do-admin-123456', roles: ['admin'] },
    })
    const token = cookieToken(await login(adminEmail, 'senha-do-admin-123456'))
    const other = freshEmail()
    expect((await api('PATCH', `/${id}`, { email: other }, token)).status).toBe(200)
    expect((await account(other))?.id).toBe(id)
  })
})

describe('a barreira depois da senha (refuseUnconfirmedEmail)', () => {
  const user = { id: 1, emailUnconfirmed: true } as unknown as Parameters<
    typeof refuseUnconfirmedEmail
  >[0]['user']
  const req = (context: Record<string, unknown>) =>
    ({ context, payload, t: ((key: string) => key) as unknown }) as unknown as Parameters<
      typeof refuseUnconfirmedEmail
    >[0]['req']

  test('conta por confirmar que chegasse ao login: o mesmo erro da senha errada', async () => {
    await expect(
      refuseUnconfirmedEmail({ req: req({}), user } as Parameters<
        typeof refuseUnconfirmedEmail
      >[0]),
    ).rejects.toBeInstanceOf(AuthenticationError)
  })

  test('conta confirmada: passa como veio', async () => {
    const confirmed = { ...user, emailUnconfirmed: false }
    expect(
      await refuseUnconfirmedEmail({ req: req({}), user: confirmed } as Parameters<
        typeof refuseUnconfirmedEmail
      >[0]),
    ).toBe(confirmed)
  })

  test('no "esqueci a senha", confirma e apaga só o código: a contagem gravada no banco fica', async () => {
    const email = freshEmail()
    catchMail()
    await signup({ name: 'Ana Souza', email, password: PASSWORD })
    const stored = (await account(email))!
    // A conta lida no login, antes de um envio que gravou a contagem.
    const stale = { ...stored, emailCode: { ...stored.emailCode, sentInWindow: 1 } }
    await payload.db.updateOne({
      collection: 'users',
      where: { id: { equals: stored.id } },
      data: { emailCode: { sentInWindow: 3 } },
    })
    await refuseUnconfirmedEmail({
      req: req({ passwordReset: true }),
      user: stale,
    } as unknown as Parameters<typeof refuseUnconfirmedEmail>[0])
    const after = (await account(email))!
    expect(after.emailUnconfirmed).toBe(false)
    expect(after.emailCode).toMatchObject({ hash: null, sentInWindow: 3 })
  })
})
