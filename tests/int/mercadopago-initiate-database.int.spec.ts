// @vitest-environment node
import type { PostgresAdapter } from '@payloadcms/db-postgres'
import { createLocalReq } from 'payload'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import type { PaymentResponse } from '@/payments/mercadopago/client'
import { updatePending } from '@/payments/mercadopago/settle'
import type { Transaction } from '@/payload-types'

import {
  age,
  APPROVED,
  attemptsQuery,
  CARD,
  CPF,
  databaseError,
  GENERATING,
  initiate,
  initiateOn,
  type Knobs,
  payload,
  PIX,
  PIX_PENDING,
  productID,
  PURCHASED,
  recentPix,
  REFUSED_UNCONFIRMED,
  setupInitiateTests,
  staleAttempt,
} from '../helpers/mercadopagoInitiate'

vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: vi.fn() }))

/**
 * O banco falha enquanto o "Pagar" resolve a tentativa anterior: a resposta é "estamos conferindo"
 * (503 `conferindo_anterior`), nunca "tente de novo", nada é cobrado e o log leva o id da tentativa.
 */

let calls: Knobs['calls']
let events: Knobs['events']
let fail: Knobs['fail']
let getPaid: Knobs['getPaid']
let search: Knobs['search']
let cancelPaid: Knobs['cancelPaid']
setupInitiateTests({
  calls: [() => calls, (v) => (calls = v)],
  events: [() => events, (v) => (events = v)],
  fail: [() => fail, (v) => (fail = v)],
  getPaid: [() => getPaid, (v) => (getPaid = v)],
  search: [() => search, (v) => (search = v)],
  cancelPaid: [() => cancelPaid, (v) => (cancelPaid = v)],
})
beforeEach(async () => {
  // Um teste daqui compra: o estoque volta, para os outros.
  await payload.db.updateOne({
    collection: 'products',
    where: { id: { equals: productID } },
    data: { inventory: 50 },
  })
})

type Find = typeof payload.find
type FindArgs = Parameters<Find>[0]
type UpdateArgs = Parameters<PostgresAdapter['updateOne']>[0]

const DOWN = '57P01'
/** A leitura (`payload.find`) que `matches` aponta falha; as outras passam. */
function findFails(matches: (args: FindArgs) => boolean) {
  const find = payload.find.bind(payload)
  vi.spyOn(payload, 'find').mockImplementation((async (args: FindArgs) => {
    if (matches(args)) throw databaseError(DOWN)
    return find(args)
  }) as Find)
}
/** A gravação da tentativa com esse status falha; as outras passam. */
function writeFails(status: Transaction['status']) {
  const updateOne = payload.db.updateOne.bind(payload.db)
  vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args: UpdateArgs) => {
    if (args.collection === 'transactions' && (args.data as Partial<Transaction>).status === status)
      throw databaseError(DOWN)
    return updateOne(args)
  })
}
/** A releitura do carrinho, fora da transação, depois da compra: falha. */
/**
 * A releitura do carrinho depois de uma tentativa anterior virar pedido (`purchasedOrChanged`): só o
 * id, fora da trava da criação (sem transação). A da conta (`cartOfUser`) e a do valor
 * (`cartCharge`) filtram de outro jeito; a da trava vai na transação dela.
 */
const isCartReread = (args: { collection: string; where?: unknown; req?: unknown }) =>
  args.collection === 'carts' &&
  !(args.req as { transactionID?: unknown } | undefined)?.transactionID &&
  JSON.stringify(args.where) ===
    JSON.stringify({ id: { equals: (args.where as { id?: { equals?: unknown } })?.id?.equals } })
function cartRereadFails() {
  const findOne = payload.db.findOne.bind(payload.db)
  vi.spyOn(payload.db, 'findOne').mockImplementation((async (
    args: Parameters<typeof findOne>[0],
  ) => {
    if (isCartReread(args)) throw databaseError(DOWN)
    return findOne(args)
  }) as typeof payload.db.findOne)
}
const byPaymentId = (paymentId: string) => (args: FindArgs) =>
  args.collection === 'transactions' && JSON.stringify(args.where ?? {}).includes(paymentId)

