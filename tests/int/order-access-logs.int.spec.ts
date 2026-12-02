// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest'

import OrderPage from '@/app/(app)/(account)/orders/[id]/page'
import { sendOrderAccessEmail } from '@/components/forms/FindOrderForm/sendOrderAccessEmail'

/**
 * Etapa 11, tarefa 20E (correção 1): quando "Acompanhar pedido" ou a tela do
 * pedido falham, o log diz o bastante para achar a causa (código do erro e,
 * no envio do link, o passo que falhou) sem levar o e-mail, o token nem a
 * mensagem do erro. O cliente continua vendo o mesmo de antes.
 */
const EMAIL = 'cliente@example.com'
const TOKEN = 'token-de-teste'
const ORDER_ID = '99999999999999999999'

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  sendEmail: vi.fn(),
  logError: vi.fn(),
}))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => ({
    auth: async () => ({ user: null }),
    find: mocks.find,
    sendEmail: mocks.sendEmail,
    logger: { error: mocks.logError },
  }),
}))
vi.mock('next/headers.js', () => ({ headers: async () => new Headers() }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))

/** O formato do `DrizzleQueryError`: nome `Error`, parâmetros na mensagem, código em `cause`. */
const databaseError = () =>
  Object.assign(new Error(`Failed query: select …\nparams: ${ORDER_ID},${TOKEN},${EMAIL}`), {
    cause: Object.assign(new Error('out of range'), { code: '22003' }),
  })
/** O formato do erro do nodemailer: `code` no próprio erro, endereço na mensagem. */
const mailError = () =>
  Object.assign(new Error(`No recipients defined: ${EMAIL}`), { code: 'EENVELOPE' })

/** Tudo o que o log recebeu, como texto: nada de e-mail, token ou mensagem do erro. */
const expectNoPersonalData = () =>
  expect(JSON.stringify(mocks.logError.mock.calls)).not.toMatch(
    new RegExp(`${EMAIL}|${TOKEN}|Failed query|No recipients`),
  )

afterEach(() => {
  vi.resetAllMocks()
})

describe('sendOrderAccessEmail', () => {
  test('falha na busca do pedido: o log traz o passo `find` e o código do banco', async () => {
    mocks.find.mockRejectedValue(databaseError())

    expect(await sendOrderAccessEmail({ email: EMAIL, orderID: ORDER_ID })).toEqual({
      success: true,
    })
    expect(mocks.logError.mock.calls).toEqual([
      [
        {
          msg: 'Falha ao enviar o acesso ao pedido',
          orderID: ORDER_ID,
          step: 'find',
          errorName: 'Error',
          code: '22003',
        },
      ],
    ])
    expectNoPersonalData()
  })

  test('falha no envio do e-mail: o log traz o passo `send` e o código do nodemailer', async () => {
    mocks.find.mockResolvedValue({ docs: [{ id: 7, accessToken: TOKEN, customerEmail: EMAIL }] })
    mocks.sendEmail.mockRejectedValue(mailError())

    expect(await sendOrderAccessEmail({ email: EMAIL, orderID: '7' })).toEqual({ success: true })
    expect(mocks.logError.mock.calls).toEqual([
      [
        {
          msg: 'Falha ao enviar o acesso ao pedido',
          orderID: '7',
          step: 'send',
          errorName: 'Error',
          code: 'EENVELOPE',
        },
      ],
    ])
    expectNoPersonalData()
  })
})

describe('tela do pedido', () => {
  test('falha na busca: 404 como antes e o log traz o código do banco', async () => {
    mocks.find.mockRejectedValue(databaseError())

    await expect(
      OrderPage({
        params: Promise.resolve({ id: ORDER_ID }),
        searchParams: Promise.resolve({ email: EMAIL, accessToken: TOKEN }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND')
    expect(mocks.logError.mock.calls).toEqual([
      [{ msg: 'Falha ao buscar o pedido', orderID: ORDER_ID, errorName: 'Error', code: '22003' }],
    ])
    expectNoPersonalData()
  })
})
