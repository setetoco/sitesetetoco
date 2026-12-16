// @vitest-environment node
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { contactFormData } from '@/endpoints/seed/contact-form'
import { ROBOT } from '@/lib/turnstileMessages'
import type { Form } from '@/payload-types'
import config from '@/payload.config'

import { dropVisitorAddressedEmails } from '@/lib/forms/contactGuard'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { HUMAN_TOKEN, siteverified } from '../helpers/fakeSiteverify'

/**
 * O formulário de contato (decisão 7 da parte 6): o anti-robô antes de gravar o envio e de
 * mandar qualquer e-mail, e nenhum e-mail para um endereço que o visitante digitou (um robô
 * faria a loja mandar e-mail a quem quisesse, e o remetente da loja perderia a reputação).
 */
let payload: Payload
const startedAt = new Date()
const STORE = 'contato@loja.exemplo.com.br'
const VISITOR = 'visitante@exemplo.com.br'

type Mail = { to?: string; cc?: string; bcc?: string; from?: string; replyTo?: string }
let mails: Mail[]

type EmailConfig = {
  emailTo?: string
  cc?: string
  bcc?: string
  replyTo?: string
  emailFrom?: string
}

/** O corpo do e-mail (texto rico de um parágrafo). */
const message: NonNullable<NonNullable<Form['emails']>[number]['message']> = {
  root: {
    type: 'root',
    children: [
      {
        type: 'paragraph',
        children: [{ type: 'text', text: 'Mensagem nova do site.', version: 1 }],
        version: 1,
      },
    ],
    direction: null,
    format: '',
    indent: 0,
    version: 1,
  },
}

/** Um formulário de contato do painel (o do seed), com os e-mails pedidos. */
async function contactForm(emails: EmailConfig[]): Promise<number> {
  const seed = contactFormData()
  const form = await payload.create({
    collection: 'forms',
    data: {
      ...seed,
      title: `Contato ${Date.now()}`,
      emails: emails.map((email) => ({ subject: 'Mensagem do site', message, ...email })),
    },
  })
  return form.id
}

const submission = (form: number, extra: Record<string, unknown> = {}) => ({
  form,
  submissionData: [
    { field: 'full-name', value: 'Ana' },
    { field: 'email', value: VISITOR },
    { field: 'message', value: 'Olá' },
  ],
  ...extra,
})

