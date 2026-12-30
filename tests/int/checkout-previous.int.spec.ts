// @vitest-environment node
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { Order } from 'mercadopago'
import { getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import * as route from '@/app/(app)/checkout/anterior/route'
import { checkoutFingerprint } from '@/lib/checkout/fingerprint'
import { ATTEMPT_ISSUES } from '@/lib/orderIssue'
import { LIMITS, storedKey } from '@/lib/rateLimit'
import type { Cart, Transaction, User } from '@/payload-types'
import config from '@/payload.config'

import { BUYER_CPF, checkoutData } from '../helpers/checkoutData'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'
import { sessionToken } from '../helpers/session'

/** O "adiantar a fila" (o `after` do Next), espiado. */
const kick = vi.hoisted(() => vi.fn())
vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: kick }))

/**
 * P-1112 (opção 1 do dono): depois do 503 `conferindo_anterior` do pagamento, a tela consulta a
 * rota `POST /checkout/anterior`. Ela responde `comprado` (com a referência da
 * tentativa que comprou o carrinho), `conferindo` (ainda há tentativa que pode cobrar, e na dúvida:
 * os casos em que o "Pagar" daria o mesmo 503) ou `livre` (o resto). Nunca cancela nem cobra; o
 * aprovado vira pedido só pelo `settlePayment`. No MP, 1 leitura a cada 10 s por carrinho.
 * Mesmo acesso das rotas irmãs (só a conta dona, logada) e sem cache. No log, só ids.
 */

let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
let productID: number
let owner: User
let ownerToken: string
let otherToken: string
const PASSWORD = 'senha-de-teste'

/** A order como está no MP (o `Order.get` do SDK), por id. Sem nada: o Pix pendente. */
type MpOrder = {
  status?: string
  status_detail?: string
  total_amount?: string
  external_reference?: string
  method?: string
  /** `false`: o Pix que o MP ainda gera, sem o código. */
  code?: false
}
let mpOrder: (id: string) => MpOrder
let mpReads: string[]
let mpSearches: string[]
/** O que a busca pela referência acha (as orders). */
let mpSearch: (reference: string) => (MpOrder & { id: string })[]
const savedToken = process.env.MERCADOPAGO_ACCESS_TOKEN

const asOrder = (id: string, o: MpOrder) => ({
  id,
  ...(o.total_amount ? { total_amount: o.total_amount, currency: 'BRL' } : {}),
  status: o.status ?? 'action_required',
  status_detail: o.status_detail ?? 'waiting_transfer',
  external_reference: o.external_reference,
  transactions: {
    payments: [
      {
        date_of_expiration: new Date(Date.now() + 60 * 60_000).toISOString(),
        payment_method:
          (o.method ?? 'pix') === 'pix'
            ? {
                id: 'pix',
                type: 'bank_transfer',
                ...(o.code === false ? {} : { qr_code: 'copia-e-cola', qr_code_base64: 'aW1n' }),
              }
            : { id: o.method, type: 'credit_card', installments: 1 },
      },
    ],
  },
})

