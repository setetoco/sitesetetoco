import configPromise from '@payload-config'
import { getPayload, type Payload } from 'payload'
import { afterEach, describe, expect, test, vi } from 'vitest'

import e2eConfig from '../../playwright.config'
import perfConfig from '../../playwright.perf.config'
import { brand } from '@/lib/brand'
import {
  EMAIL_SEND_TIMEOUT_MS,
  emailAdapter,
  QUIET_EMAIL_ADAPTER,
  RESEND_TEST_FROM,
} from '@/lib/email'
import { sendOnceHeaders } from '@/lib/emailOnce'

/**
 * E-mail da loja (P-1201): Resend em produção, com chave e remetente obrigatórios; fora dela,
 * Resend só com a chave no ambiente do PC, e nos testes nunca envia. A falha do Resend sobe
 * limpa: nem a mensagem dele (que pode citar endereço) chega ao log ou à resposta.
 */
const KEY = 're_chave_falsa_do_teste'
const FROM = 'pedidos@loja-exemplo.com.br'
const PROD = { NODE_ENV: 'production', RESEND_API_KEY: KEY, EMAIL_FROM: FROM }
const CLIENT = 'cliente.secreta@exemplo.com'

/** O adaptador já iniciado, com um logger espião no lugar do Payload. */
function start(env: Record<string, string | undefined>) {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const payload = { logger } as unknown as Payload
  return { adapter: emailAdapter(env)({ payload }), logger }
}

const message = { to: CLIENT, subject: 'Pedido #12', html: `<p>${CLIENT}</p>` }

/** A contagem do dia e a marca de falha (provadas com o banco em `email-health`). */
const health = vi.hoisted(() => ({ sent: vi.fn(), failed: vi.fn() }))
vi.mock('@/lib/emailHealth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/emailHealth')>()),
  noteEmailSent: health.sent,
  noteEmailFailure: health.failed,
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  health.sent.mockReset()
  health.failed.mockReset()
})

describe('qual adaptador cada ambiente usa', () => {
  test('em produção, chave e remetente ausentes, vazios ou com espaço param a subida com o nome, nunca o valor', () => {
    for (const name of ['RESEND_API_KEY', 'EMAIL_FROM']) {
      for (const value of [undefined, '', ` ${name === 'EMAIL_FROM' ? FROM : KEY} `]) {
        const run = () => emailAdapter({ ...PROD, [name]: value })
        expect(run).toThrow(name)
        if (value) expect(run).not.toThrow(value.trim())
      }
    }
  })

  test('em produção, remetente que não é e-mail ou é o de teste do Resend para a subida', () => {
    for (const from of ['pedidos', 'Loja <pedidos@loja.com.br>', 'a@b', RESEND_TEST_FROM]) {
      expect(() => emailAdapter({ ...PROD, EMAIL_FROM: from })).toThrow('EMAIL_FROM')
    }
  })

  test('em produção, chave que não começa com "re_" (colada errada) para a subida com o nome, nunca o valor', () => {
    for (const key of ['chave_sem_o_comeco', 'e_cortada_no_comeco', 'RE_maiuscula']) {
      const run = () => emailAdapter({ ...PROD, RESEND_API_KEY: key })
      expect(run).toThrow('RESEND_API_KEY')
      expect(run).not.toThrow(key)
    }
  })

  test('em produção, com os dois: Resend, do remetente, com o nome da marca', () => {
    const { adapter } = start(PROD)
    expect(adapter.name).toBe('resend')
    expect(adapter.defaultFromAddress).toBe(FROM)
    expect(adapter.defaultFromName).toBe(brand.name)
  })

  test('nos testes (NODE_ENV=test), mesmo com a chave: nunca envia', () => {
    expect(emailAdapter({ NODE_ENV: 'test', RESEND_API_KEY: KEY })).toBe(QUIET_EMAIL_ADAPTER)
  })

  test('fora de produção sem a chave (ausente ou vazia, como no e2e): nunca envia', () => {
    for (const key of [undefined, '']) {
      expect(emailAdapter({ NODE_ENV: 'development', RESEND_API_KEY: key })).toBe(
        QUIET_EMAIL_ADAPTER,
      )
    }
  })

  test('fora de produção com a chave: Resend, do remetente de teste dele ou do EMAIL_FROM', () => {
    const dev = start({ NODE_ENV: 'development', RESEND_API_KEY: KEY }).adapter
    expect(dev.name).toBe('resend')
    expect(dev.defaultFromAddress).toBe(RESEND_TEST_FROM)
    const own = start({ NODE_ENV: 'development', RESEND_API_KEY: KEY, EMAIL_FROM: FROM }).adapter
    expect(own.defaultFromAddress).toBe(FROM)
  })

  test('a loja usa o adaptador desta regra: no test:int, o que nunca envia', async () => {
    const payload = await getPayload({ config: configPromise })
    expect(payload.email.name).toBe(QUIET_EMAIL_ADAPTER({ payload }).name)
  })

  test('o e2e sobe o servidor sem a chave e o perf com uma falsa: nenhum dos dois envia e-mail de verdade', () => {
    const e2eServers = [e2eConfig.webServer].flat()
    const store = e2eServers.find((server) => server?.command?.includes('pnpm dev'))
    expect(store?.env?.RESEND_API_KEY).toBe('')
    const perfServer = [perfConfig.webServer].flat()[0]
    expect(perfServer?.env?.RESEND_API_KEY).toMatch(/^re_falsa/)
    expect(perfServer?.env?.EMAIL_FROM).toMatch(/@example\.com$/)
  })
})