/** O "Pagar" de novo: 503 "estamos conferindo", nada cobrado, e a falha no log, só com o id. */
async function expectUnconfirmed(
  cart: Parameters<typeof initiateOn>[0],
  old: Pick<Transaction, 'id'>,
  paymentData: unknown = CARD,
) {
  const before = calls.length
  const logError = vi.spyOn(payload.logger, 'error')
  const { result, txs } = await initiateOn(cart, paymentData)
  const logged = logError.mock.calls.map(([entry]) => entry)
  vi.restoreAllMocks()
  expect(result).toEqual(REFUSED_UNCONFIRMED)
  expect(calls).toHaveLength(before)
  expect(logged).toContainEqual({
    msg: 'Falha ao conferir a tentativa anterior',
    transactionID: old.id,
    errorName: 'Error',
    code: DOWN,
  })
  expect(logged).not.toContainEqual(
    expect.objectContaining({ msg: 'Falha ao criar pagamento no Mercado Pago' }),
  )
  return txs
}

/** Outro Pix do mesmo carrinho com o QR mostrado, com id próprio no MP. */
const sibling = (
  { customer, amount, currency, cart, items, paymentMethod }: Transaction,
  status: Transaction['status'],
) =>
  payload.create({
    collection: 'transactions',
    data: {
      customer,
      amount,
      currency,
      cart,
      paymentMethod,
      status,
      items: items?.map(({ id: _id, ...item }) => item),
      mercadopago: {
        reference: crypto.randomUUID(),
        paymentId: `${Date.now()}77`,
        paymentMethodId: 'pix',
      },
    } as never,
  })
/** O MP responde por tentativa: cada uma com a referência dela e a situação dada. */
function answers(...list: [Transaction, Partial<PaymentResponse>][]) {
  getPaid = async (id) => {
    const [tx, mp] = list.find(([t]) => t.mercadopago!.paymentId === id)!
    return {
      id,
      transaction_amount: tx.amount! / 100,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
      payment_method_id: 'pix',
      ...mp,
    }
  }
}
const reload = (id: number) => payload.findByID({ collection: 'transactions', id, depth: 0 })

/** O MP não respondeu à criação, há 3 min (ou `minutesAgo`): a tentativa fica pendente, sem o id do pagamento. */
async function unanswered(minutesAgo = 3, paymentData: unknown = PIX) {
  fail = new Error('fetch failed')
  const { cart, txs } = await initiate(paymentData)
  fail = null
  await age(txs[0]!.id, minutesAgo)
  return { cart, old: txs[0]! }
}