beforeAll(async () => {
  payload = await getPayload({ config })
  const photo = await fakeMedia(payload, 'Foto do pagamento anterior')
  productID = (
    await payload.create({
      collection: 'products',
      data: {
        title: `Vela do pagamento anterior ${stamp}`,
        slug: `vela-do-pagamento-anterior-${stamp}`,
        gallery: [{ image: photo }],
        priceInBRLEnabled: true,
        priceInBRL: 5000,
        inventory: 50,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
  ).id
  const user = async (name: string) => {
    const email = `anterior-${name}-${stamp}@exemplo.com.br`
    const doc = await payload.create({
      collection: 'users',
      data: { email, password: PASSWORD, roles: ['customer'] },
    })
    const token = await sessionToken(payload, { email, password: PASSWORD })
    return { doc, token: token }
  }
  // O admin nasce antes da cliente.
  await payload.create({
    collection: 'users',
    data: {
      email: `anterior-admin-${stamp}@exemplo.com.br`,
      password: PASSWORD,
      roles: ['admin'],
    },
  })
  ;({ doc: owner, token: ownerToken } = await user('dono'))
  otherToken = (await user('outro')).token
})

beforeEach(() => {
  process.env.MERCADOPAGO_ACCESS_TOKEN = 'TEST-sentinela-nao-real'
  mpReads = []
  mpSearches = []
  mpOrder = () => ({})
  mpSearch = () => []
  vi.spyOn(Order.prototype, 'get').mockImplementation((async ({ id }: { id: string }) => {
    mpReads.push(String(id))
    return asOrder(String(id), mpOrder(String(id)))
  }) as never)
  vi.spyOn(Order.prototype, 'search').mockImplementation((async ({
    options,
  }: {
    options: { external_reference: string }
  }) => {
    mpSearches.push(options.external_reference)
    const found = mpSearch(options.external_reference)
    return { data: found.map((o) => asOrder(o.id, o)), paging: { total: String(found.length) } }
  }) as never)
  // Nunca cancela nem cobra: qualquer chamada dessas reprova o teste.
  vi.spyOn(Order.prototype, 'cancel').mockImplementation((async () => {
    throw new Error('a rota do pagamento anterior não cancela')
  }) as never)
  vi.spyOn(Order.prototype, 'create').mockImplementation((async () => {
    throw new Error('a rota do pagamento anterior não cobra')
  }) as never)
})
afterEach(() => vi.restoreAllMocks())
afterAll(async () => {
  process.env.MERCADOPAGO_ACCESS_TOKEN = savedToken
  await deleteDocsCreatedSince(startedAt)
})

/** Por padrão, como a dona do carrinho logada. */
const post = (
  body: unknown,
  headers: Record<string, string> = { Authorization: `JWT ${ownerToken}` },
) =>
  route.POST(
    new Request('http://localhost/checkout/anterior', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )

let paymentSeq = 0
const nextPaymentId = () => `${Date.now()}${String(++paymentSeq % 1000).padStart(3, '0')}`

/** Um carrinho de conta (por padrão, da dona) ou, com `null`, de convidado (com o segredo). */
async function newCart(customer: User | null = owner) {
  const cart = await payload.create({
    collection: 'carts',
    data: {
      items: [{ product: productID, quantity: 2 }],
      currency: 'BRL',
      ...(customer ? { customer: customer.id } : {}),
    },
  })
  const secret = customer
    ? undefined
    : ((await payload.db.findOne<Cart>({ collection: 'carts', where: { id: { equals: cart.id } } }))
        ?.secret ?? undefined)
  return { cart, secret }
}

/**
 * Uma tentativa do carrinho gravada como o `initiatePayment` grava (R$ 118,50), com a resposta do
 * MP (`paymentId`) ou sem ela, e a idade em minutos (a conferência olha a de mais de 2 min, o Pix
 * com QR mostrado em qualquer idade).
 */
async function attempt(
  cart: Cart,
  opts: { method?: 'pix' | 'master'; answered?: boolean; minutesAgo?: number } = {},
): Promise<{ tx: Transaction; reference: string; paymentId: string | null }> {
  const { method = 'pix', answered = true, minutesAgo = 0 } = opts
  const { contact, delivery, shipping } = checkoutData()
  const reference = crypto.randomUUID()
  const paymentId = answered ? nextPaymentId() : null
  const tx = await payload.create({
    collection: 'transactions',
    data: {
      customer: owner.id,
      amount: 11850,
      currency: 'BRL',
      cart: cart.id,
      paymentMethod: 'mercadopago',
      status: 'pending',
      mercadopago: { reference, paymentMethodId: method, ...(paymentId ? { paymentId } : {}) },
      items: [{ product: productID, quantity: 2, title: 'Vela', unitPrice: 5000 }],
      delivery,
      shipping,
      contact: { ...contact, cpf: BUYER_CPF },
      checkoutFingerprint: checkoutFingerprint({
        contact,
        delivery,
        shipping,
        items: [{ product: productID, quantity: 2, unitCents: 5000 }],
      }),
    },
  })
  if (minutesAgo) {
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString() },
    })
  }
  return { tx, reference, paymentId }
}

const stored = (id: number) =>
  payload.findByID({ collection: 'transactions', id, depth: 0 }) as Promise<Transaction>

/** Tudo o que foi ao log (erro e aviso do Payload, `console.error`), para conferir o que não vai. */
function watchLogs() {
  const error = vi.spyOn(payload.logger, 'error')
  const warn = vi.spyOn(payload.logger, 'warn')
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  return () => JSON.stringify([error.mock.calls, warn.mock.calls, consoleError.mock.calls])
}

/** Passada a janela de 10 s, a próxima pergunta lê de novo no MP. */
const forgetPreviousRead = (cartID: number) =>
  (payload.db as unknown as PostgresAdapter).drizzle.execute(
    sql`delete from rate_limits where key = ${storedKey(payload, 'previousRead', `carrinho:${cartID}`)}`,
  )

describe('POST /checkout/anterior: comprado, conferindo ou livre', () => {
  test('carrinho já comprado → comprado com a referência da tentativa que o comprou, sem ler o MP', async () => {
    const { cart } = await newCart()
    const { tx, reference } = await attempt(cart)
    await payload.update({ collection: 'transactions', id: tx.id, data: { status: 'succeeded' } })
    await payload.update({
      collection: 'carts',
      id: cart.id,
      data: { purchasedAt: new Date().toISOString() },
    })
    const res = await post({ cartID: cart.id })
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({ estado: 'comprado', reference })
    expect(mpReads).toEqual([])
  })

  test('nenhuma tentativa a conferir (só uma recusada) → livre, sem ler o MP', async () => {
    const { cart } = await newCart()
    const closed = await attempt(cart, { method: 'master', minutesAgo: 5 })
    await payload.update({
      collection: 'transactions',
      id: closed.tx.id,
      data: { status: 'failed' },
    })
    const res = await post({ cartID: cart.id })
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({ estado: 'livre' })
    expect(mpReads).toEqual([])
  })

  // Só o `createAttempt` a julga, e ela pode ter cobrado: `livre` diria "não foi concluído".
  test.each([
    ['um cartão sem resposta, de agora', 'pending', 0.5],
    ['uma tentativa sendo liquidada', 'processing', 5],
  ] as const)('%s → conferindo, sem ler o MP', async (_, status, minutesAgo) => {
    const { cart } = await newCart()
    const { tx } = await attempt(cart, { method: 'master', answered: false, minutesAgo })
    await payload.update({ collection: 'transactions', id: tx.id, data: { status } })
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    expect([...mpReads, ...mpSearches]).toEqual([])
  })

  test('um cartão de agora, com um Pix pendente ao lado → conferindo (o Pix sozinho daria livre)', async () => {
    const { cart } = await newCart()
    const { reference } = await attempt(cart)
    mpOrder = () => ({ external_reference: reference })
    await attempt(cart, { method: 'master', answered: false })
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
  })

  test('Pix com QR mostrado e pendente no MP → livre (o "Pagar" o cancela), nada cancelado aqui', async () => {
    const { cart } = await newCart()
    const { tx, reference, paymentId } = await attempt(cart)
    mpOrder = () => ({ total_amount: '118.50', external_reference: reference })
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'livre' })
    expect(mpReads).toEqual([paymentId])
    expect((await stored(tx.id)).status).toBe('pending')
  })

  test.each([
    ['cartão em análise', { method: 'master', status: 'in_review', status_detail: 'in_review' }],
    ['Pix em análise', { method: 'pix', status: 'in_review', status_detail: 'in_review' }],
  ])('%s, da própria tentativa → conferindo, a tentativa segue aberta', async (_, mp) => {
    const { cart } = await newCart()
    const method = mp.method === 'master' ? 'master' : 'pix'
    const { tx, reference } = await attempt(cart, { method, minutesAgo: 5 })
    mpOrder = () => ({ total_amount: '118.50', external_reference: reference, ...mp })
    const res = await post({ cartID: cart.id })
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({ estado: 'conferindo' })
    expect((await stored(tx.id)).status).toBe('pending')
  })

  test('cartão em análise há mais de 48 h que o MP não deixou cancelar ("análise longa", D-0107) → livre, a tentativa segue aberta', async () => {
    const { cart } = await newCart()
    const { tx, reference } = await attempt(cart, { method: 'master', minutesAgo: 49 * 60 })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { paymentIssue: ATTEMPT_ISSUES.longReview },
    })
    mpOrder = () => ({
      total_amount: '118.50',
      external_reference: reference,
      method: 'master',
      status: 'in_review',
      status_detail: 'in_review',
    })
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'livre' })
    expect(await stored(tx.id)).toMatchObject({
      status: 'pending',
      paymentIssue: ATTEMPT_ISSUES.longReview,
    })
  })

  test('aprovado no MP (o aviso não chegou) → vira pedido pelo settlePayment e responde comprado', async () => {
    const { cart } = await newCart()
    const { tx, reference } = await attempt(cart, { minutesAgo: 5 })
    mpOrder = () => ({
      status: 'processed',
      status_detail: 'accredited',
      total_amount: '118.50',
      external_reference: reference,
    })
    expect(await (await post({ cartID: cart.id })).json()).toEqual({
      estado: 'comprado',
      reference,
    })
    const paid = await stored(tx.id)
    expect(paid.status).toBe('succeeded')
    expect(paid.order).toBeTruthy()
    // O evento do histórico da liquidação (o `settlePayment`), com a origem desta conferência.
    const { docs: events } = await payload.find({
      collection: 'paymentEvents',
      depth: 0,
      pagination: false,
      where: { transaction: { equals: tx.id } },
    })
    expect(events.map((e) => [e.source, e.status])).toContainEqual(['estado', 'succeeded'])
  })

  test('aprovado no MP com outro valor (sem pedido aqui: dinheiro recebido sem pedido) → conferindo, sem pedido', async () => {
    const { cart } = await newCart()
    const { tx, reference } = await attempt(cart, { minutesAgo: 5 })
    mpOrder = () => ({
      status: 'processed',
      status_detail: 'accredited',
      total_amount: '99.00',
      external_reference: reference,
    })
    const logs = watchLogs()
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    expect((await stored(tx.id)).order).toBeFalsy()
    expect(logs()).not.toContain(reference)
  })

  // Na dúvida, `conferindo`: o "Pagar" devolveria o mesmo 503, e `livre` diria "não foi concluído"
  // e mandaria a cliente a uma volta sem fim (a tela segue perguntando).
  describe('tentativa encerrada que o MP aprovou (dinheiro recebido sem pedido)', () => {
    /** Encerrada, com a marca (ou sem ela: o aviso do MP não chegou), e o que o MP diz agora. */
    async function closed(cart: Cart, mp: MpOrder, marked = true) {
      const a = await attempt(cart, { minutesAgo: 5 })
      await payload.update({
        collection: 'transactions',
        id: a.tx.id,
        data: { status: 'expired', ...(marked ? { paymentIssue: 'aprovado sem pedido' } : {}) },
      })
      mpOrder = () => ({ total_amount: '118.50', external_reference: a.reference, ...mp })
      return a
    }
    const APPROVED_ORDER = { status: 'processed', status_detail: 'accredited' }
    const REFUNDED_ORDER = { status: 'refunded', status_detail: 'refunded' }

    test('marcada e ainda aprovada → conferindo', async () => {
      const { cart } = await newCart()
      await closed(cart, APPROVED_ORDER)
      expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    })

    test('marcada e reembolsada inteira → livre', async () => {
      const { cart } = await newCart()
      await closed(cart, REFUNDED_ORDER)
      expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'livre' })
    })

    test('valor diferente ainda pendente → conferindo', async () => {
      const { cart } = await newCart()
      const { tx, reference } = await attempt(cart, { minutesAgo: 5 })
      mpOrder = () => ({ ...APPROVED_ORDER, total_amount: '99.00', external_reference: reference })
      expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
      expect(await stored(tx.id)).toMatchObject({
        status: 'pending',
        paymentIssue: 'valor diferente',
      })
    })

    test('marcada e contestada pela cliente → livre', async () => {
      const { cart } = await newCart()
      await closed(cart, { status: 'charged_back', status_detail: 'in_process' })
      expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'livre' })
    })

    test('marcada e contestada, numa situação que a loja não conhece → conferindo (o "Pagar" também recusa)', async () => {
      const { cart } = await newCart()
      await closed(cart, { status: 'charged_back', status_detail: 'nova' })
      expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    })

    test('marcada e a leitura falhou → conferindo, e no log só ids', async () => {
      const { cart } = await newCart()
      const { reference } = await closed(cart, {})
      mpOrder = () => {
        throw new Error('fetch failed cliente@exemplo.com.br')
      }
      const logged = watchLogs()
      expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
      expect(logged()).not.toContain('cliente@exemplo.com.br')
      expect(logged()).not.toContain(reference)
    })

    test('ainda sem marca e aprovada agora → a marca, e conferindo', async () => {
      const { cart } = await newCart()
      const { tx } = await closed(cart, APPROVED_ORDER, false)
      expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
      expect((await stored(tx.id)).paymentIssue).toBe('aprovado sem pedido')
    })

    test('ainda sem marca e a leitura falhou → conferindo (o "Pagar" também recusaria)', async () => {
      const { cart } = await newCart()
      await closed(cart, {}, false)
      mpOrder = () => {
        throw new Error('fetch failed')
      }
      expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    })

    test('ainda sem marca e em análise no MP (pode virar paga) → conferindo', async () => {
      const { cart } = await newCart()
      await closed(cart, { status: 'in_review', status_detail: 'in_review' }, false)
      expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    })

    describe('o banco falha ao conferir a encerrada (o Pix que o MP ainda gera)', () => {
      /** Só a leitura do histórico falha: é ela que diz se esse Pix ainda pode virar pago. */
      const historyDown = () => {
        const find = payload.find.bind(payload)
        vi.spyOn(payload, 'find').mockImplementation(((options: { collection: string }) =>
          options.collection === 'paymentEvents'
            ? Promise.reject(new Error('conexão perdida com o segredo-do-banco'))
            : find(options as never)) as never)
      }
      const GENERATING = {
        status: 'processing',
        status_detail: 'in_process',
        code: false as const,
      }

      test('→ conferindo, com o id dela no log, sem a mensagem do banco', async () => {
        const { cart } = await newCart()
        const { tx, reference } = await closed(cart, GENERATING, false)
        historyDown()
        const logs = watchLogs()
        expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
        expect(logs()).toContain(`"transactionID":${tx.id}`)
        expect(logs()).not.toContain('segredo-do-banco')
        expect(logs()).not.toContain(reference)
      })

      test('→ a outra tentativa, aprovada, ainda vira pedido: comprado', async () => {
        const { cart } = await newCart()
        const generating = await closed(cart, GENERATING, false)
        const searched = await attempt(cart, { method: 'master', answered: false, minutesAgo: 5 })
        mpOrder = (id) =>
          id === generating.paymentId
            ? { ...GENERATING, external_reference: generating.reference }
            : {
                ...APPROVED_ORDER,
                total_amount: '118.50',
                external_reference: searched.reference,
                method: 'master',
              }
        // A paga só aparece na busca, que vem depois das leituras.
        mpSearch = () => [
          {
            id: nextPaymentId(),
            ...APPROVED_ORDER,
            total_amount: '118.50',
            external_reference: searched.reference,
            method: 'master',
          },
        ]
        historyDown()
        watchLogs()
        expect(await (await post({ cartID: cart.id })).json()).toEqual({
          estado: 'comprado',
          reference: searched.reference,
        })
      })
    })

    test('com o carrinho comprado por outra → comprado', async () => {
      const { cart } = await newCart()
      const held = await closed(cart, {})
      const paid = await attempt(cart, { minutesAgo: 5 })
      mpOrder = (id) => ({
        ...APPROVED_ORDER,
        total_amount: '118.50',
        external_reference: id === paid.paymentId ? paid.reference : held.reference,
      })
      expect(await (await post({ cartID: cart.id })).json()).toEqual({
        estado: 'comprado',
        reference: paid.reference,
      })
    })
  })

  test('na dúvida → conferindo: a leitura no MP falhou (no log, só ids)', async () => {
    const { cart } = await newCart()
    const { tx, reference } = await attempt(cart, { method: 'master', minutesAgo: 5 })
    vi.mocked(Order.prototype.get).mockRejectedValue(new Error('fetch failed'))
    const logs = watchLogs()
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    expect((await stored(tx.id)).status).toBe('pending')
    const logged = logs()
    expect(logged).toContain('Pagamento anterior: falha ao ler a tentativa no Mercado Pago')
    expect(logged).toContain(String(tx.id))
    for (const personal of [reference, owner.email, BUYER_CPF, checkoutData().delivery.street]) {
      expect(logged).not.toContain(personal)
    }
  })

  test('na dúvida → conferindo: a leitura não traz a referência da tentativa e ainda pode cobrar', async () => {
    const { cart } = await newCart()
    await attempt(cart, { method: 'master', minutesAgo: 5 })
    mpOrder = () => ({ method: 'master', status: 'in_review', status_detail: 'in_review' })
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
  })

  test('na dúvida → conferindo: a tentativa sem referência (o "Pagar" a recusa sempre)', async () => {
    const { cart } = await newCart()
    const { tx } = await attempt(cart, { method: 'master', answered: false, minutesAgo: 5 })
    await payload.db.updateOne({
      collection: 'transactions',
      id: tx.id,
      data: { mercadopago: { paymentMethodId: 'master', reference: null } },
    })
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
  })

  // O aviso do MP compra o carrinho enquanto a rota lê: a Confirmação, nunca "não foi concluído".
  test('o carrinho é comprado durante a leitura (a liquidação daqui dá "já liquidado") → comprado', async () => {
    const { cart } = await newCart()
    const { tx, reference } = await attempt(cart, { method: 'master', minutesAgo: 5 })
    vi.mocked(Order.prototype.get).mockImplementation((async ({ id }: { id: string }) => {
      // o aviso do MP chega no meio da leitura e compra o carrinho
      await payload.update({ collection: 'transactions', id: tx.id, data: { status: 'succeeded' } })
      await payload.update({
        collection: 'carts',
        id: cart.id,
        data: { purchasedAt: new Date().toISOString() },
      })
      return asOrder(String(id), {
        method: 'master',
        status: 'cancelled',
        status_detail: 'canceled',
      })
    }) as never)
    expect(await (await post({ cartID: cart.id })).json()).toEqual({
      estado: 'comprado',
      reference,
    })
  })

  // O aviso do MP compra o carrinho entre a leitura do carrinho e a das tentativas: a tentativa já
  // não está pendente, e `livre` diria "não foi concluído" a quem pagou.
  test('o carrinho é comprado entre a leitura dele e a das tentativas → comprado, sem ler o MP', async () => {
    const { cart } = await newCart()
    const { tx, reference } = await attempt(cart, { method: 'master', minutesAgo: 5 })
    const find = payload.find.bind(payload)
    let bought = false
    vi.spyOn(payload, 'find').mockImplementation((async (args: { collection: string }) => {
      if (args.collection === 'transactions' && !bought) {
        bought = true
        await payload.update({
          collection: 'transactions',
          id: tx.id,
          data: { status: 'succeeded' },
        })
        await payload.update({
          collection: 'carts',
          id: cart.id,
          data: { purchasedAt: new Date().toISOString() },
        })
      }
      return find(args as never)
    }) as never)
    expect(await (await post({ cartID: cart.id })).json()).toEqual({
      estado: 'comprado',
      reference,
    })
    expect(mpReads).toEqual([])
  })

  // A liquidação daqui pôs trabalho na fila (os outros Pix do carrinho, o aviso ao dono): ela é
  // adiantada depois da resposta, como no estado da compra e na desistência.
  test.each([
    ['o aprovado vira pedido (os outros Pix na fila)', '118.50', 'comprado'],
    ['o aprovado com outro valor (o aviso ao dono na fila)', '99.00', 'conferindo'],
  ])('%s → a fila é adiantada', async (_, amount, estado) => {
    kick.mockClear()
    const { cart } = await newCart()
    const { reference } = await attempt(cart, { minutesAgo: 5 })
    mpOrder = () => ({
      status: 'processed',
      status_detail: 'accredited',
      total_amount: amount,
      external_reference: reference,
    })
    watchLogs()
    expect(await (await post({ cartID: cart.id })).json()).toMatchObject({ estado })
    expect(kick).toHaveBeenCalledTimes(1)
  })

  test('nada posto na fila (o cartão em análise) → a fila não é adiantada', async () => {
    kick.mockClear()
    const { cart } = await newCart()
    const { reference } = await attempt(cart, { method: 'master', minutesAgo: 5 })
    mpOrder = () => ({
      method: 'master',
      status: 'in_review',
      status_detail: 'in_review',
      total_amount: '118.50',
      external_reference: reference,
    })
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    expect(kick).not.toHaveBeenCalled()
  })

  describe('tentativa sem resposta do MP: a busca pela referência', () => {
    test('a busca acha o aprovado → lido, vira pedido pelo settlePayment, comprado', async () => {
      const { cart } = await newCart()
      const { tx, reference } = await attempt(cart, { answered: false, minutesAgo: 5 })
      const paymentId = nextPaymentId()
      const paid = {
        status: 'processed',
        status_detail: 'accredited',
        total_amount: '118.50',
        external_reference: reference,
      }
      mpSearch = () => [{ id: paymentId, ...paid }]
      mpOrder = () => paid
      expect(await (await post({ cartID: cart.id })).json()).toEqual({
        estado: 'comprado',
        reference,
      })
      // A busca só aponta: o pagamento é lido antes de liquidar.
      expect(mpSearches).toEqual([reference])
      expect(mpReads).toEqual([paymentId])
      expect((await stored(tx.id)).status).toBe('succeeded')
    })

    // O "Pagar" dá 503 quando o aprovado achado não pôde ser lido nem aplicado: `livre` seria a
    // volta sem fim.
    test('a busca acha o aprovado, mas a leitura dele falha → conferindo, nada liquidado', async () => {
      const { cart } = await newCart()
      const { tx, reference } = await attempt(cart, { answered: false, minutesAgo: 5 })
      mpSearch = () => [
        {
          id: nextPaymentId(),
          status: 'processed',
          status_detail: 'accredited',
          total_amount: '118.50',
          external_reference: reference,
        },
      ]
      vi.mocked(Order.prototype.get).mockRejectedValue(new Error('fetch failed'))
      watchLogs()
      expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
      expect((await stored(tx.id)).status).toBe('pending')
    })

    // O Pix pendente que só a busca achou (a resposta da criação se perdeu): a rota decide como o
    // "Pagar", que o lê antes de cancelar. Confirmado pendente desta tentativa → `livre` (o "Pagar"
    // o cancela); a leitura falhou ou não o confirma → `conferindo` (o "Pagar" daria 503). Nunca
    // cancela aqui (o `cancel` do MP falso reprova o teste).
    describe('a busca acha um Pix pendente', () => {
      const unseenPix = async () => {
        const { cart } = await newCart()
        const { tx, reference } = await attempt(cart, { answered: false, minutesAgo: 5 })
        const paymentId = nextPaymentId()
        mpSearch = () => [{ id: paymentId, total_amount: '118.50', external_reference: reference }]
        mpOrder = () => ({ total_amount: '118.50', external_reference: reference })
        return { cart, tx, reference, paymentId }
      }

      test('lido e confirmado pendente desta tentativa → livre (o "Pagar" o cancela), nada cancelado aqui', async () => {
        const { cart, tx, paymentId } = await unseenPix()
        expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'livre' })
        expect(mpReads).toEqual([paymentId])
        expect((await stored(tx.id)).status).toBe('pending')
      })

      test.each([
        ['a leitura falha', () => Promise.reject(new Error('fetch failed'))],
        ['a leitura aponta outra referência', () => ({ external_reference: 'outra' })],
        [
          'a leitura já não está pendente',
          () => ({ status: 'in_review', status_detail: 'in_review' }),
        ],
      ])('%s → conferindo, nada cancelado', async (_, change) => {
        const { cart, tx, reference } = await unseenPix()
        vi.mocked(Order.prototype.get).mockImplementation((async ({ id }: { id: string }) => {
          mpReads.push(String(id))
          const changed = await change()
          return asOrder(String(id), {
            total_amount: '118.50',
            external_reference: reference,
            ...changed,
          })
        }) as never)
        watchLogs()
        expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
        expect(mpReads).toHaveLength(1)
        expect((await stored(tx.id)).status).toBe('pending')
      })
    })

    test('a busca acha o cartão ainda em análise → conferindo', async () => {
      const { cart } = await newCart()
      const { reference } = await attempt(cart, {
        method: 'master',
        answered: false,
        minutesAgo: 5,
      })
      mpSearch = () => [
        {
          id: nextPaymentId(),
          method: 'master',
          status: 'in_review',
          status_detail: 'in_review',
          external_reference: reference,
        },
      ]
      expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    })

    test('a busca falhou → conferindo, a tentativa segue aberta', async () => {
      const { cart } = await newCart()
      const { tx } = await attempt(cart, { method: 'master', answered: false, minutesAgo: 5 })
      vi.mocked(Order.prototype.search).mockRejectedValue(new Error('fetch failed'))
      watchLogs()
      expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
      expect((await stored(tx.id)).status).toBe('pending')
    })
  })

  test('no MP, no máximo 1 leitura a cada 10 s por carrinho: na vez de outra, conferindo pelo banco', async () => {
    expect(LIMITS.previousRead).toEqual({ points: 1, duration: 10 })
    const { cart } = await newCart()
    const { reference, paymentId } = await attempt(cart, { method: 'master', minutesAgo: 5 })
    mpOrder = () => ({
      method: 'master',
      status: 'in_review',
      status_detail: 'in_review',
      total_amount: '118.50',
      external_reference: reference,
    })
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    expect(mpReads).toEqual([paymentId])
    // Outro carrinho tem a vez dele.
    const other = await newCart()
    const second = await attempt(other.cart, { method: 'master', minutesAgo: 5 })
    await post({ cartID: other.cart.id })
    expect(mpReads).toEqual([paymentId, second.paymentId])
    // Passada a janela (a linha do contador some), lê de novo.
    await forgetPreviousRead(cart.id)
    await post({ cartID: cart.id })
    expect(mpReads).toEqual([paymentId, second.paymentId, paymentId])
  })

  test('na vez de outra leitura, nem as tentativas são lidas no banco: a janela vem antes', async () => {
    const { cart } = await newCart()
    await attempt(cart, { method: 'master', minutesAgo: 5 })
    mpOrder = () => ({ method: 'master', status: 'in_review', status_detail: 'in_review' })
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    const find = vi.spyOn(payload, 'find')
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    expect(find.mock.calls.filter(([args]) => args.collection === 'transactions')).toEqual([])
  })
})

