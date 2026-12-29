import { afterEach, describe, expect, test, vi } from 'vitest'

import { melhorEnvioEnv } from '@/lib/shipping/env'
import {
  priceToCents,
  quoteMelhorEnvio,
  type QuotedService,
  type ShippingPackageItem,
} from '@/lib/shipping/melhorEnvio'

/** Token falso: nenhum teste lê o `.env`; todos conferem que ele não vaza. */
const TOKEN = 'tok-sentinela-nao-real-123'
const env = {
  token: TOKEN,
  baseUrl: 'https://sandbox.melhorenvio.com.br',
  contactEmail: 'contato@exemplo.com.br',
}

const item: ShippingPackageItem = {
  weightGrams: 350,
  heightCm: 4,
  widthCm: 12,
  lengthCm: 17,
  unitCents: 1990,
  quantity: 2,
}
const input = {
  fromCep: '09010000',
  toCep: '01310930',
  items: [item],
  services: ['pac', 'sedex'] as ('pac' | 'sedex')[],
}

/** Serviço como o sandbox devolve (13/11/2026), com os ajustes do painel diferentes de propósito. */
const service = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  name: id === 1 ? 'PAC' : 'SEDEX',
  price: id === 1 ? '18.27' : '9.94',
  custom_price: '99.99',
  delivery_range: { min: id === 1 ? 5 : 1, max: id === 1 ? 7 : 2 },
  custom_delivery_range: { min: 30, max: 40 },
  ...extra,
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function fakeFetch(response: Response | (() => Promise<Response>)) {
  return vi.fn<typeof fetch>(async () =>
    typeof response === 'function' ? response() : response.clone(),
  )
}

function quote(fetch: typeof globalThis.fetch, overrides: Partial<typeof input> = {}) {
  return quoteMelhorEnvio({ ...input, ...overrides }, { fetch, env })
}

