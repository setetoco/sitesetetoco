// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest'

import OrderPage from '@/app/(app)/(account)/orders/[id]/page'
import { sendOrderAccessEmail } from '@/components/forms/FindOrderForm/sendOrderAccessEmail'

/**
 * Etapa 11, tarefa 20E (correção 1): quando "Acompanhar pedido" ou a tela do
 * pedido falham, o log diz o bastante para achar a causa (código do erro e,
 * no envio do link, o passo que falhou) sem levar o e-mail, o token nem a
 * mensagem do erro. O cliente continua vendo o mesmo de antes.
 * Correção 2: o número do pedido vem do visitante (campo do formulário, URL):
 * só entra no log quando é número; outro texto vira `'invalid'`.
 */
const EMAIL = 'cliente@example.com'
const TOKEN = 'token-de-teste'
const ORDER_ID = '99999999999999999999'
/** Um e-mail digitado no campo (ou na URL) do número do pedido. */
const TYPED_EMAIL = 'outro@example.com'

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  sendEmail: vi.fn(),
  logError: vi.fn(),
  serverURL: vi.fn(),
}))
vi.mock('@payload-config', () => ({ default: {} }))
/** A URL do site é a de verdade, salvo no teste que a faz falhar (`mocks.serverURL`). */
vi.mock('@/utilities/getURL', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/utilities/getURL')>()
  return {
    ...real,
    getServerSideURL: () =>
      mocks.serverURL.getMockImplementation() ? mocks.serverURL() : real.getServerSideURL(),
  }
})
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
    new RegExp(`${EMAIL}|${TYPED_EMAIL}|${TOKEN}|Failed query|No recipients`),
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

  test('falha ao montar o link: o log traz o passo `link`, não `find` (a busca já deu certo)', async () => {
    mocks.find.mockResolvedValue({ docs: [{ id: 7, accessToken: TOKEN, customerEmail: EMAIL }] })
    mocks.serverURL.mockImplementation(() => {
      throw Object.assign(new TypeError('Invalid URL'), { code: 'ERR_INVALID_URL' })
    })

    expect(await sendOrderAccessEmail({ email: EMAIL, orderID: '7' })).toEqual({ success: true })
    expect(mocks.sendEmail).not.toHaveBeenCalled()
    expect(mocks.logError.mock.calls).toEqual([
      [
        {
          msg: 'Falha ao enviar o acesso ao pedido',
          orderID: '7',
          step: 'link',
          errorName: 'TypeError',
          code: 'ERR_INVALID_URL',
        },
      ],
    ])
    expectNoPersonalData()
  })

  test('e-mail digitado no campo do número do pedido: o log grava `invalid`', async () => {
    mocks.find.mockRejectedValue(databaseError())

    expect(await sendOrderAccessEmail({ email: EMAIL, orderID: TYPED_EMAIL })).toEqual({
      success: true,
    })
    expect(mocks.logError.mock.calls).toEqual([
      [
        {
          msg: 'Falha ao enviar o acesso ao pedido',
          orderID: 'invalid',
          step: 'find',
          errorName: 'Error',
          code: '22003',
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

  test('e-mail no lugar do número do pedido na URL: 404 como antes e o log grava `invalid`', async () => {
    mocks.find.mockRejectedValue(databaseError())

    await expect(
      OrderPage({
        params: Promise.resolve({ id: TYPED_EMAIL }),
        searchParams: Promise.resolve({ email: EMAIL, accessToken: TOKEN }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND')
    expect(mocks.logError.mock.calls).toEqual([
      [{ msg: 'Falha ao buscar o pedido', orderID: 'invalid', errorName: 'Error', code: '22003' }],
    ])
    expectNoPersonalData()
  })
})