const post = (body: unknown, headers: Record<string, string> = {}) =>
  handleEndpoints({
    config,
    request: new Request('http://localhost:3000/api/form-submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
  })

const submissionsOf = async (form: number) =>
  (
    await payload.find({
      collection: 'form-submissions',
      where: { form: { equals: form } },
      depth: 0,
    })
  ).docs

beforeAll(async () => {
  payload = await getPayload({ config })
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => deleteDocsCreatedSince(startedAt))

function catchMail() {
  mails = []
  vi.spyOn(payload, 'sendEmail').mockImplementation(async (message) => {
    mails.push(message as Mail)
  })
}

describe('anti-robô no envio do formulário', () => {
  test.each([
    ['sem token', {}],
    ['token recusado pela Cloudflare', { turnstileToken: 'token-de-robo' }],
    ['token que não é texto', { turnstileToken: { a: 1 } }],
  ])('%s: 403 com o texto do anti-robô, nada gravado nem mandado', async (_name, extra) => {
    const form = await contactForm([{ emailTo: STORE }])
    catchMail()
    const res = await post(submission(form, extra))
    expect(res.status).toBe(403)
    expect((await res.json()).errors?.[0]?.message).toBe(ROBOT)
    expect(await submissionsOf(form)).toEqual([])
    expect(mails).toEqual([])
  })

  test('com o token aceito: grava (sem o token) e manda à loja; o token vai à Cloudflare com o IP', async () => {
    const form = await contactForm([{ emailTo: STORE, replyTo: '{{email}}' }])
    catchMail()
    siteverified.length = 0
    const res = await post(submission(form, { turnstileToken: HUMAN_TOKEN }), {
      'x-forwarded-for': '203.0.113.5',
    })
    expect(res.status).toBe(201)
    expect(siteverified).toEqual([{ response: HUMAN_TOKEN, remoteip: '203.0.113.5' }])
    const [saved] = await submissionsOf(form)
    expect(JSON.stringify(saved)).not.toContain(HUMAN_TOKEN)
    // A loja recebe; a resposta vai a quem escreveu (responder não é mandar).
    expect(mails).toHaveLength(1)
    expect(mails[0]).toMatchObject({ to: STORE, replyTo: VISITOR })
  })

  test('o admin logado (o painel) grava sem token; quem não é admin, não', async () => {
    const form = await contactForm([])
    const tokenOf = async (roles: ('admin' | 'customer')[]) => {
      const email = `contato-${roles[0]}-${Date.now()}@exemplo.com.br`
      await payload.create({
        collection: 'users',
        data: { email, password: 'senha-longa-123', roles },
      })
      const { token } = await payload.login({
        collection: 'users',
        data: { email, password: 'senha-longa-123' },
      })
      return token!
    }
    try {
      const admin = await post(submission(form), {
        Authorization: `JWT ${await tokenOf(['admin'])}`,
      })
      expect(admin.status).toBe(201)
      const customer = await post(submission(form), {
        Authorization: `JWT ${await tokenOf(['customer'])}`,
      })
      expect(customer.status).toBe(403)
      expect(await submissionsOf(form)).toHaveLength(1)
    } finally {
      await payload.delete({
        collection: 'users',
        where: { email: { like: 'contato-' } },
      })
    }
  })

  test('a Local API (o seed, o servidor) grava sem token', async () => {
    const form = await contactForm([])
    const saved = await payload.create({
      collection: 'form-submissions',
      data: submission(form),
    })
    expect(saved.id).toBeTruthy()
  })
})

describe('nenhum e-mail a endereço digitado pelo visitante', () => {
  test.each([
    ['destino', { emailTo: '{{email}}' }],
    ['destino entre outros', { emailTo: `${STORE}, {{email}}` }],
    ['destino com nome', { emailTo: '"Cliente" <{{email}}>' }],
    ['cópia', { emailTo: STORE, cc: '{{email}}' }],
    ['cópia oculta', { emailTo: STORE, bcc: '{{ email }}' }],
    ['remetente', { emailTo: STORE, emailFrom: '{{email}}' }],
  ])('%s vindo do formulário: esse e-mail não sai; os outros saem', async (_name, email) => {
    const form = await contactForm([email, { emailTo: STORE }])
    catchMail()
    const res = await post(submission(form, { turnstileToken: HUMAN_TOKEN }))
    expect(res.status).toBe(201)
    expect(mails).toHaveLength(1)
    expect(JSON.stringify(mails)).not.toContain(VISITOR)
  })

  test('o formulário vindo como objeto (com depth) também é conferido', async () => {
    const form = await contactForm([{ emailTo: '{{email}}' }, { emailTo: STORE }])
    const emails = [{ to: VISITOR }, { to: STORE }] as Parameters<
      typeof dropVisitorAddressedEmails
    >[0]
    const kept = await dropVisitorAddressedEmails(emails, {
      data: { form: { id: form } },
      req: { payload },
    } as unknown as Parameters<typeof dropVisitorAddressedEmails>[1])
    expect(kept).toEqual([{ to: STORE }])
  })

  test('sem formulário identificável, nenhum e-mail sai', async () => {
    const kept = await dropVisitorAddressedEmails(
      [{ to: STORE }] as Parameters<typeof dropVisitorAddressedEmails>[0],
      { data: {}, req: { payload } } as unknown as Parameters<typeof dropVisitorAddressedEmails>[1],
    )
    expect(kept).toEqual([])
  })

  test('o endereço digitado em maiúsculas, com espaços, também não recebe', async () => {
    const form = await contactForm([{ emailTo: '{{email}}' }])
    catchMail()
    const body = submission(form, { turnstileToken: HUMAN_TOKEN })
    body.submissionData[1]!.value = `  ${VISITOR.toUpperCase()} `
    expect((await post(body)).status).toBe(201)
    expect(mails).toEqual([])
  })
})