/** Nada que o cliente escreveu no console contém o token. */
function expectNoTokenLogged(spy: { mock: { calls: unknown[][] } }) {
  // O objeto inteiro, e não `String(objeto)`: um `{ env }` no log passaria como "[object Object]".
  expect(JSON.stringify(spy.mock.calls)).not.toContain(TOKEN)
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('priceToCents: preço em texto do Melhor Envio para centavos, sem float', () => {
  test.each([
    ['9.94', 994],
    ['10', 1000],
    ['9.9', 990],
    ['0.10', 10],
    ['1234.56', 123456],
  ])('%j → %d', (text, cents) => {
    expect(priceToCents(text)).toBe(cents)
  })

  test.each(['', 'abc', '-1', '9,94', '9.999', '.5', '9.', ' 9.94', '1e3'])(
    'inválido %j → null',
    (text) => {
      expect(priceToCents(text)).toBeNull()
    },
  )
})

describe('quoteMelhorEnvio', () => {
  test('POST na rota de cotação com os cabeçalhos exatos e tempo limite de 8 s', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    const fetch = fakeFetch(json([service(1), service(2)]))
    await quote(fetch)

    expect(fetch).toHaveBeenCalledOnce()
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('https://sandbox.melhorenvio.com.br/api/v2/me/shipment/calculate')
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TOKEN}`,
      'User-Agent': 'Loja 7 Toco (contato@exemplo.com.br)',
    })
    expect(timeout).toHaveBeenCalledWith(8000)
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  test('corpo: peso em kg, medidas em cm, seguro em reais por unidade e os ids dos serviços', async () => {
    const fetch = fakeFetch(json([service(1), service(2)]))
    await quote(fetch)

    const body = JSON.parse(String(fetch.mock.calls[0]![1]?.body))
    expect(body).toEqual({
      from: { postal_code: '09010000' },
      to: { postal_code: '01310930' },
      products: [
        {
          id: '1',
          weight: 0.35,
          height: 4,
          width: 12,
          length: 17,
          insurance_value: 19.9,
          quantity: 2,
        },
      ],
      services: '1,2',
    })
  })

  // A API descreve as medidas como inteiros e encolhe as decimais (16,5 → 16 no sandbox,
  // 16/11/2026): pacote declarado menor cota abaixo do custo real.
  test('corpo: medidas em cm arredondadas para cima; o peso em kg segue decimal', async () => {
    const fetch = fakeFetch(json([service(1), service(2)]))
    await quote(fetch, {
      items: [{ ...item, weightGrams: 325, heightCm: 16.1, widthCm: 11.1, lengthCm: 21.1 }],
    })

    // x,1 nas três: arredondar para o mais próximo ou para baixo daria 16, 11 e 21.
    const [product] = JSON.parse(String(fetch.mock.calls[0]![1]?.body)).products
    expect(product).toMatchObject({ weight: 0.325, height: 17, width: 12, length: 22 })
  })

  test('só SEDEX pedido: corpo com "2" e PAC que vier na resposta fica de fora', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetch = fakeFetch(json([service(1), service(2)]))
    const result = await quote(fetch, { services: ['sedex'] })
    expect(log).toHaveBeenCalledWith('Melhor Envio: serviço 1 com resposta fora do formato')
    expect(JSON.parse(String(fetch.mock.calls[0]![1]?.body)).services).toBe('2')
    expect(result).toEqual({
      ok: true,
      services: [{ service: 'sedex', priceCents: 994, minDays: 1, maxDays: 2 }],
      unconfirmed: [],
    })
  })

  test('resposta volta para a chave pelo id, com price e delivery_range (nunca os custom_)', async () => {
    const result = await quote(fakeFetch(json([service(2), service(1)])))
    const services: QuotedService[] = [
      { service: 'sedex', priceCents: 994, minDays: 1, maxDays: 2 },
      { service: 'pac', priceCents: 1827, minDays: 5, maxDays: 7 },
    ]
    expect(result).toEqual({ ok: true, services, unconfirmed: [] })
  })

  test('PAC com error some, SEDEX fica; a recusa parcial vai ao log, sem dígitos, e o PAC fica como não confirmado', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    // Com preço e prazo válidos: só o `error` tira o PAC da lista.
    const pac = service(1, { error: 'Transportadora não atende o CEP 01310-930.' })
    const result = await quote(fakeFetch(json([pac, service(2)])))
    expect(result).toEqual({
      ok: true,
      services: [{ service: 'sedex', priceCents: 994, minDays: 1, maxDays: 2 }],
      unconfirmed: ['pac'],
    })
    expect(log.mock.calls).toEqual([
      ['Melhor Envio: serviço 1 recusado: Transportadora não atende o CEP *****-***.'],
    ])
  })

  test('todos com error: ok com lista vazia (a rota diz "sem entrega para este CEP") e um log por serviço, sem nenhum dígito do texto', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const pac = service(1, { error: 'Transportadora não atende o CEP 01310-930.' })
    const sedex = service(2, { error: 'Trecho 09010000 → 01310930 indisponível (código 42).' })
    const result = await quote(fakeFetch(json([pac, sedex])))
    expect(result).toEqual({ ok: true, services: [], unconfirmed: ['pac', 'sedex'] })
    expect(log.mock.calls).toEqual([
      ['Melhor Envio: serviço 1 recusado: Transportadora não atende o CEP *****-***.'],
      ['Melhor Envio: serviço 2 recusado: Trecho ******** → ******** indisponível (código **).'],
    ])
    // Fora o id do serviço, nenhum dígito: o texto pode trazer o CEP do cliente.
    for (const [message] of log.mock.calls) {
      expect(String(message).replace(/^Melhor Envio: serviço \d recusado: /, '')).not.toMatch(/\d/)
    }
    expectNoTokenLogged(log)
  })

  // Sandbox, 13/11/2026: com um serviço só (`services: "2"`), a resposta é o objeto, não lista.
  test('um serviço só: objeto com id numérico vale como lista de um item', async () => {
    const result = await quote(fakeFetch(json(service(2))), { services: ['sedex'] })
    expect(result).toEqual({
      ok: true,
      services: [{ service: 'sedex', priceCents: 994, minDays: 1, maxDays: 2 }],
      unconfirmed: [],
    })
  })

  test.each([
    ['sem id', { message: 'Server Error' }],
    ['com id em texto', { ...service(2), id: '2' }],
  ])('objeto %s não é um serviço: log de resposta sem lista e unavailable', async (_, body) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await quote(fakeFetch(json(body)), { services: ['sedex'] })
    expect(result).toEqual({ ok: false, reason: 'unavailable' })
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'Melhor Envio: resposta da cotação sem lista de serviços',
    )
  })

  test('um serviço só com error (objeto): ok com lista vazia e a recusa no log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const pac = service(1, { error: 'Transportadora não atende este trecho.' })
    const result = await quote(fakeFetch(json(pac)), { services: ['pac'] })
    expect(result).toEqual({ ok: true, services: [], unconfirmed: ['pac'] })
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'Melhor Envio: serviço 1 recusado: Transportadora não atende este trecho.',
    )
  })

  test.each([
    ['price em número', service(1, { price: 9.94 })],
    ['price com vírgula', service(1, { price: '9,94' })],
    ['prazo sem max', service(1, { delivery_range: { min: 1 } })],
    ['prazo negativo', service(1, { delivery_range: { min: -1, max: 2 } })],
    ['sem delivery_range', service(1, { delivery_range: undefined })],
    // /code-review CR3: o prazo vira um laço dia a dia no "chega até"; acima do teto, não entra.
    ['prazo acima do teto (max 61)', service(1, { delivery_range: { min: 5, max: 61 } })],
    ['prazo absurdo', service(1, { delivery_range: { min: 100_000_000, max: 100_000_000 } })],
    // P-2059 (a): a tela recusa o prazo invertido; aqui é onde a resposta é lida.
    ['prazo mínimo maior que o máximo', service(1, { delivery_range: { min: 9, max: 2 } })],
    // D-0066: a loja não tem frete grátis; zero é resposta torta, nunca um frete a cobrar.
    ['preço zero ("0.00")', service(1, { price: '0.00' })],
    ['preço zero ("0")', service(1, { price: '0' })],
  ])(
    'linha sem error fora do formato (%s): log com o id e unavailable se nada sobrar (nunca "sem entrega" falso)',
    async (_, pac) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const result = await quote(fakeFetch(json([pac])), { services: ['pac'] })
      expect(result).toEqual({ ok: false, reason: 'unavailable' })
      expect(log).toHaveBeenCalledWith('Melhor Envio: serviço 1 com resposta fora do formato')
      expectNoTokenLogged(log)
    },
  )

  test('id em texto, desconhecido ou não pedido: log e unavailable se nada sobrar', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await quote(
      fakeFetch(json([service(3), { ...service(2), id: '2' }, service(1)])),
      {
        services: ['sedex'],
      },
    )
    expect(result).toEqual({ ok: false, reason: 'unavailable' })
    expect(log.mock.calls).toEqual([
      ['Melhor Envio: serviço 3 com resposta fora do formato'],
      // O id em texto não vai ao log: só um número curto vai.
      ['Melhor Envio: serviço ? com resposta fora do formato'],
      ['Melhor Envio: serviço 1 com resposta fora do formato'],
    ])
  })

  // O id vem da resposta: fora de um número curto, poderia trazer dado da cliente.
  test.each([
    ['texto com cara de CEP', '01310-930'],
    ['número longo', 1310930],
    ['negativo', -1],
    ['decimal', 1.5],
    ['objeto que não vira texto', { toString: 1 }],
    ['lista', [1]],
    ['ausente', undefined],
  ])('id fora de um número curto (%s): o log diz "?", com ou sem error', async (_, id) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await quote(
      fakeFetch(json([{ ...service(1), id }, { ...service(1), id, error: 'x' }, service(2)])),
    )
    expect(result).toMatchObject({ ok: true })
    expect(log.mock.calls).toEqual([
      ['Melhor Envio: serviço ? com resposta fora do formato'],
      ['Melhor Envio: serviço ? recusado: x'],
    ])
  })

  // A loja recebeu uma linha que não entendeu: o serviço pedido que faltou pode ser ela.
  test.each([
    ['com o id em texto', { ...service(2), id: '2' }],
    ['que não é objeto', null],
    ['de um serviço que a loja não conhece', service(3)],
  ])('linha %s: o serviço pedido que não veio fica como não confirmado', async (_, line) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await quote(fakeFetch(json([service(1), line])))
    expect(result).toEqual({
      ok: true,
      services: [{ service: 'pac', priceCents: 1827, minDays: 5, maxDays: 7 }],
      unconfirmed: ['sedex'],
    })
  })

  test('serviço pedido que não veio, sem linha estranha na resposta: não é "não confirmado"', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await quote(fakeFetch(json([service(1)])))).toMatchObject({ ok: true, unconfirmed: [] })
    // O serviço que a loja conhece e não pediu não esconde nenhum outro.
    const result = await quote(fakeFetch(json([service(1), service(2)])), { services: ['sedex'] })
    expect(result).toMatchObject({ ok: true, unconfirmed: [] })
    expect(log).toHaveBeenCalledOnce()
  })

  test('aviso comprido do Melhor Envio: só os primeiros 200 caracteres vão ao log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await quote(fakeFetch(json([service(1, { error: `1${'a'.repeat(300)}` }), service(2)])))
    expect(log).toHaveBeenCalledExactlyOnceWith(
      `Melhor Envio: serviço 1 recusado: *${'a'.repeat(199)}…`,
    )
  })

  test('PAC fora do formato e SEDEX válido: SEDEX fica, PAC sai com log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await quote(fakeFetch(json([service(1, { price: 9.94 }), service(2)])))
    expect(result).toEqual({
      ok: true,
      services: [{ service: 'sedex', priceCents: 994, minDays: 1, maxDays: 2 }],
      unconfirmed: ['pac'],
    })
    expect(log).toHaveBeenCalledWith('Melhor Envio: serviço 1 com resposta fora do formato')
  })

  test('PAC com preço zero e SEDEX válido: o PAC sai (nunca vira frete grátis), o SEDEX fica', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await quote(fakeFetch(json([service(1, { price: '0.00' }), service(2)])))
    expect(result).toEqual({
      ok: true,
      services: [{ service: 'sedex', priceCents: 994, minDays: 1, maxDays: 2 }],
      unconfirmed: ['pac'],
    })
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'Melhor Envio: serviço 1 com resposta fora do formato',
    )
  })

  test('prazo mínimo igual ao máximo, e mínimo zero: são opção', async () => {
    const result = await quote(
      fakeFetch(json([service(1, { delivery_range: { min: 0, max: 0 } }), service(2)])),
    )
    expect(result).toMatchObject({ ok: true, unconfirmed: [] })
    expect(result.ok && result.services[0]).toEqual({
      service: 'pac',
      priceCents: 1827,
      minDays: 0,
      maxDays: 0,
    })
  })

  test('prazo: 60 dias úteis ainda é opção; com 61, o serviço sai com log e o outro fica', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const atLimit = await quote(
      fakeFetch(json([service(1, { delivery_range: { min: 60, max: 60 } }), service(2)])),
    )
    expect(atLimit).toEqual({
      ok: true,
      services: [
        { service: 'pac', priceCents: 1827, minDays: 60, maxDays: 60 },
        { service: 'sedex', priceCents: 994, minDays: 1, maxDays: 2 },
      ],
      unconfirmed: [],
    })
    expect(log).not.toHaveBeenCalled()

    const over = await quote(
      fakeFetch(json([service(1, { delivery_range: { min: 5, max: 61 } }), service(2)])),
    )
    expect(over).toEqual({
      ok: true,
      services: [{ service: 'sedex', priceCents: 994, minDays: 1, maxDays: 2 }],
      unconfirmed: ['pac'],
    })
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'Melhor Envio: serviço 1 com resposta fora do formato',
    )
  })

  test('PAC com error e SEDEX fora do formato: unavailable, e os dois vão ao log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const pac = service(1, { error: 'Transportadora não atende este trecho.' })
    const result = await quote(fakeFetch(json([pac, service(2, { price: null })])))
    expect(result).toEqual({ ok: false, reason: 'unavailable' })
    expect(log.mock.calls).toEqual([
      ['Melhor Envio: serviço 1 recusado: Transportadora não atende este trecho.'],
      ['Melhor Envio: serviço 2 com resposta fora do formato'],
    ])
  })

  test('serviço recusado que a loja não pediu ou não conhece: vai ao log, mas não entra nos não confirmados', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await quote(
      fakeFetch(json([service(1, { error: 'x' }), service(3, { error: 'y' }), service(2)])),
      { services: ['sedex'] },
    )
    expect(result).toMatchObject({ ok: true, unconfirmed: [] })
    expect(log).toHaveBeenCalledTimes(2)
  })

  test('429 → limited (o limite de chamadas da conta), com log próprio', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await quote(fakeFetch(json({ message: 'Too Many Attempts.' }, 429)))
    expect(result).toEqual({ ok: false, reason: 'limited' })
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'Melhor Envio: limite de cotações da conta atingido (HTTP 429)',
    )
  })

  test('422 → unavailable, e o log diz só os campos recusados que a loja conhece, nunca o valor', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const body = {
      message: 'O CEP 01310-930 é inválido.',
      errors: {
        'to.postal_code': ['O CEP 01310-930 é inválido.'],
        'products.0.weight': ['O peso 0.00035 é menor que o mínimo.'],
        'campo 01310930 inventado': ['x'],
      },
    }
    const result = await quote(fakeFetch(json(body, 422)))
    expect(result).toEqual({ ok: false, reason: 'unavailable' })
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'Melhor Envio: cotação recusada (HTTP 422): to.postal_code, products.weight e 1 campo fora da lista',
    )
    expect(JSON.stringify(log.mock.calls)).not.toContain('01310')
    expectNoTokenLogged(log)
  })

  test.each([
    ['sem corpo', new Response('', { status: 422 })],
    ['corpo que não é JSON', new Response('<html>', { status: 422 })],
    ['sem a lista de campos', json({ message: 'x' }, 422)],
  ])('422 %s → unavailable, log sem campos', async (_, response) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await quote(fakeFetch(response))
    expect(result).toEqual({ ok: false, reason: 'unavailable' })
    expect(log).toHaveBeenCalledExactlyOnceWith('Melhor Envio: cotação recusada (HTTP 422)')
  })

  test.each([401, 403])(
    '%d → unauthorized e log "Melhor Envio: token recusado" sem o token',
    async (status) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const result = await quote(fakeFetch(json({ message: 'Unauthenticated.' }, status)))
      expect(result).toEqual({ ok: false, reason: 'unauthorized' })
      expect(log).toHaveBeenCalledWith('Melhor Envio: token recusado')
      expectNoTokenLogged(log)
    },
  )

  test.each([
    ['500', () => fakeFetch(json({ message: 'Server Error' }, 500))],
    ['422', () => fakeFetch(json({ errors: { 'to.postal_code': ['inválido'] } }, 422))],
    [
      'tempo esgotado',
      () =>
        fakeFetch(() =>
          Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')),
        ),
    ],
    ['rede fora', () => fakeFetch(() => Promise.reject(new TypeError('fetch failed')))],
    ['corpo que não é JSON', () => fakeFetch(new Response('<html>', { status: 200 }))],
    ['objeto sem id', () => fakeFetch(json({ message: 'Server Error' }))],
    ['objeto com id em texto', () => fakeFetch(json({ ...service(2), id: '2' }))],
    ['corpo que não é lista nem objeto', () => fakeFetch(json('SEDEX'))],
    ['corpo null', () => fakeFetch(json(null))],
    ['lista vazia', () => fakeFetch(json([]))],
  ])('%s → unavailable, log sem o token', async (_, make) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await quote(make())
    expect(result).toEqual({ ok: false, reason: 'unavailable' })
    expect(log).toHaveBeenCalled()
    expectNoTokenLogged(log)
  })
})

describe('melhorEnvioEnv: variáveis validadas na subida', () => {
  const valid = {
    MELHOR_ENVIO_TOKEN: TOKEN,
    MELHOR_ENVIO_ENV: 'sandbox',
    MELHOR_ENVIO_CONTACT_EMAIL: 'contato@exemplo.com.br',
  }

  test('sandbox → base do sandbox', () => {
    expect(melhorEnvioEnv(valid)).toEqual({
      token: TOKEN,
      baseUrl: 'https://sandbox.melhorenvio.com.br',
      contactEmail: 'contato@exemplo.com.br',
    })
  })

  test('production → base de produção', () => {
    expect(melhorEnvioEnv({ ...valid, MELHOR_ENVIO_ENV: 'production' }).baseUrl).toBe(
      'https://melhorenvio.com.br',
    )
  })

  test.each(['MELHOR_ENVIO_TOKEN', 'MELHOR_ENVIO_ENV', 'MELHOR_ENVIO_CONTACT_EMAIL'])(
    'sem %s (faltando, vazia ou com espaços) → erro com o nome, nunca o valor',
    (name) => {
      for (const value of [undefined, '', '   ', ` ${TOKEN}`]) {
        const call = () => melhorEnvioEnv({ ...valid, [name]: value })
        expect(call).toThrow(name)
        try {
          call()
        } catch (error) {
          expect(String(error)).not.toContain(TOKEN)
        }
      }
    },
  )

  test('MELHOR_ENVIO_ENV fora de sandbox | production → erro com os valores aceitos', () => {
    expect(() => melhorEnvioEnv({ ...valid, MELHOR_ENVIO_ENV: 'prod' })).toThrow(
      'MELHOR_ENVIO_ENV precisa ser uma de: sandbox, production.',
    )
  })

  test('MELHOR_ENVIO_BASE_URL sobrepõe a base fora de produção (servidor falso dos testes)', () => {
    const base = 'http://127.0.0.1:4010'
    expect(
      melhorEnvioEnv({ ...valid, NODE_ENV: 'test', MELHOR_ENVIO_BASE_URL: base }).baseUrl,
    ).toBe(base)
  })

  test('MELHOR_ENVIO_BASE_URL ignorada com NODE_ENV=production', () => {
    expect(
      melhorEnvioEnv({
        ...valid,
        MELHOR_ENVIO_ENV: 'production',
        NODE_ENV: 'production',
        MELHOR_ENVIO_BASE_URL: 'http://127.0.0.1:4010',
      }).baseUrl,
    ).toBe('https://melhorenvio.com.br')
  })
})

describe('subida do app', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  test('sem MELHOR_ENVIO_TOKEN, carregar os plugins do Payload para com o nome da variável', async () => {
    vi.stubEnv('MELHOR_ENVIO_TOKEN', '')
    vi.resetModules()
    await expect(import('@/plugins')).rejects.toThrow('MELHOR_ENVIO_TOKEN')
  })
})
