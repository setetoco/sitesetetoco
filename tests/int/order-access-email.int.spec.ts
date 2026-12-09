// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { sendOrderAccessEmail } from '@/lib/orders/sendOrderAccessEmail'
import { TOO_MANY_REQUESTS } from '@/lib/rateLimit'

/**
 * "Acompanhar pedido" (convidado): o link de acesso vai só para o e-mail gravado no
 * pedido. O e-mail digitado vale sem diferença de maiúscula e minúscula nem espaço nas
 * pontas ("Maria@X.com " acha o pedido de "maria@x.com"), e o link leva o e-mail como
 * está gravado (a tela do pedido compara com ele). Número que não é id do banco nem
 * vai ao banco. A resposta é sempre a mesma (não diz se o pedido existe).
 */
const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  sendEmail: vi.fn(),
  logError: vi.fn(),
  consumeLimit: vi.fn(),
}))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.5' }),
}))
vi.mock('@/lib/rateLimit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/rateLimit')>()),
  consumeLimit: mocks.consumeLimit,
}))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => ({
    find: mocks.find,
    sendEmail: mocks.sendEmail,
    logger: { error: mocks.logError },
  }),
}))

const STORED = 'maria@example.com'
const TOKEN = '6f9c1d2e-0000-4000-8000-000000000000'
const order = { id: 7, accessToken: TOKEN, customerEmail: STORED }

beforeEach(() => {
  mocks.consumeLimit.mockResolvedValue({ ok: true })
})
afterEach(() => {
  vi.resetAllMocks()
})

describe('sendOrderAccessEmail', () => {
  test('e-mail com maiúsculas e espaços acha o pedido; o link leva o e-mail gravado', async () => {
    mocks.find.mockResolvedValue({ docs: [order] })

    expect(await sendOrderAccessEmail({ email: '  Maria@Example.COM ', orderID: '7' })).toEqual({
      success: true,
    })
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1)
    const [{ to, html }] = mocks.sendEmail.mock.calls[0]!
    expect(to).toBe(STORED)
    expect(html).toContain(`/orders/7?email=${encodeURIComponent(STORED)}&accessToken=${TOKEN}`)
  })

  test('busca só pelo número, com acesso de servidor e só os campos do link', async () => {
    mocks.find.mockResolvedValue({ docs: [] })

    await sendOrderAccessEmail({ email: STORED, orderID: '7' })
    expect(mocks.find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'orders',
        where: { id: { equals: 7 } },
        overrideAccess: true,
        depth: 0,
        limit: 1,
        select: { customerEmail: true, accessToken: true },
      }),
    )
  })

  test('número como a loja mostra ("#7"): acha o pedido', async () => {
    mocks.find.mockResolvedValue({ docs: [order] })

    await sendOrderAccessEmail({ email: STORED, orderID: '#7' })
    expect(mocks.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { equals: 7 } } }),
    )
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1)
  })

  test('outro e-mail: não envia nada, e a resposta é a mesma', async () => {
    mocks.find.mockResolvedValue({ docs: [order] })

    expect(await sendOrderAccessEmail({ email: 'outra@example.com', orderID: '7' })).toEqual({
      success: true,
    })
    expect(mocks.sendEmail).not.toHaveBeenCalled()
  })

  test('pedido sem e-mail gravado (compra com conta): não envia nada', async () => {
    mocks.find.mockResolvedValue({ docs: [{ ...order, customerEmail: null }] })

    await sendOrderAccessEmail({ email: STORED, orderID: '7' })
    expect(mocks.sendEmail).not.toHaveBeenCalled()
  })

  test.each(['abc', '', '#', '##7', '# 7', '0', '-1', '7.5', ' 7', '2147483648', '1'.repeat(30)])(
    'número %j não é id do banco: nem vai ao banco',
    async (orderID) => {
      expect(await sendOrderAccessEmail({ email: STORED, orderID })).toEqual({ success: true })
      expect(mocks.find).not.toHaveBeenCalled()
    },
  )

  test('e-mail vazio: nem vai ao banco', async () => {
    expect(await sendOrderAccessEmail({ email: '   ', orderID: '7' })).toEqual({ success: true })
    expect(mocks.find).not.toHaveBeenCalled()
  })

  test('limite por IP: passou dele, nem vai ao banco nem manda e-mail; a frase do limite volta', async () => {
    mocks.find.mockResolvedValue({ docs: [order] })
    mocks.consumeLimit.mockResolvedValue({ ok: false, retryAfter: 60 })
    expect(await sendOrderAccessEmail({ email: STORED, orderID: '7' })).toEqual({
      success: false,
      error: TOO_MANY_REQUESTS,
    })
    expect(mocks.consumeLimit).toHaveBeenCalledWith(
      expect.anything(),
      'orderAccess',
      expect.any(Headers),
    )
    expect(mocks.find).not.toHaveBeenCalled()
    expect(mocks.sendEmail).not.toHaveBeenCalled()
  })
})
