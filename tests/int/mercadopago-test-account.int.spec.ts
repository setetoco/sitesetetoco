import { afterEach, describe, expect, test, vi } from 'vitest'

import { assertMercadoPagoTestAccount } from '../helpers/mercadopagoTestAccount'

/**
 * A trava da conta de TESTE do Mercado Pago (`test:net`, `test:sandbox`, `pnpm mp:test-account`)
 * nunca mostra a chave. O `fetch` daqui monta o pedido de verdade (o `Request` confere o
 * cabeçalho) e não sai para a rede.
 */
// Inventada, montada em pedaços: a guarda de credenciais escritas no código
// (`mercadopago-secrets.int.spec.ts`) acusaria o formato inteiro.
const TOKEN = [
  'APP_USR',
  '1234567890123456',
  '121712',
  '0123456789abcdef0123456789abcdef',
  '123456789',
].join('-')

afterEach(() => {
  vi.unstubAllGlobals()
})

function offlineFetch(respond: () => Response) {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    new Request(url, init)
    return respond()
  })
}

describe('a chave nunca aparece no erro', () => {
  test('chave colada com uma quebra de linha no meio: o fetch recusa, e o erro não a repete', async () => {
    const broken = `${TOKEN.slice(0, 30)}\n${TOKEN.slice(30)}`
    offlineFetch(() => new Response('{}'))
    const error = await assertMercadoPagoTestAccount(broken).then(
      () => null,
      (reason: unknown) => reason as Error,
    )
    expect(error?.message).toMatch(/^Não deu para conferir a conta do Mercado Pago \(TypeError\)/)
    expect(error?.message).not.toContain(TOKEN.slice(0, 30))
    expect(error?.message).not.toContain(TOKEN.slice(30))
    expect(error?.cause).toBeUndefined()
  })

  test('rede fora: só o tipo do erro', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError(`fetch failed for Bearer ${TOKEN}`)
    })
    await expect(assertMercadoPagoTestAccount(TOKEN)).rejects.toThrow(
      /^Não deu para conferir a conta do Mercado Pago \(TypeError\)\. Confira a rede/,
    )
    await expect(assertMercadoPagoTestAccount(TOKEN)).rejects.not.toThrow(TOKEN)
  })
})

describe('a conta', () => {
  test('de teste (marca test_user): passa', async () => {
    offlineFetch(() => Response.json({ tags: ['normal', 'test_user'] }))
    await expect(assertMercadoPagoTestAccount(TOKEN)).resolves.toBeUndefined()
  })

  test('sem a marca test_user: recusa (criaria orders reais)', async () => {
    offlineFetch(() => Response.json({ tags: ['normal'] }))
    await expect(assertMercadoPagoTestAccount(TOKEN)).rejects.toThrow(
      /não são de uma conta de teste/,
    )
  })

  test('HTTP de erro: recusa com o status', async () => {
    offlineFetch(() => new Response('', { status: 401 }))
    await expect(assertMercadoPagoTestAccount(TOKEN)).rejects.toThrow('(HTTP 401)')
  })
})