describe('a leitura das encerradas, reaproveitada por 5 min (P-1733)', () => {
  /** Uma encerrada há pouco, com o que o MP diz dela agora. */
  async function closedAttempt(cart: Cart, mp: MpOrder) {
    const a = await attempt(cart, { minutesAgo: 5 })
    await payload.update({ collection: 'transactions', id: a.tx.id, data: { status: 'cancelled' } })
    const others = mpOrder
    mpOrder = (id) =>
      id === a.paymentId
        ? { total_amount: '118.50', external_reference: a.reference, ...mp }
        : others(id)
    return a
  }
  const CANCELLED = { status: 'canceled', status_detail: 'canceled' }

  test('a que não cobra (cancelada no MP): lida uma vez e reaproveitada; passados 5 min, lida de novo', async () => {
    const { cart } = await newCart()
    const { paymentId } = await closedAttempt(cart, CANCELLED)
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'livre' })
    await forgetPreviousRead(cart.id)
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'livre' })
    expect(mpReads).toEqual([paymentId])
    const realNow = Date.now.bind(Date)
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 5 * 60_000 + 1_000)
    await forgetPreviousRead(cart.id)
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'livre' })
    expect(mpReads).toEqual([paymentId, paymentId])
  })

  test('a que ainda pode cobrar (em análise no MP): lida de novo a cada vez', async () => {
    const { cart } = await newCart()
    const { paymentId } = await closedAttempt(cart, {
      status: 'in_review',
      status_detail: 'in_review',
    })
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    await forgetPreviousRead(cart.id)
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    expect(mpReads).toEqual([paymentId, paymentId])
  })

  test('a leitura que falhou não é guardada: na vez seguinte, lida de novo', async () => {
    const { cart } = await newCart()
    const { paymentId } = await closedAttempt(cart, CANCELLED)
    vi.mocked(Order.prototype.get).mockRejectedValueOnce(new Error('fetch failed'))
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'conferindo' })
    await forgetPreviousRead(cart.id)
    expect(await (await post({ cartID: cart.id })).json()).toEqual({ estado: 'livre' })
    expect(mpReads).toEqual([paymentId])
  })
})

