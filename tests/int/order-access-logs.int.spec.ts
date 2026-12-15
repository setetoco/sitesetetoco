// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest'

import OrderPage from '@/app/(app)/(account)/orders/[id]/page'

/**
 * Etapa 11, tarefa 20E (correção 1): quando a tela do pedido falha, o log diz o
 * bastante para achar a causa (código do erro) sem levar o e-mail, o token nem a
 * mensagem do erro. O cliente continua vendo o mesmo de antes.
 * Correção 2: o número do pedido vem da URL: só entra no log quando é número;
 * outro texto vira `'invalid'`. ("Acompanhar pedido" saiu no passo 3.6.4, D-0036.)
 */
const EMAIL = 'cliente@example.com'
const TOKEN = 'token-de-teste'
const ORDER_ID = '99999999999999999999'
/** Um e-mail na URL, no lugar do número do pedido. */
const TYPED_EMAIL = 'outro@example.com'

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  logError: vi.fn(),
}))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => ({
    auth: async () => ({ user: null }),
    find: mocks.find,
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

/** Tudo o que o log recebeu, como texto: nada de e-mail, token ou mensagem do erro. */
const expectNoPersonalData = () =>
  expect(JSON.stringify(mocks.logError.mock.calls)).not.toMatch(
    new RegExp(`${EMAIL}|${TYPED_EMAIL}|${TOKEN}|Failed query`),
  )

afterEach(() => {
  vi.resetAllMocks()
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