describe('o adaptador que nunca envia', () => {
  test('não chama a rede e loga sem destinatário, assunto nem corpo', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const { adapter, logger } = start({ NODE_ENV: 'test' })
    await adapter.sendEmail(message)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalledTimes(1)
    const logged = JSON.stringify(logger.info.mock.calls)
    expect(logged).not.toContain(CLIENT)
    expect(logged).not.toContain('Pedido #12')
  })
})

describe('o envio pelo Resend', () => {
  test('envia com a chave e o remetente com o nome da marca', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ id: 'email-1' }, { status: 200 }))
    const { adapter } = start(PROD)
    await expect(adapter.sendEmail(message)).resolves.toEqual({ id: 'email-1' })
    const [url, init] = fetchSpy.mock.calls[0]!
    expect(url).toBe('https://api.resend.com/emails')
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`)
    expect(JSON.parse(String(init?.body))).toEqual({
      from: `${brand.name} <${FROM}>`,
      to: CLIENT,
      subject: 'Pedido #12',
      html: `<p>${CLIENT}</p>`,
    })
    expect(Object.keys(init?.headers as object).sort()).toEqual(['Authorization', 'Content-Type'])
  })

  // As formas de endereço que o Payload aceita (as do nodemailer), no corpo que o Resend lê.
  test('endereços com nome e em lista; cópia, resposta e texto puro', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ id: 'email-1' }, { status: 200 }))
    const { adapter } = start(PROD)
    await adapter.sendEmail({
      from: { name: 'Painel', address: 'painel@loja-exemplo.com.br' },
      to: [{ name: 'Ana', address: 'ana@exemplo.com' }, 'bia@exemplo.com'],
      cc: 'copia@exemplo.com',
      bcc: { name: '', address: 'oculta@exemplo.com' },
      replyTo: 'resposta@exemplo.com',
      subject: 'Oi',
      text: 'texto',
    })
    expect(JSON.parse(String(fetchSpy.mock.calls[0]![1]?.body))).toEqual({
      from: 'Painel <painel@loja-exemplo.com.br>',
      to: ['ana@exemplo.com', 'bia@exemplo.com'],
      cc: 'copia@exemplo.com',
      bcc: ['oculta@exemplo.com'],
      reply_to: 'resposta@exemplo.com',
      subject: 'Oi',
      text: 'texto',
    })
  })

  // B1 do item 7: a chave vai no cabeçalho do pedido ao Resend, nunca dentro do e-mail.
  test('a chave anti-repetição vai no cabeçalho do pedido, e não no e-mail', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ id: 'email-1' }, { status: 200 }))
    const { adapter } = start(PROD)
    await adapter.sendEmail({ ...message, headers: sendOnceHeaders('tarefa/1') })
    const init = fetchSpy.mock.calls[0]![1]!
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toMatch(
      /^tarefa\/1\/[0-9a-f]{64}$/,
    )
    expect(JSON.parse(String(init.body))).not.toHaveProperty('headers')
  })

  // A mesma chave com outro corpo é recusada (409): qualquer parte do e-mail que muda troca a chave.
  test('o mesmo e-mail repete a chave; outro texto, destinatário ou remetente a troca', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => Response.json({ id: 'email-1' }, { status: 200 }))
    const headers = sendOnceHeaders('tarefa/1')
    const send = async (extra: object, env = PROD) => {
      await start(env).adapter.sendEmail({ ...message, ...extra, headers })
      const init = fetchSpy.mock.lastCall![1]!
      return (init.headers as Record<string, string>)['Idempotency-Key']
    }
    const first = await send({})
    expect(await send({})).toBe(first)
    const others = [
      await send({ html: '<p>Outro</p>' }),
      await send({ text: 'Outro' }),
      await send({ subject: 'Outro' }),
      await send({ to: 'outra@exemplo.com' }),
      await send({}, { ...PROD, EMAIL_FROM: 'outro@loja-exemplo.com.br' }),
    ]
    expect(new Set([first, ...others]).size).toBe(6)
  })

  test.each([
    ['anexo', { attachments: [{ filename: 'a.pdf', content: 'x' }] }],
    ['outro cabeçalho', { headers: { 'X-Outro': '1' } }],
    ['sem destinatário', { to: undefined }],
  ])('o que a loja não manda (%s): erro, e nada vai à rede', async (_name, extra) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const { adapter } = start(PROD)
    await expect(adapter.sendEmail({ ...message, ...extra })).rejects.toThrow(/^E-mail: /)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  test.each([
    ['200 sem o id do envio', Response.json({}, { status: 200 }), 'http_200'],
    ['200 que não é JSON', new Response('<html>ok</html>', { status: 200 }), 'http_200'],
    ['recusa em HTML', new Response(`<p>${CLIENT}</p>`, { status: 502 }), 'http_502'],
    ['corpo vazio', new Response(null, { status: 500 }), 'http_500'],
  ])('resposta torta (%s) é falha, com o status no código', async (_name, response, code) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(response)
    const { adapter } = start(PROD)
    const error = await adapter.sendEmail(message).catch((err: unknown) => err)
    expect(error).toMatchObject({ name: 'CleanError', originalName: 'ResendError', code })
    expect((error as Error).message).not.toContain(CLIENT)
    expect(health.sent).not.toHaveBeenCalled()
  })

  test('recusa do Resend: erro limpo (sem a mensagem dele, sem status público) com o status como código', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json(
        {
          statusCode: 403,
          name: 'validation_error',
          message: `You can only send testing emails to your own email address (${CLIENT}).`,
        },
        { status: 403 },
      ),
    )
    const { adapter } = start(PROD)
    const error = await adapter.sendEmail(message).catch((err: unknown) => err)
    expect(error).toBeInstanceOf(Error)
    expect(
      JSON.stringify({ ...(error as object), message: (error as Error).message }),
    ).not.toContain(CLIENT)
    expect((error as Error).message).not.toContain('validation_error')
    // Sem `status`: o Payload trata como 500 e não mostra a mensagem a quem pediu.
    expect((error as { status?: unknown }).status).toBeUndefined()
    expect((error as { cause?: unknown }).cause).toBeUndefined()
    expect(error).toMatchObject({
      name: 'CleanError',
      originalName: 'ResendError',
      code: 'http_403',
    })
  })

  // P-2469: a chave que não é uma chave válida responde 400, o mesmo status de um pedido torto.
  test('chave inválida (400 "API key is invalid"): código próprio, sem a frase do Resend', async () => {
    for (const status of [400, 401]) {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        Response.json(
          { statusCode: status, name: 'validation_error', message: 'API key is invalid' },
          { status },
        ),
      )
      const { adapter } = start(PROD)
      const error = await adapter.sendEmail(message).catch((err: unknown) => err)
      expect(error).toMatchObject({
        name: 'CleanError',
        originalName: 'ResendError',
        code: 'chave_invalida',
      })
      expect(
        JSON.stringify({ ...(error as object), message: (error as Error).message }),
      ).not.toContain('API key')
      expect(health.failed.mock.lastCall![1]).toBe('chave_invalida')
    }
  })

  test.each([
    ['outro 400 de validação', 'validation_error', 'Invalid `from` field.'],
    ['a frase da chave dentro de outra', 'validation_error', `API key is invalid for ${CLIENT}`],
    ['a frase da chave com outro nome', 'invalid_idempotency_key', 'API key is invalid'],
  ])(
    '%s: segue como http_400 (só a frase exata da chave vira o código dela)',
    async (_n, name, text) => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        Response.json({ statusCode: 400, name, message: text }, { status: 400 }),
      )
      const { adapter } = start(PROD)
      await expect(adapter.sendEmail(message)).rejects.toMatchObject({ code: 'http_400' })
    },
  )

  test('falha de rede: erro limpo com o código da causa, nunca a chave', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(
      Object.assign(new TypeError(`fetch failed ${KEY}`), { cause: { code: 'ECONNRESET' } }),
    )
    const { adapter } = start(PROD)
    const error = await adapter.sendEmail(message).catch((err: unknown) => err)
    expect(error).toMatchObject({
      name: 'CleanError',
      originalName: 'TypeError',
      code: 'ECONNRESET',
    })
    expect(
      JSON.stringify({ ...(error as object), message: (error as Error).message }),
    ).not.toContain(KEY)
  })

  describe('o que o dono fica sabendo', () => {
    const ok = () =>
      vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(Response.json({ id: 'email-1' }, { status: 200 }))

    test.each([
      ['1 destinatário', { to: CLIENT }, 1],
      ['2 na lista', { to: [CLIENT, 'dono@exemplo.com'] }, 2],
      ['2 num texto só, com vírgula', { to: `${CLIENT}, dono@exemplo.com` }, 2],
      ['com cópia e cópia oculta', { to: CLIENT, cc: ['a@exemplo.com'], bcc: 'b@exemplo.com' }, 3],
      ['endereço com nome', { to: [{ name: 'Ana', address: CLIENT }] }, 1],
    ])('o envio que deu certo conta os destinatários (%s)', async (_name, to, count) => {
      ok()
      const { adapter } = start(PROD)
      await adapter.sendEmail({ subject: 'Pedido #12', text: 'oi', ...to })
      expect(health.sent).toHaveBeenCalledTimes(1)
      expect(health.sent.mock.calls[0]![1]).toBe(count)
      expect(health.failed).not.toHaveBeenCalled()
    })

    test('o envio que falhou não conta, e o código da falha vai para a marca', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        Response.json(
          { statusCode: 429, name: 'daily_quota_exceeded', message: 'x' },
          { status: 429 },
        ),
      )
      const { adapter } = start(PROD)
      await expect(adapter.sendEmail(message)).rejects.toMatchObject({ code: 'http_429' })
      expect(health.sent).not.toHaveBeenCalled()
      expect(health.failed).toHaveBeenCalledTimes(1)
      expect(health.failed.mock.calls[0]![1]).toBe('http_429')
    })

    test('a contagem ou a marca que lançam não mudam o resultado do envio', async () => {
      ok()
      health.sent.mockRejectedValue(new Error('contador fora'))
      const { adapter } = start(PROD)
      await expect(adapter.sendEmail(message)).resolves.toEqual({ id: 'email-1' })
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({}, { status: 500 }))
      health.failed.mockRejectedValue(new Error('marca fora'))
      await expect(adapter.sendEmail(message)).rejects.toMatchObject({ code: 'http_500' })
    })

    test('o Resend que não responde no prazo: erro limpo "sem_resposta", marcado, e o envio não fica preso', async () => {
      vi.useFakeTimers()
      // Como o `fetch` de verdade: só solta quem espera se o pedido for cancelado.
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(
          (_url, init) =>
            new Promise<Response>((_, reject) =>
              init?.signal?.addEventListener('abort', () =>
                reject(new DOMException('This operation was aborted', 'AbortError')),
              ),
            ),
        )
      const { adapter } = start(PROD)
      const outcome = adapter.sendEmail(message).catch((err: unknown) => err)
      await vi.advanceTimersByTimeAsync(EMAIL_SEND_TIMEOUT_MS - 1)
      expect(health.failed).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(fetchSpy.mock.calls[0]![1]?.signal?.aborted).toBe(true)
      expect(await outcome).toMatchObject({ name: 'CleanError', code: 'sem_resposta' })
      expect(health.failed.mock.calls[0]![1]).toBe('sem_resposta')
      expect(health.sent).not.toHaveBeenCalled()
    })

    test('o envio que respondeu não deixa o relógio do prazo armado', async () => {
      vi.useFakeTimers()
      ok()
      const { adapter } = start(PROD)
      await adapter.sendEmail(message)
      expect(vi.getTimerCount()).toBe(0)
    })
  })
})