describe('sem conferir a tentativa', () => {
  test('ao listar as tentativas do carrinho → 503, com o carrinho no log', async () => {
    const { cart } = await recentPix(PIX_PENDING)
    findFails(attemptsQuery)
    events = []
    const logError = vi.spyOn(payload.logger, 'error')
    const { result } = await initiateOn(cart, CARD)
    const logged = logError.mock.calls.map(([entry]) => entry)
    vi.restoreAllMocks()
    expect(result).toEqual(REFUSED_UNCONFIRMED)
    expect(events).toEqual([])
    expect(logged).toEqual([
      {
        msg: 'Falha ao listar as tentativas anteriores do carrinho',
        cartID: cart.id,
        errorName: 'Error',
        code: DOWN,
      },
    ])
  })

  // Só o `createAttempt` olha a tentativa de menos de 2 min: o cartão dela pode ter cobrado.
  test.each([
    ['cartão sem resposta há menos de 2 min', 'pending'],
    ['tentativa sendo liquidada', 'processing'],
  ] as const)('ao criar a nova, com %s → 503', async (_, status) => {
    const { cart, old } = await unanswered(0.5, CARD)
    if (status !== 'pending') {
      await payload.update({ collection: 'transactions', id: old.id, data: { status } })
    }
    let lists = 0
    findFails((args) => attemptsQuery(args) && ++lists === 2)
    await expectUnconfirmed(cart, old)
    expect(lists).toBe(2)
  })

  // O aviso do MP pode tê-la liquidado entre a lista e a leitura: quem recusaria é o `createAttempt`.
  test('ao criar a nova, com a anterior já conferida → 503', async () => {
    const { cart, old } = await recentPix({ status: 'cancelled', status_detail: 'by_collector' })
    let lists = 0
    findFails((args) => attemptsQuery(args) && ++lists === 2)
    await expectUnconfirmed(cart, old)
    expect(lists).toBe(2)
  })

  test('ao criar a 1ª tentativa do carrinho → 502 "tente de novo": não há nada a conferir', async () => {
    let lists = 0
    findFails((args) => attemptsQuery(args) && ++lists === 2)
    const { result } = await initiate(CARD)
    vi.restoreAllMocks()
    expect(lists).toBe(2)
    expect(result).toMatchObject({ error: true, status: 502 })
    expect(calls).toHaveLength(0)
  })
})

/** O banco não abre a próxima transação; as seguintes abrem. */
const beginFailsOnce = () =>
  vi.spyOn(payload.db, 'beginTransaction').mockRejectedValueOnce(databaseError(DOWN))

describe('ao abrir a transação de uma leitura → a outra, paga, ainda vira pedido (409)', () => {
  test('a tentativa cancelada no Mercado Pago', async () => {
    const { cart, old } = await recentPix(PIX_PENDING)
    const paid = await reload(old.id)
    const closed = await sibling(paid, 'pending')
    answers([paid, APPROVED], [closed, { status: 'cancelled', status_detail: 'by_collector' }])
    beginFailsOnce()
    const logError = vi.spyOn(payload.logger, 'error')
    const { result } = await initiateOn(cart, CARD)
    const logged = logError.mock.calls.map(([entry]) => entry)
    vi.restoreAllMocks()
    // A que falhou foi lida antes da paga: é a ordem que prende o `req`.
    expect(logged).toContainEqual(expect.objectContaining({ transactionID: closed.id }))
    expect(result).toEqual({
      error: true,
      status: 409,
      message: PURCHASED,
      details: { reference: expect.any(String) },
    })
    expect((await reload(paid.id)).status).toBe('succeeded')
  })

  test.each([
    ['aprovada', APPROVED],
    ['estornada', { status: 'refunded', status_detail: 'refunded' }],
  ])('a tentativa %s', async (_name, mp) => {
    const { cart, old } = await recentPix(PIX_PENDING)
    const paid = await reload(old.id)
    const broken = await sibling(paid, 'pending')
    answers([paid, APPROVED], [broken, mp])
    beginFailsOnce()
    const logError = vi.spyOn(payload.logger, 'error')
    const { result } = await initiateOn(cart, CARD)
    const logged = logError.mock.calls.map(([entry]) => entry)
    vi.restoreAllMocks()
    expect(logged).toContainEqual(expect.objectContaining({ transactionID: broken.id }))
    expect(result).toEqual({
      error: true,
      status: 409,
      message: PURCHASED,
      details: { reference: expect.any(String) },
    })
    expect((await reload(paid.id)).status).toBe('succeeded')
  })

  test('dois aprovados achados pela busca, e o 1º falha', async () => {
    const { cart, old } = await unanswered()
    const ids = [`${Date.now()}33`, `${Date.now()}34`]
    search = async () => ids.map((id) => ({ id, status: 'approved', payment_method_id: 'pix' }))
    getPaid = async (id) => ({
      id,
      transaction_amount: old.amount! / 100,
      currency_id: 'BRL',
      external_reference: old.mercadopago!.reference!,
      payment_method_id: 'pix',
      ...APPROVED,
    })
    beginFailsOnce()
    const { result } = await initiateOn(cart, CARD)
    vi.restoreAllMocks()
    expect(result).toEqual({
      error: true,
      status: 409,
      message: PURCHASED,
      details: { reference: expect.any(String) },
    })
    expect((await reload(old.id)).mercadopago?.paymentId).toBe(ids[1])
  })

  test('a com dinheiro sem pedido, reembolsada', async () => {
    const { cart, old } = await recentPix(PIX_PENDING)
    const paid = await reload(old.id)
    const held = await sibling(paid, 'expired')
    await payload.update({
      collection: 'transactions',
      id: held.id,
      data: { paymentIssue: 'aprovado sem pedido' },
    })
    answers([paid, APPROVED], [held, { status: 'refunded', status_detail: 'refunded' }])
    beginFailsOnce()
    const { result } = await initiateOn(cart, CARD)
    vi.restoreAllMocks()
    expect(result).toEqual({
      error: true,
      status: 409,
      message: PURCHASED,
      details: { reference: expect.any(String) },
    })
    expect((await reload(paid.id)).status).toBe('succeeded')
  })
})

