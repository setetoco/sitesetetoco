// @vitest-environment node
import { type PostgresAdapter, sql } from '@payloadcms/db-postgres'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { emailAdapter } from '@/lib/email'
import { marksEmailFailure } from '@/lib/emailFailure'
import {
  EMAIL_ALERT_AT,
  EMAIL_FAILURE_NOTICE,
  emailFailing,
  noteEmailFailure,
  noteEmailSent,
  resendDay,
} from '@/lib/emailHealth'
import { resetRateLimiters, storedKey } from '@/lib/rateLimit'
import { OWNER_ALERTS, sendOwnerAlert } from '@/payments/jobs/ownerAlert'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { clearPaymentJobs, queuedOwnerAlerts } from '../helpers/paymentQueue'

/**
 * Os e-mails da loja saem todos pelo Resend, que no plano grátis manda 100 por dia. O dono fica
 * sabendo antes de acabar (aviso por e-mail aos 80) e quando um envio falha (marca no painel):
 * sem e-mail, a conta nova não recebe o código e não compra.
 */
let payload: Payload
const startedAt = new Date()
const db = () => (payload.db as unknown as PostgresAdapter).drizzle
const clearCounters = () =>
  db().execute(
    sql`delete from rate_limits where key like 'emailsDay:%' or key like 'emailDayAlert:%' or key like 'emailFailure:%'`,
  )
const keys = async () =>
  (
    await db().execute(
      sql`select key, points from rate_limits where key like 'email%' order by key`,
    )
  ).rows as { key: string; points: number }[]

/** 29/12/2026, 12h em UTC. */
const NOON = Date.UTC(2026, 11, 29, 12)
const DAY = '2026-12-29'

beforeAll(async () => {
  payload = await getPayload({ config })
})
beforeEach(async () => {
  resetRateLimiters()
  await clearCounters()
  await clearPaymentJobs(payload)
})
afterEach(() => vi.restoreAllMocks())
afterAll(async () => {
  await clearCounters()
  await clearPaymentJobs(payload)
  await deleteDocsCreatedSince(startedAt)
})

describe('o dia do Resend', () => {
  test('é o dia do calendário em UTC: vira à meia-noite de lá (21h de Brasília)', () => {
    expect(resendDay(Date.UTC(2026, 11, 29, 0, 0, 0))).toBe('2026-12-29')
    expect(resendDay(Date.UTC(2026, 11, 29, 23, 59, 59, 999))).toBe('2026-12-29')
    expect(resendDay(Date.UTC(2026, 11, 30, 0, 0, 0))).toBe('2026-12-30')
    // 21h do dia 29 em Brasília já é o dia 30 do Resend.
    expect(resendDay(Date.parse('2026-12-29T21:00:00-03:00'))).toBe('2026-12-30')
  })
})

