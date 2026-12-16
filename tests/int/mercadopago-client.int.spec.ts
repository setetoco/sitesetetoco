import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { PaymentError } from '@/payments/mercadopago/amount'
import {
  ACCOUNT_BUDGET_MS,
  mercadoPagoGateway,
  READ_BUDGET_MS,
} from '@/payments/mercadopago/client'
import { toOrderBody } from '@/payments/mercadopago/orderMapping'

/**
 * O gateway do Mercado Pago pela API de Orders. A rede é falsa por baixo do SDK (o `fetch`
 * global): o que conta é o que chega ao Mercado Pago (endereço, cabeçalhos, corpo) e o que
 * a loja recebe de volta. O Access Token é lido na hora da chamada (o app sobe sem ele) e
 * nunca aparece em erro.
 */
const TOKEN = 'TEST-sentinela-nao-real'
const ORDERS = 'https://api.mercadopago.com/v1/orders'
const saved = process.env.MERCADOPAGO_ACCESS_TOKEN

const input = (change: Record<string, unknown> = {}) => ({
  transaction_amount: 36.05,
  description: 'Compra na 7 Toco',
  external_reference: 'ref-1',
  installments: 1,
  payer: {
    email: 'maria@example.com',
    first_name: 'Maria',
    last_name: 'da Silva',
    identification: { type: 'CPF', number: '12345678909' },
  },
  payment_method_id: 'master',
  token: 'token-do-cartao',
  ...change,
})

const order = (change: Record<string, unknown> = {}) => ({
  id: 'ORDTST01M92WB9JP51KS4237KPQ2S0JM',
  external_reference: 'ref-1',
  total_amount: '36.05',
  currency: 'BRL',
  status: 'processed',
  status_detail: 'accredited',
  transactions: {
    payments: [
      {
        status: 'processed',
        status_detail: 'accredited',
        payment_method: { id: 'master', type: 'credit_card', installments: 1 },
      },
    ],
  },
  ...change,
})

const refused = () =>
  order({
    status: 'failed',
    status_detail: 'failed',
    transactions: {
      payments: [
        {
          status: 'failed',
          status_detail: 'rejected_by_issuer',
          payment_method: { id: 'master', type: 'credit_card', installments: 1 },
        },
      ],
    },
  })

const refusal = () => ({
  errors: [{ code: 'failed', message: 'The following transactions failed' }],
  data: refused(),
})

type Gateway = ReturnType<typeof mercadoPagoGateway>
/** A regra de quem chama (`mercadoPagoRejected`, initiatePayment.ts): só um `status` 4xx é recusa. */
const mercadoPagoRejectedLike = (error: unknown): boolean => {
  const status = (error as { status?: unknown })?.status
  return typeof status === 'number' && status >= 400 && status < 500
}
type Answer = (() => Response | Promise<Response>) | 'cai' | 'trava'

/** Rede falsa: cada chamada recebe a próxima resposta da fila (a última se repete). */
function network(...answers: Answer[]) {
  let call = 0
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const answer = answers[Math.min(call, answers.length - 1)]!
    call += 1
    if (answer === 'cai') throw new TypeError('fetch failed')
    if (answer === 'trava') {
      // Nunca responde: só o tempo limite de quem chamou a encerra.
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('The operation was aborted.', 'AbortError')),
        )
      })
    }
    return answer()
  })
}

const json = (body: unknown, status: number, headers?: Record<string, string>) => () =>
  Response.json(body, { status, headers })

const sent = (net: ReturnType<typeof network>) =>
  net.mock.calls.map(([url, init]) => {
    const headers = new Headers(init?.headers)
    return {
      url: String(url),
      method: init?.method,
      body: init?.body,
      key: headers.get('X-Idempotency-Key'),
      session: headers.get('X-Meli-Session-Id'),
      authorization: headers.get('Authorization'),
    }
  })

/** Roda a chamada com o relógio falso andando: as esperas do SDK não gastam tempo real. */
async function settled<T>(promise: Promise<T>): Promise<{ value?: T; error?: unknown }> {
  const outcome = promise.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  )
  await vi.advanceTimersByTimeAsync(60_000)
  return outcome
}

beforeEach(() => {
  process.env.MERCADOPAGO_ACCESS_TOKEN = TOKEN
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-05T12:00:00.000Z'))
})