describe('ao aplicar a leitura do Mercado Pago', () => {
  test.each([
    ['aprovada', APPROVED],
    ['pendente', PIX_PENDING],
  ])('tentativa aberta, %s lá → 503, sem cancelar nada', async (_, mp) => {
    const { cart, old, paymentId } = await recentPix(mp)
    findFails(byPaymentId(paymentId))
    events = []
    await expectUnconfirmed(cart, old)
    expect(events).toEqual([`get:${paymentId}`])
    expect((await reload(old.id)).status).toBe('pending')
  })

  test('uma falha e outra tentativa vira pedido → 409 "já comprado", com a falha no log', async () => {
    const { cart, old } = await recentPix(PIX_PENDING)
    const broken = await reload(old.id)
    const paid = await sibling(broken, 'pending')
    answers([broken, PIX_PENDING], [paid, APPROVED])
    findFails(byPaymentId(broken.mercadopago!.paymentId!))
    const logError = vi.spyOn(payload.logger, 'error')
    const { result } = await initiateOn(cart, CARD)
    const logged = logError.mock.calls.map(([entry]) => entry)
    vi.restoreAllMocks()
    expect(result).toEqual({
      error: true,
      status: 409,
      message: PURCHASED,
      details: { reference: expect.any(String) },
    })
    expect((await reload(paid.id)).status).toBe('succeeded')
    expect(logged).toContainEqual(expect.objectContaining({ transactionID: old.id, code: DOWN }))
  })

  test('tentativa encerrada há pouco → 503, e a outra encerrada, aprovada lá, ainda ganha a marca', async () => {
    const { cart, old } = await recentPix(PIX_PENDING)
    const broken = await payload.update({
      collection: 'transactions',
      id: old.id,
      data: { status: 'expired' },
      depth: 0,
    })
    const late = await sibling(broken, 'expired')
    answers([broken, APPROVED], [late, APPROVED])
    findFails(byPaymentId(broken.mercadopago!.paymentId!))
    await expectUnconfirmed(cart, old)
    expect((await reload(late.id)).paymentIssue).toBe('aprovado sem pedido')
  })

  test('ao ler no histórico a última situação da encerrada → 503', async () => {
    const { cart, old } = await recentPix(GENERATING)
    await updatePending(await createLocalReq({}, payload), old.id, { status: 'expired' }, 'pending')
    findFails((args) => args.collection === 'paymentEvents')
    await expectUnconfirmed(cart, old)
  })
})