describe('a contagem do dia', () => {
  test('cada destinatário conta 1, no dia do Resend', async () => {
    await noteEmailSent(payload, 1, NOON)
    await noteEmailSent(payload, 3, NOON)
    expect(await keys()).toEqual([{ key: storedKey(payload, 'emailsDay', DAY), points: 4 }])
  })

  test(`abaixo de ${EMAIL_ALERT_AT}, nenhum aviso; ao chegar lá, 1 aviso ao dono, e só 1 no dia`, async () => {
    await noteEmailSent(payload, EMAIL_ALERT_AT - 1, NOON)
    expect(await queuedOwnerAlerts(payload)).toEqual([])
    await noteEmailSent(payload, 1, NOON)
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'emails-perto-do-limite' }])
    await noteEmailSent(payload, 1, NOON)
    await noteEmailSent(payload, 5, NOON)
    // Outro servidor (os contadores em memória do zero) também não avisa de novo.
    resetRateLimiters()
    await noteEmailSent(payload, 1, NOON)
    expect(await queuedOwnerAlerts(payload)).toHaveLength(1)
  })

  test('um envio só que pula o número (2 admins): avisa do mesmo jeito', async () => {
    await noteEmailSent(payload, EMAIL_ALERT_AT - 1, NOON)
    await noteEmailSent(payload, 2, NOON)
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'emails-perto-do-limite' }])
  })

  test('o dia seguinte do Resend começa do zero, e avisa de novo se chegar lá', async () => {
    await noteEmailSent(payload, EMAIL_ALERT_AT, NOON)
    const next = NOON + 12 * 60 * 60 * 1000
    await noteEmailSent(payload, EMAIL_ALERT_AT - 1, next)
    expect(await queuedOwnerAlerts(payload)).toHaveLength(1)
    await noteEmailSent(payload, 1, next)
    expect(await queuedOwnerAlerts(payload)).toHaveLength(2)
  })

  test('o contador que falha não lança (o e-mail já saiu) e vai ao log sem dado', async () => {
    const error = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    const broken = { ...payload, db: {}, logger: payload.logger } as unknown as Payload
    resetRateLimiters()
    await expect(noteEmailSent(broken, 1, NOON)).resolves.toBeUndefined()
    await expect(noteEmailFailure(broken, 'http_429')).resolves.toBeUndefined()
    await expect(emailFailing(broken)).resolves.toBe(false)
    expect(error).toHaveBeenCalled()
    resetRateLimiters()
  })
})

describe('o banco fora do ar na hora de contar ou marcar', () => {
  // O limite abre conexões próprias com o construtor e as opções do pool da loja.
  class DownPool {
    options = {}
    query = () => Promise.reject(new Error('banco fora'))
    on() {}
    end = async () => undefined
  }
  const down = () => {
    const error = vi.fn()
    const broken = { db: { pool: new DownPool() }, secret: 'segredo-de-teste', logger: { error } }
    return { broken: broken as unknown as Payload, error }
  }
  beforeEach(() => resetRateLimiters())
  afterEach(() => resetRateLimiters())

  // A marca e a contagem valem para todos os servidores: guardadas só na memória de um, o painel
  // (em outro) não as veria, e ninguém ficaria sabendo.
  test('a marca de falha não fica só na memória do servidor: não marca, e o log diz', async () => {
    const { broken, error } = down()
    await expect(noteEmailFailure(broken, 'http_429')).resolves.toBeUndefined()
    expect(error).toHaveBeenCalledTimes(1)
    expect(error.mock.calls[0]?.[0]).toMatchObject({
      msg: 'E-mails: falha ao marcar o envio que falhou',
    })
    await expect(emailFailing(broken)).resolves.toBe(false)
    expect(error).toHaveBeenCalledTimes(2)
    expect(error.mock.calls[1]?.[0]).toMatchObject({
      msg: 'E-mails: falha ao ler a marca de envio que falhou',
    })
  })

  test('o envio que deu certo não lança, e o log diz o que não foi gravado', async () => {
    const { broken, error } = down()
    await expect(noteEmailSent(broken, 1, NOON)).resolves.toBeUndefined()
    expect(error.mock.calls.map(([entry]) => (entry as { msg: string }).msg)).toEqual([
      'E-mails: falha ao tirar a marca de envio que falhou',
      'E-mails: falha ao contar o envio do dia',
    ])
  })
})

describe('o aviso ao dono', () => {
  test('o texto do dono, com o número e sem dado de cliente', async () => {
    expect(OWNER_ALERTS['emails-perto-do-limite']).toEqual({
      subject: 'e-mails da loja perto do limite do dia',
      body: 'A loja já mandou 80 e-mails hoje, e o plano do Resend manda 100 por dia. Passando disso, conta nova não recebe o código e não consegue comprar. Confira o painel do Resend. Este aviso sai 1 vez por dia.',
    })
    expect(OWNER_ALERTS['emails-perto-do-limite'].body).toContain(`${EMAIL_ALERT_AT} e-mails`)
    await payload.create({
      collection: 'users',
      data: {
        email: `dono-emails-${startedAt.getTime()}@exemplo.com.br`,
        password: 'senha-longa-do-dono-de-teste',
        roles: ['admin'],
      },
    })
    const send = vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined as never)
    await sendOwnerAlert(await createLocalReq({}, payload), { kind: 'emails-perto-do-limite' }, 1)
    const message = send.mock.calls[0]![0] as { subject: string; text: string }
    expect(message.subject).toBe('Loja 7 Toco: e-mails da loja perto do limite do dia')
    expect(message.text).toBe(
      `${OWNER_ALERTS['emails-perto-do-limite'].body}\n\nAviso automático da Loja 7 Toco.`,
    )
  })
})