afterEach(() => {
  if (saved === undefined) delete process.env.MERCADOPAGO_ACCESS_TOKEN
  else process.env.MERCADOPAGO_ACCESS_TOKEN = saved
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('cliente do Mercado Pago: credencial', () => {
  test.each([undefined, '', '   '])('sem Access Token (%j): erro em PT-BR, 503', (value) => {
    if (value === undefined) delete process.env.MERCADOPAGO_ACCESS_TOKEN
    else process.env.MERCADOPAGO_ACCESS_TOKEN = value
    const call = () => mercadoPagoGateway()
    expect(call).toThrow(PaymentError)
    expect(call).toThrow(
      'Pagamento indisponível no momento. Nada foi cobrado. Tente de novo em alguns minutos.',
    )
    try {
      call()
    } catch (error) {
      expect((error as PaymentError).status).toBe(503)
      // Código próprio: a tela trata como "tente de novo", nunca como pagamento em curso.
      expect((error as PaymentError).code).toBe('pagamento_indisponivel')
    }
  })

  test('com Access Token: monta o cliente sem expor o valor', () => {
    const gateway = mercadoPagoGateway()
    expect(typeof gateway.createPayment).toBe('function')
    expect(typeof gateway.getPayment).toBe('function')
    expect(JSON.stringify(gateway)).not.toContain('sentinela')
  })
})

describe('criar o pagamento: POST /v1/orders', () => {
  test('manda a order traduzida, com a chave de idempotência igual à referência, e devolve o pagamento no formato da loja', async () => {
    const net = network(json(order(), 201))
    const { value } = await settled(mercadoPagoGateway().createPayment(input(), 'ref-1'))
    expect(sent(net)).toEqual([
      {
        url: ORDERS,
        method: 'POST',
        body: JSON.stringify(toOrderBody(input())),
        key: 'ref-1',
        session: null,
        authorization: `Bearer ${TOKEN}`,
      },
    ])
    expect(value).toMatchObject({
      id: 'ORDTST01M92WB9JP51KS4237KPQ2S0JM',
      status: 'approved',
      status_detail: 'accredited',
      external_reference: 'ref-1',
      transaction_amount: 36.05,
      currency_id: 'BRL',
    })
  })

  test('a identificação do aparelho vira o cabeçalho de sessão; ausente → sem cabeçalho, mesmo depois de um pagamento que a tinha', async () => {
    const net = network(json(order(), 201))
    const gateway = mercadoPagoGateway()
    await settled(gateway.createPayment(input(), 'ref-1', { meliSessionId: 'aparelho-1' }))
    // O SDK guarda as opções da chamada anterior no cliente: o aparelho de um comprador
    // não pode ir no pagamento do seguinte.
    await settled(gateway.createPayment(input(), 'ref-2'))
    await settled(gateway.createPayment(input(), 'ref-3', {}))
    expect(sent(net).map(({ key, session }) => [key, session])).toEqual([
      ['ref-1', 'aparelho-1'],
      ['ref-2', null],
      ['ref-3', null],
    ])
  })

  test('cartão em análise (processing): devolve o pagamento com o id, para a loja esperar por ele', async () => {
    network(json(order({ status: 'processing', status_detail: 'in_process' }), 201))
    const { value } = await settled(mercadoPagoGateway().createPayment(input(), 'ref-1'))
    expect(value).toMatchObject({ id: 'ORDTST01M92WB9JP51KS4237KPQ2S0JM', status: 'in_process' })
  })

  test('recusa (402): o SDK descarta o corpo, então a mesma chamada é repetida para ler a order recusada, e a recusa volta sem lançar', async () => {
    const net = network(json(refusal(), 402))
    const { value, error } = await settled(mercadoPagoGateway().createPayment(input(), 'ref-1'))
    expect(error).toBeUndefined()
    expect(value).toMatchObject({
      id: 'ORDTST01M92WB9JP51KS4237KPQ2S0JM',
      status: 'rejected',
      status_detail: 'rejected_by_issuer',
    })
    // A repetição só é aceita pelo Mercado Pago com a mesma chave e o corpo idêntico.
    const calls = sent(net)
    expect(calls).toHaveLength(2)
    expect(calls[1]).toEqual(calls[0])
  })

  test('recusa (402) com a identificação do aparelho: a repetição leva o mesmo cabeçalho', async () => {
    const net = network(json(refusal(), 402))
    await settled(
      mercadoPagoGateway().createPayment(input(), 'ref-1', { meliSessionId: 'aparelho-1' }),
    )
    expect(sent(net).map(({ session }) => session)).toEqual(['aparelho-1', 'aparelho-1'])
  })

  test.each([
    ['a repetição vem sem a order', json({ errors: [{ code: 'failed' }] }, 402)],
    ['a repetição cai', 'cai' as const],
    ['a repetição dá erro do servidor', json({ message: 'internal_error' }, 500)],
    ['a repetição trava', 'trava' as const],
    ['a repetição responde outra coisa', json(order(), 201)],
    // Só um 402 é lido como recusa, mesmo que outra resposta traga uma order em `data`.
    ['a repetição traz a order numa resposta que não é 402', json(refusal(), 400)],
  ])(
    'recusa (402) sem dar para ler a order (%s): lança com status 402 (a order existe, não se sabe como)',
    async (_name, replay) => {
      const net = network(json(refusal(), 402), replay)
      const { value, error } = await settled(mercadoPagoGateway().createPayment(input(), 'ref-1'))
      expect(value).toBeUndefined()
      expect(error).toMatchObject({ status: 402 })
      expect(sent(net)).toHaveLength(2)
    },
  )

  test.each([400, 401, 403, 409, 422])(
    'resposta %d: lança com o status e não repete (uma chamada só)',
    async (status) => {
      const net = network(json({ errors: [{ code: 'x' }] }, status))
      const { error } = await settled(mercadoPagoGateway().createPayment(input(), 'ref-1'))
      expect(error).toMatchObject({ status })
      expect(sent(net)).toHaveLength(1)
    },
  )

  test.each([
    ['erro do servidor (500)', json({ message: 'internal_error' }, 500)],
    ['servidor fora (503)', json({}, 503)],
    ['limite de chamadas (429)', json({}, 429, { 'Retry-After': '1' })],
    // A 1ª chamada estourou o tempo e o MP ainda a processa: a chave fica travada por um instante.
    ['chave de idempotência travada (423)', json({ errors: [{ code: 'resource_locked' }] }, 423)],
    ['queda de rede', 'cai' as const],
    ['sem resposta até o tempo limite', 'trava' as const],
  ])(
    '%s e depois a order: repete com a mesma chave e o corpo idêntico, e devolve o pagamento',
    async (_name, first) => {
      const net = network(first, json(order(), 201))
      const { value } = await settled(mercadoPagoGateway().createPayment(input(), 'ref-1'))
      expect(value).toMatchObject({ status: 'approved' })
      const calls = sent(net)
      expect(calls).toHaveLength(2)
      expect(calls[1]).toEqual(calls[0])
      expect(calls[0]).toMatchObject({ key: 'ref-1', body: JSON.stringify(toOrderBody(input())) })
    },
  )

  test.each([
    ['ficou sem resposta até o tempo limite', 'trava' as const],
    ['caiu na rede', 'cai' as const],
    ['deu erro do servidor (500)', json({ message: 'internal_error' }, 500)],
    ['achou a chave travada (423)', json({ errors: [{ code: 'resource_locked' }] }, 423)],
  ])(
    'uma chamada %s e as seguintes foram recusadas (429): o erro final não é recusa, porque a 1ª chamada pode ter criado a order',
    async (_name, first) => {
      // Sem isto a loja leria o 429 final como "nada foi criado", fecharia a tentativa e
      // cobraria de novo numa tentativa nova.
      const net = network(first, json({}, 429, { 'Retry-After': '1' }))
      const { value, error } = await settled(mercadoPagoGateway().createPayment(input(), 'ref-1'))
      expect(value).toBeUndefined()
      expect(sent(net)).toHaveLength(3)
      expect(error).toBeInstanceOf(Error)
      expect((error as { status?: unknown }).status).toBeUndefined()
    },
  )

  test.each([400, 401, 403, 422])(
    'uma chamada sem resposta e depois a resposta %d: também não é recusa (não se sabe o que a 1ª chamada fez)',
    async (status) => {
      network('cai', json({ errors: [{ code: 'x' }] }, status))
      const { error } = await settled(mercadoPagoGateway().createPayment(input(), 'ref-1'))
      expect(error).toBeInstanceOf(Error)
      expect((error as { status?: unknown }).status).toBeUndefined()
    },
  )

  test('só limite de chamadas (429) do começo ao fim: nenhuma chamada foi processada, o erro leva o status 429', async () => {
    const net = network(json({}, 429, { 'Retry-After': '1' }))
    const { error } = await settled(mercadoPagoGateway().createPayment(input(), 'ref-1'))
    expect(sent(net)).toHaveLength(3)
    expect(error).toMatchObject({ status: 429 })
  })

  test('uma chamada sem resposta e depois a recusa do cartão (402): a recusa é lida e devolvida (é o resultado da order)', async () => {
    network('cai', json(refusal(), 402))
    const { value, error } = await settled(mercadoPagoGateway().createPayment(input(), 'ref-1'))
    expect(error).toBeUndefined()
    expect(value).toMatchObject({ status: 'rejected', status_detail: 'rejected_by_issuer' })
  })

  test('falha três vezes seguidas: para na 3ª chamada (2 repetições) e lança um erro que não é recusa', async () => {
    const net = network(json({ message: 'internal_error' }, 500))
    const { error } = await settled(mercadoPagoGateway().createPayment(input(), 'ref-1'))
    expect(sent(net)).toHaveLength(3)
    expect(error).toMatchObject({ status: 500 })
  })

  test('limite de chamadas com espera longa (Retry-After de 30 s, duas vezes): a espera é encurtada e tudo cabe nos 25 s', async () => {
    const net = network(
      json({}, 429, { 'Retry-After': '30' }),
      json({}, 429, { 'Retry-After': '30' }),
      json(order(), 201),
    )
    const started = Date.now()
    let finished = 0
    const outcome = mercadoPagoGateway()
      .createPayment(input(), 'ref-1')
      .then((payment) => {
        finished = Date.now()
        return payment
      })
    await vi.advanceTimersByTimeAsync(120_000)
    expect(await outcome).toMatchObject({ status: 'approved' })
    expect(sent(net)).toHaveLength(3)
    expect(finished - started).toBeLessThanOrEqual(25_000)
  })

  test.each([
    ['sem corpo legível', json({}, 201)],
    ['com um corpo que não é uma order', json({ message: 'ok' }, 200)],
  ])(
    'resposta de sucesso sem o id da order (%s): lança um erro que não é recusa (a order pode existir), nunca um pagamento sem id',
    async (_name, answer) => {
      network(answer)
      const { value, error } = await settled(mercadoPagoGateway().createPayment(input(), 'ref-1'))
      expect(value).toBeUndefined()
      expect(error).toBeInstanceOf(Error)
      expect((error as { status?: unknown }).status).toBeUndefined()
    },
  )

  test('resposta que começa e trava no meio do corpo: aos 25 s lança um erro que não é recusa (a order pode existir)', async () => {
    // O tempo limite do SDK só vale até os cabeçalhos chegarem: o teto é do gateway.
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response(new ReadableStream({ start() {} }), { status: 201 }),
    )
    const started = Date.now()
    let finished = 0
    const outcome = mercadoPagoGateway()
      .createPayment(input(), 'ref-1')
      .then(
        () => undefined,
        (error: unknown) => {
          finished = Date.now()
          return error
        },
      )
    await vi.advanceTimersByTimeAsync(120_000)
    const error = await outcome
    expect(error).toBeInstanceOf(Error)
    expect((error as { status?: unknown }).status).toBeUndefined()
    expect(finished - started).toBe(25_000)
  })

  test('erro do servidor cujo corpo só termina perto do teto (24,5 s): não há tempo para outra chamada, e nenhum POST sai depois', async () => {
    // Sem isto o SDK esperaria 1 s e mandaria outro POST aos 25,5 s, depois de a loja já
    // ter respondido ao cliente.
    const net = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              setTimeout(() => {
                controller.enqueue(new TextEncoder().encode('{}'))
                controller.close()
              }, 24_500)
            },
          }),
          { status: 503 },
        ),
    )
    const outcome = mercadoPagoGateway()
      .createPayment(input(), 'ref-1')
      .then(
        () => undefined,
        (error: unknown) => error,
      )
    await vi.advanceTimersByTimeAsync(120_000)
    const error = await outcome
    expect(error).toBeInstanceOf(Error)
    // Não é recusa: a 1ª chamada pode ter criado a order.
    expect(mercadoPagoRejectedLike(error)).toBe(false)
    expect(net).toHaveBeenCalledTimes(1)
  })

  test('erro do servidor cujo corpo termina aos 20 s: ainda há tempo, a repetição sai e devolve o pagamento', async () => {
    let call = 0
    const net = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      call += 1
      if (call > 1) return Response.json(order(), { status: 201 })
      return new Response(
        new ReadableStream({
          start(controller) {
            setTimeout(() => {
              controller.enqueue(new TextEncoder().encode('{}'))
              controller.close()
            }, 20_000)
          },
        }),
        { status: 503 },
      )
    })
    const { value } = await settled(mercadoPagoGateway().createPayment(input(), 'ref-1'))
    expect(value).toMatchObject({ status: 'approved' })
    expect(net).toHaveBeenCalledTimes(2)
  })

  test('erro do servidor cujo corpo só termina depois do teto: a chamada abandonada não manda outro POST', async () => {
    // O SDK lê o corpo do erro sem limite de tempo antes de repetir. Aos 25 s o gateway
    // desiste; quando o corpo enfim chega (40 s), a repetição não pode sair: a tentativa já
    // pode ter sido resolvida de outro jeito.
    const net = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              setTimeout(() => {
                controller.enqueue(new TextEncoder().encode('{}'))
                controller.close()
              }, 40_000)
            },
          }),
          { status: 500 },
        ),
    )
    const outcome = mercadoPagoGateway()
      .createPayment(input(), 'ref-1')
      .then(
        () => undefined,
        (error: unknown) => error,
      )
    await vi.advanceTimersByTimeAsync(25_000)
    const error = await outcome
    expect(error).toBeInstanceOf(Error)
    expect((error as { status?: unknown }).status).toBeUndefined()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(net).toHaveBeenCalledTimes(1)
  })

  test('sem resposta nenhuma: cada chamada espera 7 s, e tudo acaba em no máximo 25 s', async () => {
    const net = network('trava')
    const started = Date.now()
    let finished = 0
    const outcome = mercadoPagoGateway()
      .createPayment(input(), 'ref-1')
      .then(
        () => 'respondeu',
        () => {
          finished = Date.now()
          return 'lançou'
        },
      )
    await vi.advanceTimersByTimeAsync(6_999)
    expect(sent(net)).toHaveLength(1)
    // 7 s de tempo limite + 1 s de espera: a 2ª chamada sai aos 8 s; + 7 s + 2 s: a 3ª aos 17 s.
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sent(net)).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(sent(net)).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(8_999)
    expect(sent(net)).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(sent(net)).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await outcome).toBe('lançou')
    expect(sent(net)).toHaveLength(3)
    expect(finished - started).toBeLessThanOrEqual(25_000)
  })

  test('recusa que só chega no fim do tempo: a leitura da order recusada usa o que sobra dos 25 s', async () => {
    // Duas chamadas travam (7 s cada, mais 1 s e 2 s de espera) e a 3ª responde a recusa
    // depois de 6 s: sobram 2 s para ler a order.
    let call = 0
    const net = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      call += 1
      if (call <= 2) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted.', 'AbortError')),
          )
        })
      }
      if (call === 3) {
        await new Promise((resolve) => setTimeout(resolve, 6_000))
        return Response.json(refusal(), { status: 402 })
      }
      // A leitura da recusa nunca responde: só o tempo que sobrou a encerra.
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('The operation was aborted.', 'AbortError')),
        )
      })
    })
    const started = Date.now()
    let finished = 0
    const outcome = mercadoPagoGateway()
      .createPayment(input(), 'ref-1')
      .then(
        () => undefined,
        (error: unknown) => {
          finished = Date.now()
          return error
        },
      )
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await outcome).toMatchObject({ status: 402 })
    expect(net).toHaveBeenCalledTimes(4)
    expect(finished - started).toBeLessThanOrEqual(25_000)
  })

  test('pedido sem valor: erro antes de qualquer chamada ao Mercado Pago', async () => {
    const net = network(json(order(), 201))
    const { error } = await settled(
      mercadoPagoGateway().createPayment(input({ transaction_amount: 0 }), 'ref-1'),
    )
    expect(error).toBeInstanceOf(RangeError)
    expect(net).not.toHaveBeenCalled()
  })

  test.each([
    ['recusa do Mercado Pago (401)', json({ message: 'invalid access token' }, 401)],
    ['erro do servidor', json({ message: 'internal_error' }, 500)],
    ['queda de rede', 'cai' as const],
    ['recusa que não deu para ler', json({ errors: [{ code: 'failed' }] }, 402)],
  ])('erro (%s): não leva o Access Token, o corpo nem dado do comprador', async (_name, answer) => {
    network(answer)
    const { error } = await settled(mercadoPagoGateway().createPayment(input(), 'ref-1'))
    const text = [String(error), JSON.stringify(error), (error as Error)?.stack ?? ''].join('\n')
    expect(text).not.toContain('sentinela')
    expect(text).not.toContain('12345678909')
    expect(text).not.toContain('maria@example.com')
    expect(text).not.toContain('token-do-cartao')
  })
})