describe('POST /checkout/anterior: acesso', () => {
  test.each<[string, Record<string, string>]>([
    ['outro site', { 'Sec-Fetch-Site': 'cross-site' }],
    ['outro subdomínio', { 'Sec-Fetch-Site': 'same-site' }],
    ['outra origem, sem Sec-Fetch-Site (navegador antigo)', { Origin: 'https://golpe.example' }],
  ])('pedido de %s → 403, sem ler o MP nem gravar', async (_, from) => {
    const { cart } = await newCart()
    const { tx, reference } = await attempt(cart, { minutesAgo: 5 })
    mpOrder = () => ({
      status: 'processed',
      status_detail: 'accredited',
      total_amount: '118.50',
      external_reference: reference,
    })
    const res = await post({ cartID: cart.id }, { Authorization: `JWT ${ownerToken}`, ...from })
    expect(res.status).toBe(403)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(mpReads).toEqual([])
    expect((await stored(tx.id)).status).toBe('pending')
  })

  test('a própria loja, com a Origin dela → responde', async () => {
    const { cart } = await newCart()
    const res = await post(
      { cartID: cart.id },
      {
        Authorization: `JWT ${ownerToken}`,
        'Sec-Fetch-Site': 'same-origin',
        Origin: payload.config.serverURL,
      },
    )
    expect(await res.json()).toEqual({ estado: 'livre' })
  })

  test('carrinho de convidado (mesmo com o segredo), de outra conta → 404; sem login → 401, sem ler o MP', async () => {
    const guest = await newCart(null)
    expect(guest.secret).toBeTruthy()
    const mine = await newCart()
    await attempt(mine.cart, { method: 'master', minutesAgo: 5 })
    const cases: [unknown, Record<string, string>, number][] = [
      [
        { cartID: guest.cart.id, secret: guest.secret },
        { Authorization: `JWT ${ownerToken}` },
        404,
      ],
      [{ cartID: guest.cart.id, secret: guest.secret }, {}, 401],
      [{ cartID: mine.cart.id }, { Authorization: `JWT ${otherToken}` }, 404],
      [{ cartID: mine.cart.id }, {}, 401],
    ]
    for (const [body, headers, status] of cases) {
      const res = await post(body, headers)
      expect(res.status).toBe(status)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
    }
    expect(mpReads).toEqual([])
  })

  test.each([
    ['sem cartID', {}],
    ['cartID em texto', { cartID: '1' }],
    ['cartID zero', { cartID: 0 }],
    ['corpo que não é JSON', 'x'],
  ])('%s → 400, sem cache', async (_, body) => {
    const res = await post(body)
    expect(res.status).toBe(400)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })

  test('banco fora → 503 sem cache, e no log só o id do carrinho e o nome do erro', async () => {
    const { cart } = await newCart()
    const logs = watchLogs()
    // Só a leitura do carrinho falha (o login lê a conta antes).
    const findOne = payload.db.findOne.bind(payload.db)
    vi.spyOn(payload.db, 'findOne').mockImplementation(((args: { collection: string }) =>
      args.collection === 'carts'
        ? Promise.reject(
            Object.assign(new Error(`falhou para ${owner.email}`), { code: 'ECONNRESET' }),
          )
        : findOne(args as never)) as never)
    const res = await post({ cartID: cart.id })
    expect(res.status).toBe(503)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(logs()).toContain(`"cartID":${cart.id}`)
    expect(logs()).not.toContain(owner.email)
  })
})