describe('a marca de envio que falhou', () => {
  test.each([
    ['http_401', true, 'a chave falta ou não vale'],
    ['http_403', true, 'a chave ou o domínio foram recusados'],
    ['http_429', true, 'a cota ou o ritmo acabaram'],
    ['http_500', true, 'o Resend caiu'],
    ['http_503', true, 'o Resend caiu'],
    ['sem_resposta', true, 'o Resend não respondeu no prazo'],
    ['ECONNRESET', true, 'a rede caiu'],
    [undefined, true, 'falha sem código'],
    ['http_400', false, 'o pedido estava torto'],
    ['http_422', false, 'o endereço foi recusado'],
    ['chave_invalida', true, 'a chave não é uma chave válida (P-2469)'],
    ['http_451', true, 'resposta que a loja não espera: na dúvida, o dono fica sabendo'],
    ['http_404', true, 'resposta que a loja não espera: na dúvida, o dono fica sabendo'],
    ['http_200', true, 'resposta que a loja não espera: na dúvida, o dono fica sabendo'],
  ])('%s marca? %s (%s)', (code, marks, _why) => {
    expect(marksEmailFailure(code)).toBe(marks)
  })

  test('falha de chave, cota ou serviço marca; o envio seguinte que dá certo desmarca', async () => {
    expect(await emailFailing(payload)).toBe(false)
    await noteEmailFailure(payload, 'http_429')
    expect(await emailFailing(payload)).toBe(true)
    // Vale para todos os servidores: a marca é do banco.
    resetRateLimiters()
    expect(await emailFailing(payload)).toBe(true)
    await noteEmailFailure(payload, 'http_401')
    expect(await emailFailing(payload)).toBe(true)
    await noteEmailSent(payload, 1, NOON)
    expect(await emailFailing(payload)).toBe(false)
  })

  // P-2469, pelo caminho de envio de verdade: só o Resend é falso.
  test.each([
    [400, 'validation_error', 'API key is invalid', true],
    [401, 'validation_error', 'API key is invalid', true],
    [400, 'validation_error', 'Invalid `to` field.', false],
    [422, 'validation_error', 'Invalid `to` field.', false],
  ])('o Resend responde %i %s "%s": marca? %s', async (status, name, text, marks) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ statusCode: status, name, message: text }, { status }),
    )
    const adapter = emailAdapter({
      NODE_ENV: 'production',
      RESEND_API_KEY: 're_chave_falsa_do_teste',
      EMAIL_FROM: 'pedidos@loja-exemplo.com.br',
    })({ payload })
    await expect(
      adapter.sendEmail({ to: 'cliente@exemplo.com', subject: 'Código', text: '123456' }),
    ).rejects.toBeInstanceOf(Error)
    expect(await emailFailing(payload)).toBe(marks)
  })

  test('endereço recusado não marca', async () => {
    await noteEmailFailure(payload, 'http_422')
    expect(await emailFailing(payload)).toBe(false)
    expect(await keys()).toEqual([])
  })

  test('a frase do painel é a do dono', () => {
    expect(EMAIL_FAILURE_NOTICE).toBe(
      'A loja não conseguiu enviar um e-mail (código da conta, link de senha ou aviso). Enquanto isso durar, conta nova não confirma o e-mail e não compra. Confira a chave e a cota no painel do Resend.',
    )
  })
})