describe('a conta do Mercado Pago: GET /users/me', () => {
  test('lê a conta dona do Access Token e devolve a resposta como veio', async () => {
    const account = { id: 123, site_id: 'MLB', tags: ['normal'] }
    const net = network(json(account, 200))
    const { value } = await settled(mercadoPagoGateway().getAccount())
    expect(sent(net).map(({ url, method, authorization }) => [url, method, authorization])).toEqual(
      [['https://api.mercadopago.com/users/me', 'GET', `Bearer ${TOKEN}`]],
    )
    expect(value).toMatchObject(account)
  })

  test('sem resposta: lança no teto da leitura da conta, sem esperar para sempre', async () => {
    network('trava')
    let error: unknown
    const call = mercadoPagoGateway()
      .getAccount()
      .catch((e: unknown) => (error = e))
    await vi.advanceTimersByTimeAsync(ACCOUNT_BUDGET_MS - 10)
    expect(error).toBeUndefined()
    await vi.advanceTimersByTimeAsync(20)
    await call
    expect(error).toBeInstanceOf(Error)
    expect(String(error)).not.toContain('sentinela')
  })

  test('resposta que começa e trava no meio do corpo: erro no teto da leitura da conta (o tempo limite do SDK só vale até os cabeçalhos)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response(new ReadableStream({ start() {} }), { status: 200 }),
    )
    const started = Date.now()
    let finished = 0
    const outcome = mercadoPagoGateway()
      .getAccount()
      .then(
        () => undefined,
        (error: unknown) => {
          finished = Date.now()
          return error
        },
      )
    await vi.advanceTimersByTimeAsync(120_000)
    expect(await outcome).toBeInstanceOf(Error)
    expect(finished - started).toBe(ACCOUNT_BUDGET_MS)
  })
})

