// @vitest-environment node
import { APIError, getPayload, handleEndpoints, type Payload, ValidationError } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { cleanRestErrors } from '@/lib/http/cleanRestErrors'
import type { Cart, User } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * A falha que sobe de uma rota da `/api` vai ao log do Payload inteira (`routeError`), e a mensagem
 * do banco repete os parâmetros da consulta (P-1120). Toda rota passa pelo erro limpo
 * (`cleanRestErrors`). Pela REST de verdade (`handleEndpoints`), com o banco falhando.
 */
const PASSWORD = 'Senha-de-teste-123'
const startedAt = new Date()
const EMAIL = `erro-limpo-${startedAt.getTime()}@exemplo.com.br`
/** O que nunca pode ir ao log nem à resposta: a consulta com os parâmetros. */
const QUERY = 'select-com-os-parametros'

let payload: Payload
let customer: User
let token: string
let cart: { id: number; secret: string }

beforeAll(async () => {
  payload = await getPayload({ config })
  // O admin nasce antes: num banco vazio o primeiro usuário vira admin.
  await payload.create({
    collection: 'users',
    data: { email: `admin-${EMAIL}`, password: PASSWORD, roles: ['admin'] },
  })
  const data = { email: EMAIL, password: PASSWORD }
  customer = await payload.create({ collection: 'users', data: { ...data, roles: ['customer'] } })
  token = (await payload.login({ collection: 'users', data })).token!
  const { id } = await payload.create({ collection: 'carts', data: { items: [], currency: 'BRL' } })
  const row = await payload.db.findOne<Cart>({ collection: 'carts', where: { id: { equals: id } } })
  cart = { id, secret: row!.secret! }
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => deleteDocsCreatedSince(startedAt))

/** Tudo o que foi ao log, com a mensagem, a pilha e a causa dos erros. */
function watchLogs() {
  const spies = [
    ...(['error', 'warn', 'info', 'fatal'] as const).map((level) =>
      vi.spyOn(payload.logger, level).mockImplementation((() => {}) as never),
    ),
    vi.spyOn(console, 'error').mockImplementation(() => {}),
  ]
  const text = (value: unknown): string =>
    JSON.stringify(value, (_, v: unknown) =>
      v instanceof Error ? { ...v, message: v.message, stack: v.stack, cause: v.cause } : v,
    ) ?? ''
  return () => spies.flatMap((spy) => spy.mock.calls.map(text)).join('\n')
}

/** O banco cai em toda leitura e escrita, com a consulta na mensagem; a da sessão passa. */
function failDatabase({ signedIn }: { signedIn: boolean }) {
  let session = signedIn
  const methods = [
    'findOne',
    'find',
    'create',
    'updateOne',
    'count',
    'deleteOne',
    'findGlobal',
  ] as const
  for (const method of methods) {
    const real = (payload.db[method] as (args: unknown) => unknown).bind(payload.db)
    vi.spyOn(payload.db, method as 'find').mockImplementation(((args: {
      collection: string
      where?: unknown
    }) => {
      if (session && method === 'findOne' && args.collection === 'users') {
        session = false
        return real(args)
      }
      const params = JSON.stringify(args.where ?? null)
      return Promise.reject(
        Object.assign(new Error(`Failed query: ${QUERY} params: ${params}`), {
          cause: Object.assign(new Error(`detalhe: ${params}`), { code: '57P01' }),
        }),
      )
    }) as never)
  }
}

const send = (method: string, path: string, body?: unknown, signedIn = false) =>
  handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'Sec-Fetch-Site': 'same-origin',
        'X-Cart-Secret': cart.secret,
        ...(signedIn ? { Authorization: `JWT ${token}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  })

describe('banco fora: 500 genérico, e a consulta não vai ao log', () => {
  test.each<[string, () => string, unknown?, boolean?]>([
    ['GET', () => `carts/${cart.id}`],
    ['PATCH', () => `carts/${cart.id}`, { currency: 'BRL' }],
    ['DELETE', () => `carts/${cart.id}`],
    ['POST', () => 'carts', { items: [], currency: 'BRL' }],
    ['GET', () => 'carts', undefined, true],
    ['POST', () => 'users/login', { email: EMAIL, password: PASSWORD }],
    ['GET', () => 'orders', undefined, true],
    ['GET', () => 'addresses', undefined, true],
    ['POST', () => 'addresses', { firstName: 'Ana' }, true],
    ['GET', () => 'globals/header'],
    ['POST', () => 'payments/mercadopago/initiate', { cartID: 1 }, true],
  ])('%s %s', async (method, path, body, signedIn = false) => {
    failDatabase({ signedIn })
    const logs = watchLogs()
    const response = await send(method, path(), body, signedIn)
    const answer = await response.text()
    const logged = logs()
    expect(response.status).toBe(500)
    // O log diz o que falhou: o código do banco e a rota.
    expect(logged).toContain('57P01')
    for (const leak of [QUERY, cart.secret, EMAIL]) {
      expect(logged).not.toContain(leak)
      expect(answer).not.toContain(leak)
    }
  })

  test('o log diz a rota pelo padrão dela, nunca pelo endereço pedido', async () => {
    failDatabase({ signedIn: false })
    const logs = watchLogs()
    await send('GET', `carts/${cart.id}?secret=${cart.secret}`)
    expect(logs()).toContain('API: falha em get /:id (carts)')
  })
})

describe('as recusas de sempre seguem iguais', () => {
  test('403, 404 e validação: o mesmo status, com o texto para quem pediu', async () => {
    watchLogs()
    const answer = async (response: Response) => ({
      status: response.status,
      error: ((await response.json()) as { errors: { name?: string; message: string }[] })
        .errors[0],
    })
    expect(await answer(await send('GET', 'transactions/1', undefined, true))).toEqual({
      status: 403,
      error: { message: 'Você não tem permissão para realizar essa ação.' },
    })
    expect(await answer(await send('GET', 'products/2147483647'))).toEqual({
      status: 404,
      error: { message: 'Não Encontrado' },
    })
    const address = { customer: customer.id, country: 'ZZ' }
    expect(await answer(await send('POST', 'addresses', address, true))).toMatchObject({
      status: 400,
      error: { name: 'ValidationError' },
    })
  })
})

describe('cleanRestErrors', () => {
  type Handler = () => Promise<Response>
  /** Uma config com o mesmo endpoint em duas coleções, um global e a raiz. */
  const wrapped = (handler: Handler) => {
    const shared = { method: 'get', path: '/x', handler }
    return cleanRestErrors({
      collections: [
        { slug: 'a', endpoints: [shared] },
        { slug: 'b', endpoints: [shared] },
        { slug: 'sem-rotas', endpoints: false },
      ],
      globals: [{ slug: 'g', endpoints: [shared] }],
      endpoints: [shared],
    } as never) as unknown as {
      collections: { endpoints: false | { handler: Handler }[] }[]
      globals: { endpoints: { handler: Handler }[] }[]
      endpoints: { handler: Handler }[]
    }
  }
  const failure = async (handler: Handler) => {
    const { collections } = wrapped(handler)
    return (collections[0]!.endpoints as { handler: Handler }[])[0]!.handler().then(
      () => null,
      (error: unknown) => error as Error & Record<string, unknown>,
    )
  }

  test('o endpoint que o Payload divide entre as coleções não é mudado no lugar', async () => {
    const error = Object.assign(new TypeError('dado da cliente'), { code: 'X1' })
    const { collections, globals, endpoints } = wrapped(() => Promise.reject(error))
    const messages = []
    for (const list of [
      collections[0]!.endpoints,
      collections[1]!.endpoints,
      globals[0]!.endpoints,
      endpoints,
    ]) {
      messages.push(
        await (list as { handler: Handler }[])[0]!
          .handler()
          .catch((e: Error) => [e.message, (e as never as { originalName: string }).originalName]),
      )
    }
    expect(messages).toEqual([
      ['API: falha em get /x (a)', 'TypeError'],
      ['API: falha em get /x (b)', 'TypeError'],
      ['API: falha em get /x (g)', 'TypeError'],
      ['API: falha em get /x', 'TypeError'],
    ])
    expect(collections[2]!.endpoints).toBe(false)
  })

  test('o lugar da falha fica na pilha, sem a mensagem, mesmo que ela imite a pilha', async () => {
    const text = 'dado da cliente\n  at Rua das Flores, 10\n    at rua (casa.ts:1:2)'
    const error = new TypeError(text, { cause: new Error(`detalhe: ${text}`) })
    const { stack } = (await failure(() => Promise.reject(error)))!
    expect(stack).toContain('clean-rest-errors.int.spec.ts')
    for (const leak of ['dado da cliente', 'Rua das Flores', 'casa.ts']) {
      expect(stack).not.toContain(leak)
    }
  })

  test('erro sem mensagem: o lugar segue na pilha', async () => {
    const clean = await failure(() => Promise.reject(new Error()))
    expect(clean!.stack).toContain('clean-rest-errors.int.spec.ts')
  })

  test('mensagem trocada depois de criada: sem pilha, porque não dá para separar o texto dela', async () => {
    const error = new Error('dado\n  at Rua das Flores, 10')
    error.message = 'outra'
    expect((await failure(() => Promise.reject(error)))!.stack).not.toContain('Rua das Flores')
  })

  test.each([[null], [undefined], ['dado da cliente'], [7]])(
    'o que não é Error (%o) vira o erro limpo da rota',
    async (thrown) => {
      const clean = await failure(() => Promise.reject(thrown))
      expect(clean!.message).toBe('API: falha em get /x (a)')
      expect(JSON.stringify({ ...clean, stack: clean!.stack })).not.toContain('dado da cliente')
    },
  )

  test('`isPublic` num erro que não é do Payload não o faz passar', async () => {
    const error = Object.assign(new Error('corpo do serviço'), { isPublic: true })
    expect((await failure(() => Promise.reject(error)))!.message).not.toContain('corpo do serviço')
  })

  test.each([
    ['recusa', new APIError('Texto da loja.', 409)],
    ['validação', new ValidationError({ errors: [{ message: 'x', path: 'y' }] })],
    ['500 com texto da loja, público', new APIError('Texto da loja.', 500, null, true)],
  ])('%s passa como está', async (_, error) => {
    expect(await failure(() => Promise.reject(error))).toBe(error)
  })

  test('erro 500 do Payload com a mensagem do banco dentro também sai limpo', async () => {
    const clean = await failure(() => Promise.reject(new APIError(`Failed query: ${QUERY}`)))
    expect(clean!.message).not.toContain(QUERY)
  })

  test('o status de um erro de serviço fica, sem a mensagem dele ir à resposta', async () => {
    const error = Object.assign(new Error('corpo do serviço'), { status: 404 })
    expect(await failure(() => Promise.reject(error))).toMatchObject({
      status: 404,
      isPublic: false,
    })
  })
})
