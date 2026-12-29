import { afterEach, describe, expect, test, vi } from 'vitest'

import { viaCepBaseUrl } from '@/lib/shipping/env'
import { lookupCep } from '@/lib/shipping/viaCep'

/** CEP do cliente: dado pessoal, nunca vai para log. */
const CEP = '09010000'

/** Resposta do ViaCEP para 09010-000, no formato de viacep.com.br (endereço omitido). */
const SANTO_ANDRE = {
  cep: '09010-000',
  logradouro: '',
  complemento: '',
  unidade: '',
  bairro: '',
  localidade: 'Santo André',
  uf: 'SP',
  estado: 'São Paulo',
  regiao: 'Sudeste',
  ddd: '11',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function fakeFetch(response: Response | (() => Promise<Response>)) {
  return vi.fn<typeof fetch>(async () =>
    typeof response === 'function' ? response() : response.clone(),
  )
}

/** Nada que o cliente escreveu no console contém o CEP (com ou sem hífen). */
function expectNoCepLogged(spy: { mock: { calls: unknown[][] } }) {
  const logged = JSON.stringify(spy.mock.calls.map((call) => call.map(String)))
  expect(logged).not.toContain(CEP)
  expect(logged).not.toContain('09010-000')
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('lookupCep', () => {
  test('GET em /ws/{cep}/json/ do ViaCEP, com tempo limite de 4 s', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    const fetch = fakeFetch(json(SANTO_ANDRE))
    await lookupCep(CEP, { fetch })

    expect(fetch).toHaveBeenCalledOnce()
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('https://viacep.com.br/ws/09010000/json/')
    expect(init?.method ?? 'GET').toBe('GET')
    expect(timeout).toHaveBeenCalledWith(4000)
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  test('09010000 → Santo André/SP', async () => {
    expect(await lookupCep(CEP, { fetch: fakeFetch(json(SANTO_ANDRE)) })).toEqual({
      ok: true,
      city: 'Santo André',
      uf: 'SP',
    })
  })

  test('ViaCEP devolve rua e bairro; vazios ficam ausentes', async () => {
    const paulista = {
      ...SANTO_ANDRE,
      logradouro: 'Avenida Paulista',
      bairro: 'Bela Vista',
      localidade: 'São Paulo',
    }
    expect(await lookupCep(CEP, { fetch: fakeFetch(json(paulista)) })).toEqual({
      ok: true,
      city: 'São Paulo',
      uf: 'SP',
      street: 'Avenida Paulista',
      district: 'Bela Vista',
    })
    // CEP geral da cidade: o ViaCEP manda rua e bairro vazios (ou em branco).
    const result = await lookupCep(CEP, {
      fetch: fakeFetch(json({ ...SANTO_ANDRE, logradouro: '  ', bairro: '' })),
    })
    expect(result).toEqual({ ok: true, city: 'Santo André', uf: 'SP' })
    expect(result).not.toHaveProperty('street')
    expect(result).not.toHaveProperty('district')
  })

  test('baseUrl troca a base (servidor falso dos testes)', async () => {
    const fetch = fakeFetch(json(SANTO_ANDRE))
    await lookupCep(CEP, { fetch, baseUrl: 'http://127.0.0.1:4011' })
    expect(fetch.mock.calls[0]![0]).toBe('http://127.0.0.1:4011/ws/09010000/json/')
  })

  test.each([true, 'true'])('{ "erro": %j } → notFound, sem log', async (erro) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await lookupCep('99999999', { fetch: fakeFetch(json({ erro })) })).toEqual({
      ok: false,
      reason: 'notFound',
    })
    expect(log).not.toHaveBeenCalled()
  })

  test.each(['', '0901000', '090100000', '09010-000', '0901000a', '../../x', ' 09010000'])(
    'CEP fora de 8 números %j → notFound, sem chamar o ViaCEP',
    async (cep) => {
      const fetch = fakeFetch(json(SANTO_ANDRE))
      expect(await lookupCep(cep, { fetch })).toEqual({ ok: false, reason: 'notFound' })
      expect(fetch).not.toHaveBeenCalled()
    },
  )

  test.each<[string, () => Promise<Response>]>([
    ['HTTP 500', async () => json({ message: 'erro interno' }, 500)],
    ['HTTP 400', async () => new Response('Bad Request', { status: 400 })],
    ['HTTP 503 mesmo com corpo de endereço', async () => json(SANTO_ANDRE, 503)],
    ['HTTP 203 (2xx ≠ 200) com corpo de endereço', async () => json(SANTO_ANDRE, 203)],
    [
      'tempo esgotado',
      () => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')),
    ],
    ['falha de rede', () => Promise.reject(new TypeError('fetch failed'))],
    ['corpo que não é JSON', async () => new Response('<html>', { status: 200 })],
    ['JSON sem cidade/UF', async () => json({ cep: '09010-000' })],
    ['UF vazia', async () => json({ ...SANTO_ANDRE, uf: '' })],
    // nenhuma das 27 passaria na conferência do pagamento: a loja segue pela faixa do CEP
    ['UF fora das 27', async () => json({ ...SANTO_ANDRE, uf: 'XX' })],
    ['cidade que não é texto', async () => json({ ...SANTO_ANDRE, localidade: 123 })],
    ['JSON que não é objeto', async () => json(null)],
  ])('%s → unavailable, com log sem o CEP', async (_, response) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await lookupCep(CEP, { fetch: fakeFetch(response) })).toEqual({
      ok: false,
      reason: 'unavailable',
    })
    expect(log).toHaveBeenCalledOnce()
    expectNoCepLogged(log)
  })
})

describe('viaCepBaseUrl: base do ViaCEP, trocável só fora de produção', () => {
  test('sem VIACEP_BASE_URL → viacep.com.br', () => {
    expect(viaCepBaseUrl({ NODE_ENV: 'test' })).toBe('https://viacep.com.br')
  })

  test('VIACEP_BASE_URL fora de produção → servidor falso dos testes', () => {
    expect(viaCepBaseUrl({ NODE_ENV: 'test', VIACEP_BASE_URL: 'http://127.0.0.1:4011' })).toBe(
      'http://127.0.0.1:4011',
    )
  })

  test('VIACEP_BASE_URL vazia → viacep.com.br', () => {
    expect(viaCepBaseUrl({ NODE_ENV: 'development', VIACEP_BASE_URL: '  ' })).toBe(
      'https://viacep.com.br',
    )
  })

  test('VIACEP_BASE_URL ignorada com NODE_ENV=production', () => {
    expect(
      viaCepBaseUrl({ NODE_ENV: 'production', VIACEP_BASE_URL: 'http://127.0.0.1:4011' }),
    ).toBe('https://viacep.com.br')
  })
})