describe('ler, cancelar e buscar', () => {
  test('ler: GET /v1/orders/{id}, traduzido para o formato da loja', async () => {
    const net = network(json(order(), 200))
    const { value } = await settled(
      mercadoPagoGateway().getPayment('ORDTST01M92WB9JP51KS4237KPQ2S0JM'),
    )
    expect(sent(net).map(({ url, method }) => [url, method])).toEqual([
      [`${ORDERS}/ORDTST01M92WB9JP51KS4237KPQ2S0JM`, 'GET'],
    ])
    expect(value).toMatchObject({ status: 'approved', transaction_amount: 36.05 })
  })

  test('ler com o id em outra caixa (o aviso pode trazer minúsculas): a order lida vale, sem erro', async () => {
    network(json(order(), 200))
    const { value, error } = await settled(
      mercadoPagoGateway().getPayment('ordtst01m92wb9jp51ks4237kpq2s0jm'),
    )
    expect(error).toBeUndefined()
    expect(value).toMatchObject({ id: 'ORDTST01M92WB9JP51KS4237KPQ2S0JM', status: 'approved' })
  })

  test.each([
    [
      'ler',
      (gateway: Gateway): Promise<unknown> =>
        gateway.getPayment('ORDTST01M92WB9JP51KS4237KPQ2S0JM'),
      () => order(),
    ],
    [
      'buscar',
      (gateway: Gateway): Promise<unknown> => gateway.searchPayments('ref-1', new Date()),
      // a resposta de uma busca é uma lista (a busca recusa um corpo que não é)
      () => ({ data: [order()], paging: { total: '1' } }),
    ],
  ])(
    '%s com o MP instável: uma repetição só (no pior caso 21 s, dentro dos 22 s que o webhook tem para responder)',
    async (_name, call, ok) => {
      const flaky = network(json({ message: 'internal_error' }, 500), json(ok(), 200))
      expect((await settled(call(mercadoPagoGateway()))).error).toBeUndefined()
      expect(sent(flaky)).toHaveLength(2)
      flaky.mockRestore()

      // Limite de chamadas com espera longa: a espera é encurtada, e a resposta vem a tempo.
      const limited = network(json({}, 429, { 'Retry-After': '30' }), json(ok(), 200))
      const limitedAt = Date.now()
      let answeredAt = 0
      const answered = call(mercadoPagoGateway()).then(() => {
        answeredAt = Date.now()
      })
      await vi.advanceTimersByTimeAsync(120_000)
      await answered
      expect(sent(limited)).toHaveLength(2)
      expect(answeredAt - limitedAt).toBeLessThanOrEqual(21_000)
      limited.mockRestore()

      const down = network('trava')
      const started = Date.now()
      let finished = 0
      const outcome = call(mercadoPagoGateway()).then(
        () => 'respondeu',
        () => {
          finished = Date.now()
          return 'lançou'
        },
      )
      await vi.advanceTimersByTimeAsync(120_000)
      expect(await outcome).toBe('lançou')
      expect(sent(down)).toHaveLength(2)
      expect(finished - started).toBeLessThanOrEqual(21_000)
    },
  )

  test('cancelar com o MP instável: sem repetição (a mesma chave devolveria a mesma falha; quem chama lê de novo)', async () => {
    const net = network(json({ message: 'internal_error' }, 500), json(order(), 200))
    const { error } = await settled(mercadoPagoGateway().cancelPayment('ORD7'))
    expect(error).toMatchObject({ status: 500 })
    expect(sent(net)).toHaveLength(1)
  })

  test.each([
    ['sem corpo legível', json({}, 200)],
    ['de outra order', json(order({ id: 'ORDTSTOUTRAORDER' }), 200)],
  ])(
    'ler: resposta de sucesso %s → erro que não é "não existe" (o webhook pede o reenvio), nunca um pagamento sem id',
    async (_name, answer) => {
      network(answer)
      const { value, error } = await settled(
        mercadoPagoGateway().getPayment('ORDTST01M92WB9JP51KS4237KPQ2S0JM'),
      )
      expect(value).toBeUndefined()
      expect(error).toBeInstanceOf(Error)
      expect((error as { status?: unknown }).status).toBeUndefined()
    },
  )

  test('cancelar: resposta de sucesso sem o id da order → erro (quem chama lê a order de novo)', async () => {
    network(json({}, 200))
    const { value, error } = await settled(mercadoPagoGateway().cancelPayment('ORD7'))
    expect(value).toBeUndefined()
    expect(error).toBeInstanceOf(Error)
    expect((error as { status?: unknown }).status).toBeUndefined()
  })

  test.each([
    ['ler', 21_000, (gateway: Gateway): Promise<unknown> => gateway.getPayment('ORD7')],
    [
      'buscar',
      21_000,
      (gateway: Gateway): Promise<unknown> => gateway.searchPayments('ref-1', new Date()),
    ],
    ['cancelar', 10_000, (gateway: Gateway): Promise<unknown> => gateway.cancelPayment('ORD7')],
  ])(
    '%s: a resposta começa e trava no meio do corpo → erro no teto de %d ms (o tempo limite do SDK só vale até os cabeçalhos)',
    async (_name, ceiling, call) => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(
        async () => new Response(new ReadableStream({ start() {} }), { status: 200 }),
      )
      const started = Date.now()
      let finished = 0
      const outcome = call(mercadoPagoGateway()).then(
        () => undefined,
        (error: unknown) => {
          finished = Date.now()
          return error
        },
      )
      await vi.advanceTimersByTimeAsync(120_000)
      const error = await outcome
      expect(error).toBeInstanceOf(Error)
      expect((error as { status?: unknown }).status).toBeUndefined()
      expect(finished - started).toBe(ceiling)
    },
  )

  test('ler uma order que não existe: lança com status 404', async () => {
    network(json({ errors: [{ code: 'order_not_found' }] }, 404))
    const { error } = await settled(mercadoPagoGateway().getPayment('ORD-nao-existe'))
    expect(error).toMatchObject({ status: 404 })
  })

  test('cancelar: POST /v1/orders/{id}/cancel com chave de idempotência nova a cada chamada (nunca a do pagamento criado antes)', async () => {
    const canceled = (id: string) =>
      json(order({ id, status: 'canceled', status_detail: 'canceled' }), 200)
    // 1ª resposta: a criação; depois, cada cancelamento devolve a order pedida.
    const net = network(json(order(), 201), canceled('ORD7'), canceled('ORD7'), canceled('ORD8'))
    const gateway = mercadoPagoGateway()
    await settled(gateway.createPayment(input(), 'ref-1', { meliSessionId: 'aparelho-1' }))
    const { value } = await settled(gateway.cancelPayment('ORD7'))
    expect(value).toMatchObject({ status: 'cancelled' })
    // 1ª tentativa falhou (erro passageiro do MP): a nova tentativa não repete a chave.
    await settled(gateway.cancelPayment('ORD7'))
    await settled(gateway.cancelPayment('ORD8'))
    const requests = sent(net).slice(1)
    expect(requests.map(({ url, method }) => [url, method])).toEqual([
      [`${ORDERS}/ORD7/cancel`, 'POST'],
      [`${ORDERS}/ORD7/cancel`, 'POST'],
      [`${ORDERS}/ORD8/cancel`, 'POST'],
    ])
    const keys = requests.map((r) => r.key)
    for (const key of keys) expect(key).toMatch(/^[0-9a-f-]{36}$/)
    expect(new Set(keys).size).toBe(3)
    // A identificação do aparelho é do pagamento criado, não do cancelamento.
    expect(requests.map((r) => r.session)).toEqual([null, null, null])
  })

  test('buscar pela referência: só as orders daquela external_reference, numa janela de 30 dias em volta da data da tentativa (o máximo da API), e devolve a lista traduzida', async () => {
    const net = network(
      json({ data: [order(), refused()], paging: { total: '2' } }, 200),
      // a busca vazia de verdade (medida na conta de teste em 07/12/2026)
      json({ data: [], paging: { total: '0', total_pages: '0', offset: '0', limit: '20' } }, 200),
    )
    const gateway = mercadoPagoGateway()
    // Tentativa de 45 dias atrás: uma janela contada de hoje não a alcançaria.
    const { value } = await settled(gateway.searchPayments('ref-1', '2026-10-21T09:30:00.000Z'))
    expect(value).toMatchObject([
      { id: 'ORDTST01M92WB9JP51KS4237KPQ2S0JM', status: 'approved' },
      { status: 'rejected', status_detail: 'rejected_by_issuer' },
    ])
    const [call] = sent(net)
    const url = new URL(call!.url)
    expect(`${url.origin}${url.pathname}`).toBe(ORDERS)
    expect(call!.method).toBe('GET')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      external_reference: 'ref-1',
      // De 1 dia antes da tentativa (folga para o relógio) a 29 dias depois: 30 dias ao todo.
      begin_date: '2026-10-20T09:30:00.000Z',
      end_date: '2026-11-19T09:30:00.000Z',
    })
    // MP sem `data`: lista vazia, nunca undefined
    expect(
      (await settled(gateway.searchPayments('ref-2', new Date('2026-12-05T12:00:00.000Z')))).value,
    ).toEqual([])
    const second = new URL(sent(net)[1]!.url)
    expect(second.searchParams.get('begin_date')).toBe('2026-12-04T12:00:00.000Z')
    expect(second.searchParams.get('end_date')).toBe('2027-01-03T12:00:00.000Z')
  })

  // Revisão do G10a-4: "nada lá" fecha a tentativa como não cobrada; só a forma da busca vazia
  // conta como lista vazia. Um sucesso ilegível é erro (sem `status`), nunca "nada achado".
  test.each([
    ['corpo sem a lista nem a paginação', {}],
    ['lista que não é lista', { data: 'x', paging: { total: '1' } }],
    ['paginação dizendo que há orders, sem a lista', { paging: { total: '2' } }],
    ['lista vazia sem a paginação', { data: [] }],
    ['lista vazia com a paginação dizendo que há orders', { data: [], paging: { total: '3' } }],
    ['total nulo', { paging: { total: null } }],
    ['total vazio', { data: [], paging: { total: '' } }],
  ])('buscar com resposta ilegível (%s): erro, nunca "nada achado"', async (_, body) => {
    network(json(body, 200))
    const { error } = await settled(mercadoPagoGateway().searchPayments('ref-1', new Date()))
    expect(error).toBeInstanceOf(Error)
    expect((error as { status?: unknown }).status).toBeUndefined()
  })

  test('buscar: a paginação com total 0 e sem a lista também é "nada achado"', async () => {
    network(json({ paging: { total: '0' } }, 200))
    expect((await settled(mercadoPagoGateway().searchPayments('ref-1', new Date()))).value).toEqual(
      [],
    )
  })

  test('buscar com uma data ilegível: erro, nunca uma busca com a janela errada', async () => {
    const net = network(json({ data: [] }, 200))
    const { error } = await settled(mercadoPagoGateway().searchPayments('ref-1', 'ontem'))
    expect(error).toBeInstanceOf(RangeError)
    expect(net).not.toHaveBeenCalled()
  })
})