describe('ao gravar o que foi cancelado no Mercado Pago', () => {
  test('o Pix pendente', async () => {
    const { cart, old, paymentId } = await recentPix(PIX_PENDING)
    writeFails('cancelled')
    events = []
    await expectUnconfirmed(cart, old)
    expect(events).toEqual([`get:${paymentId}`, `cancel:${paymentId}`])
  })

  test('o desafio do 3DS', async () => {
    const challenge = { ...CARD.payment, token: 'tok_challenge' }
    const { cart, old, paymentId } = await staleAttempt(
      { payment: challenge, payer: { cpf: CPF } },
      'master',
      { status: 'pending', status_detail: 'pending_challenge' },
      0,
    )
    const read = getPaid
    cancelPaid = async () => ({
      ...(await read(paymentId)),
      status: 'cancelled',
      status_detail: 'canceled',
    })
    writeFails('cancelled')
    await expectUnconfirmed(cart, old, PIX)
  })

  test('o Pix que só a busca achou', async () => {
    const { cart, old } = await unanswered()
    const id = `${Date.now()}66`
    search = async () => [{ id, status: 'pending', payment_method_id: 'pix' }]
    const read = (status: string) => ({
      id,
      status,
      transaction_amount: old.amount! / 100,
      currency_id: 'BRL',
      external_reference: old.mercadopago!.reference!,
      payment_method_id: 'pix',
    })
    getPaid = async () => read('pending')
    cancelPaid = async () => read('cancelled')
    writeFails('cancelled')
    await expectUnconfirmed(cart, old)
  })
})

test.each([
  ['a busca vazia', []],
  ['só recusados na busca', [{ status: 'rejected' }]],
])('ao fechar a tentativa sem cobrança (%s) → 503', async (_, found) => {
  const { cart, old } = await unanswered()
  search = async () => found
  writeFails('failed')
  await expectUnconfirmed(cart, old)
  expect((await reload(old.id)).status).toBe('pending')
})

describe('ao reler o carrinho que a tentativa anterior acabou de comprar → 503, e o pedido fica', () => {
  test('aprovada na leitura', async () => {
    const { cart, old } = await recentPix(APPROVED)
    cartRereadFails()
    await expectUnconfirmed(cart, old)
    expect((await reload(old.id)).status).toBe('succeeded')
  })

  test('aprovada no instante do cancelamento', async () => {
    const { cart, old, paymentId } = await recentPix(PIX_PENDING)
    const read = getPaid
    cancelPaid = async () => ({ ...(await read(paymentId)), ...APPROVED })
    cartRereadFails()
    await expectUnconfirmed(cart, old)
    expect((await reload(old.id)).status).toBe('succeeded')
  })

  test('achada pela busca', async () => {
    const { cart, old } = await unanswered()
    const id = `${Date.now()}55`
    search = async () => [{ id, status: 'approved', payment_method_id: 'pix' }]
    getPaid = async () => ({
      id,
      transaction_amount: old.amount! / 100,
      currency_id: 'BRL',
      external_reference: old.mercadopago!.reference!,
      payment_method_id: 'pix',
      ...APPROVED,
    })
    cartRereadFails()
    await expectUnconfirmed(cart, old)
    expect((await reload(old.id)).status).toBe('succeeded')
  })
})

test('a recusa já decidida passa: a 1ª releitura ainda vê o carrinho aberto → 409 "já comprado", não 503', async () => {
  const { cart } = await recentPix(APPROVED)
  const findOne = payload.db.findOne.bind(payload.db)
  let stale = false
  vi.spyOn(payload.db, 'findOne').mockImplementation((async (
    args: Parameters<typeof findOne>[0],
  ) => {
    const found = await findOne(args)
    if (!isCartReread(args) || stale) return found
    stale = true
    return { ...found, purchasedAt: null }
  }) as typeof payload.db.findOne)
  const { result } = await initiateOn(cart, CARD)
  vi.restoreAllMocks()
  expect(stale).toBe(true)
  expect(result).toEqual({
    error: true,
    status: 409,
    message: PURCHASED,
    details: { reference: expect.any(String) },
  })
})
