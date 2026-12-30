import { createLocalReq } from 'payload'
import { describe, expect, test, vi } from 'vitest'

import { ATTEMPT_ISSUES, DOUBLE_PAYMENT } from '@/lib/orderIssue'
import type { PaymentResponse } from '@/payments/mercadopago/client'
import { settlePayment } from '@/payments/mercadopago/settle'

import {
  age,
  APPROVED,
  attemptsQuery,
  buyer,
  CARD,
  CONFIRMING,
  databaseError,
  failPaymentWrite,
  GENERATING,
  IN_PROGRESS,
  initiate,
  initiateOn,
  type Knobs,
  payload,
  PIX,
  productID,
  PURCHASED,
  recentPix,
  REFUSED_UNCONFIRMED,
  refusedConfirming,
  refusedGenerating,
  refusedInProgress,
  RUN,
  searched,
  searchedAt,
  setupInitiateTests,
  staleAttempt,
  stalePix,
} from '../helpers/mercadopagoInitiate'
import { clearPaymentJobs, queuedOwnerAlerts } from '../helpers/paymentQueue'

/** O "adiantar a fila" depois da resposta (o `after` do Next), espiado. */
const kick = vi.hoisted(() => vi.fn())
vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: kick }))

// O MP falso e as dependências do checkout que os testes daqui leem e trocam: cada
// variável fica ligada ao falso (`setupInitiateTests`, o preparo comum dos arquivos).
let calls: Knobs['calls']
let fail: Knobs['fail']
let search: Knobs['search']
let gotten: Knobs['gotten']
let getPaid: Knobs['getPaid']
let cancelPaid: Knobs['cancelPaid']
let events: Knobs['events']
setupInitiateTests({
  calls: [() => calls, (value) => (calls = value)],
  fail: [() => fail, (value) => (fail = value)],
  search: [() => search, (value) => (search = value)],
  gotten: [() => gotten, (value) => (gotten = value)],
  getPaid: [() => getPaid, (value) => (getPaid = value)],
  cancelPaid: [() => cancelPaid, (value) => (cancelPaid = value)],
  events: [() => events, (value) => (events = value)],
})

/** 1ª tentativa (Pix, salvo outro pedido) em que o MP não respondeu: transação `pending` sem `paymentId`. */
let unseenSeq = 0

type Read = Record<string, unknown>

async function unansweredAttempt(minutesAgo: number, paymentData: unknown = PIX) {
  fail = new Error('fetch failed')
  const first = await initiate(paymentData)
  fail = null
  const old = first.txs[0]!
  expect(old.status).toBe('pending')
  expect(old.mercadopago?.paymentId ?? null).toBeNull()
  await age(old.id, minutesAgo)
  return { cart: first.cart, old }
}

describe('nova tentativa no mesmo carrinho: sem cobrança em dobro', () => {
  test('(a) MP não respondeu à 1ª tentativa e, 2 min depois, a busca mostra o pagamento aprovado → lê o pagamento, cria o pedido agora, 409 "já comprado", MP cobrado uma vez só', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old } = await unansweredAttempt(3)
    const paymentId = String(Date.now())
    search = async () => [{ id: paymentId, status: 'approved', payment_method_id: 'pix' }]
    // Liquida só pelo pagamento lido (getPayment), nunca pelo resultado da busca.
    getPaid = async () => ({
      id: paymentId,
      status: 'approved',
      status_detail: 'accredited',
      transaction_amount: old.amount! / 100,
      currency_id: 'BRL',
      external_reference: old.mercadopago!.reference!,
      payment_method_id: 'pix',
    })
    try {
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(calls).toHaveLength(1) // só a 1ª tentativa chegou ao MP
      expect(searched).toEqual([old.mercadopago!.reference])
      // A busca olha em volta da data da tentativa (3 min atrás), não de agora.
      expect(searchedAt).toEqual([
        (await payload.findByID({ collection: 'transactions', id: old.id, depth: 0 })).createdAt,
      ])
      expect(gotten).toEqual([paymentId])
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
      expect(txs[0]!.mercadopago?.paymentId).toBe(paymentId)
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: old.id } },
      })
      expect(orders.totalDocs).toBe(1)
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  test('tentativa sem resposta há mais de 2 min e a busca acha o Pix dela sendo gerado (sem código ainda) → 409 `pix_gerando`, nada cancelado nem criado (P-1106)', async () => {
    const { cart, old } = await unansweredAttempt(3)
    search = async () => [{ id: String(Date.now()), payment_method_id: 'pix', ...GENERATING }]
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual(refusedGenerating(old.mercadopago!.reference!))
    expect(gotten).toEqual([])
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })

  test('tentativa sem resposta e a busca acha um Pix sendo gerado e um cartão em análise → 409 "sendo confirmado"', async () => {
    const { cart, old } = await unansweredAttempt(3)
    search = async () => [
      { id: String(Date.now()), payment_method_id: 'pix', ...GENERATING },
      {
        id: String(Date.now() + 1),
        status: 'in_process',
        status_detail: 'pending_review_manual',
        payment_method_id: 'master',
      },
    ]
    const { result } = await initiateOn(cart, CARD)
    expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
  })

  /**
   * Tentativa sem resposta há 3 min cuja busca acha 2 pagamentos aprovados; o MP falso
   * responde por cada um com `read` (o padrão: aprovado, com o valor e a referência dela).
   */
  async function twoApprovedFound() {
    const { cart, old } = await unansweredAttempt(3)
    const [first, second] = [String(Date.now()), String(Date.now() + 1)]
    search = async () => [first, second].map((id) => ({ id, status: 'approved' }))
    const approved = (id: string): Partial<PaymentResponse> => ({
      id,
      status: 'approved',
      status_detail: 'accredited',
      transaction_amount: old.amount! / 100,
      currency_id: 'BRL',
      external_reference: old.mercadopago!.reference!,
      payment_method_id: 'pix',
    })
    const ordersOf = async () =>
      (
        await payload.find({
          collection: 'orders',
          depth: 0,
          where: { transactions: { equals: old.id } },
        })
      ).totalDocs
    return { cart, old, first, second, approved, ordersOf }
  }
  const READ_FAILED = Object.assign(new Error('fetch failed: cliente@exemplo.com.br'), {
    cause: { code: 'ECONNRESET' },
  })
  const APPLY_FAILED_LOG = 'Falha ao aplicar o pagamento aprovado achado pela referência'

  test.each([
    ['o 1º vira pedido e a leitura do 2º falha', 'second'],
    ['a leitura do 1º falha e o 2º vira pedido', 'first'],
  ] as const)(
    'a busca acha 2 aprovados, %s → 409 "já comprado" (o pedido existe), a falha vai ao log só com ids, nome e código do erro',
    async (_, broken) => {
      const inventory = (await payload.findByID({ collection: 'products', id: productID }))
        .inventory
      const found = await twoApprovedFound()
      const { cart, old, approved, ordersOf } = found
      getPaid = async (id) => {
        if (id === found[broken]) throw READ_FAILED
        return approved(id)
      }
      const logError = vi.spyOn(payload.logger, 'error')
      try {
        const { result, txs } = await initiateOn(cart, PIX)
        expect(result).toEqual({
          error: true,
          status: 409,
          message: PURCHASED,
          details: { reference: expect.any(String) },
        })
        expect(gotten).toEqual([found.first, found.second])
        expect(calls).toHaveLength(1) // só a 1ª tentativa chegou ao MP
        expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
        expect(await ordersOf()).toBe(1)
        expect(logError.mock.calls.map(([entry]) => entry)).toEqual([
          {
            msg: APPLY_FAILED_LOG,
            transactionID: old.id,
            paymentId: found[broken],
            errorName: 'Error',
            code: 'ECONNRESET',
          },
        ])
      } finally {
        await payload.update({ collection: 'products', id: productID, data: { inventory } })
      }
    },
  )

  test('a busca acha 2 aprovados, o 1º vira pedido e aplicar o 2º falha (banco) → 409 "já comprado"', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old, first, second, approved, ordersOf } = await twoApprovedFound()
    getPaid = async (id) => approved(id)
    // O 2º pagamento não acha tentativa livre pelo `paymentId`: a consulta dele falha.
    const find = payload.find.bind(payload)
    vi.spyOn(payload, 'find').mockImplementation(async (args) => {
      if (JSON.stringify(args.where).includes(second)) throw databaseError('57P01')
      return find(args as never) as never
    })
    const logError = vi.spyOn(payload.logger, 'error')
    try {
      const { result } = await initiateOn(cart, PIX)
      expect(result).toEqual({
        error: true,
        status: 409,
        message: PURCHASED,
        details: { reference: expect.any(String) },
      })
      expect(gotten).toEqual([first, second])
      expect(calls).toHaveLength(1)
      expect(await ordersOf()).toBe(1)
      expect(logError.mock.calls.map(([entry]) => entry)).toEqual([
        {
          msg: APPLY_FAILED_LOG,
          transactionID: old.id,
          paymentId: second,
          errorName: 'Error',
          code: '57P01',
        },
      ])
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  test('a busca acha 2 aprovados e as 2 leituras falham → 503, as 2 falhas no log, nenhum pedido, nada criado: a antiga continua pending', async () => {
    const { cart, old, first, second, ordersOf } = await twoApprovedFound()
    getPaid = async () => {
      throw READ_FAILED
    }
    const logError = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toEqual(REFUSED_UNCONFIRMED)
    expect(gotten).toEqual([first, second])
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
    expect(await ordersOf()).toBe(0)
    expect(logError.mock.calls.map(([entry]) => entry)).toEqual(
      [first, second].map((paymentId) => ({
        msg: APPLY_FAILED_LOG,
        transactionID: old.id,
        paymentId,
        errorName: 'Error',
        code: 'ECONNRESET',
      })),
    )
  })

  test.each([
    ['busca vazia', []],
    ['só pagamentos recusados ou cancelados', [{ status: 'rejected' }, { status: 'cancelled' }]],
    // Estornado ou contestado e devolvido: o dinheiro voltou ao cliente.
    ['só pagamentos estornados', [{ status: 'refunded' }, { status: 'charged_back' }]],
  ])(
    '(b) tentativa antiga sem resposta e %s → a antiga fecha como failed e a nova é criada',
    async (_, found) => {
      const { cart, old } = await unansweredAttempt(3)
      search = async () => found
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toMatchObject({ status: 'pending' })
      expect(result).not.toHaveProperty('error')
      expect(calls).toHaveLength(2)
      const fresh = txs.find((t) => t.id !== old.id)!
      expect(fresh.status).toBe('pending')
      expect(txs.find((t) => t.id === old.id)!.status).toBe('failed')
    },
  )

  // Pix pendente que o cliente nunca viu (a resposta da criação se perdeu): cancelado no MP
  // antes de fechar a tentativa (P-1127). Ninguém tem o QR dele, mas ele não fica aberto lá.
  describe('(b) tentativa antiga sem resposta e um Pix pendente na busca', () => {
    const NETWORK = () => Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' })
    /**
     * A tentativa sem resposta, a busca que acha um Pix pendente dela e a leitura do MP, que
     * começa pendente; `now(...)` muda o que as próximas leituras devolvem (um `Error`: falha).
     */
    const unseenPix = async () => {
      const { cart, old } = await unansweredAttempt(3)
      const paymentId = `${RUN}u${++unseenSeq}`
      search = async () => [{ id: paymentId, status: 'pending', payment_method_id: 'pix' }]
      const read = (status: string, detail: string) => ({
        id: paymentId,
        status,
        status_detail: detail,
        transaction_amount: old.amount! / 100,
        currency_id: 'BRL',
        external_reference: old.mercadopago!.reference!,
        payment_method_id: 'pix',
      })
      let state: object | Error = read('pending', 'pending_waiting_transfer')
      getPaid = async () => {
        if (state instanceof Error) throw state
        return state
      }
      const now = (next: object | Error) => (state = next)
      return { cart, old, paymentId, read, now }
    }

    test('lido e cancelado no MP: a antiga fecha cancelada com o id dele, e a nova é criada', async () => {
      const { cart, old, paymentId, read } = await unseenPix()
      cancelPaid = async () => read('cancelled', 'by_collector')
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toMatchObject({ status: 'pending' })
      expect(events.filter((e) => !e.startsWith('create:'))).toEqual([
        `get:${paymentId}`,
        `cancel:${paymentId}`,
      ])
      expect(calls).toHaveLength(2)
      expect(txs.find((t) => t.id === old.id)).toMatchObject({
        status: 'cancelled',
        mercadopago: { paymentId },
      })
    })

    test('o cancelamento falha e a nova leitura também: alerta no log, a antiga fecha como failed e a nova é criada', async () => {
      const { cart, old, paymentId, now } = await unseenPix()
      cancelPaid = async () => {
        now(NETWORK())
        throw NETWORK()
      }
      const logError = vi.spyOn(payload.logger, 'error')
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toMatchObject({ status: 'pending' })
      expect(events).toContain(`cancel:${paymentId}`)
      expect(txs.find((t) => t.id === old.id)!.status).toBe('failed')
      expect(logError).toHaveBeenCalledWith({
        msg: 'ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)',
        transactionID: old.id,
      })
    })

    test('pago no instante do cancelamento: vira o pedido, 409 "já comprado" e nada novo cobrado', async () => {
      const inventory = (await payload.findByID({ collection: 'products', id: productID }))
        .inventory
      const { cart, old, read, now } = await unseenPix()
      cancelPaid = async () => {
        now(read('approved', 'accredited'))
        throw Object.assign(new Error('order já paga'), { status: 409 })
      }
      try {
        const { result, txs } = await initiateOn(cart, PIX)
        expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
        expect(calls).toHaveLength(1)
        expect(txs.find((t) => t.id === old.id)!.status).toBe('succeeded')
      } finally {
        await payload.update({ collection: 'products', id: productID, data: { inventory } })
      }
    })

    test('aprovado no MP com outro valor (sem pedido aqui): 503 e nada novo cobrado', async () => {
      const { cart, old, read, now } = await unseenPix()
      cancelPaid = async () => {
        now({ ...read('approved', 'accredited'), transaction_amount: 1 })
        throw Object.assign(new Error('order já paga'), { status: 409 })
      }
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toEqual(REFUSED_UNCONFIRMED)
      expect(calls).toHaveLength(1)
      expect(txs.find((t) => t.id === old.id)!.status).toBe('pending')
    })

    test('em análise no cancelamento: 409 "sendo confirmado" e nada novo cobrado', async () => {
      const { cart, old, read } = await unseenPix()
      cancelPaid = async () => read('in_process', 'in_review')
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toMatchObject({
        error: true,
        status: 409,
        message: CONFIRMING,
        code: 'confirmando',
      })
      expect(calls).toHaveLength(1)
      expect(txs.find((t) => t.id === old.id)!.status).toBe('pending')
    })

    test.each([
      ['a leitura falha', () => NETWORK()],
      ['a leitura aponta outra referência', (r: Read) => ({ ...r, external_reference: 'outra' })],
      ['a leitura já não está pendente', (r: Read) => ({ ...r, status: 'in_process' })],
    ])('%s: nada cancelado, 503 e nada novo cobrado', async (_, change) => {
      const { cart, old, read, now } = await unseenPix()
      now(change(read('pending', 'pending_waiting_transfer')))
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toEqual(REFUSED_UNCONFIRMED)
      expect(events.filter((e) => e.startsWith('cancel:'))).toEqual([])
      expect(calls).toHaveLength(1)
      expect(txs.find((t) => t.id === old.id)!.status).toBe('pending')
    })
  })

  // A busca vazia depois da espera fecha a tentativa como "sem cobrança" (decisão do dono,
  // 05/12/2026: manter e medir o atraso da busca em produção). Se o Mercado Pago demorar
  // mais que a espera para achar uma order, isso cobraria duas vezes: o alerta no log mostra
  // cada vez que aconteceu, só com o id da transação (nada do pagador nem do cartão, e nunca
  // a referência, que abre o estado da compra e a Confirmação).
  const EMPTY_SEARCH_LOG =
    'Tentativa anterior fechada sem cobrança: a busca no Mercado Pago voltou vazia'
  const alerts = (log: { mock: { calls: unknown[][] } }) =>
    log.mock.calls
      .map(([entry]) => entry)
      .filter((entry) => (entry as { msg?: string }).msg === EMPTY_SEARCH_LOG)

  test.each([
    ['busca vazia', [], true],
    ['só pagamentos recusados', [{ status: 'rejected' }], false],
  ])(
    '(b) tentativa antiga sem resposta e %s: alerta no log só quando ela fecha por busca vazia',
    async (_, found, alerted) => {
      const { cart, old } = await unansweredAttempt(3)
      search = async () => found
      const log = vi.spyOn(payload.logger, 'error')
      await initiateOn(cart, PIX)
      expect(alerts(log)).toEqual(
        alerted ? [{ msg: EMPTY_SEARCH_LOG, transactionID: old.id, via: 'novo pagamento' }] : [],
      )
      // fechada: só a busca vazia leva o motivo próprio (nunca uma recusa; dono, 07/12/2026)
      const closed = await payload.findByID({ collection: 'transactions', id: old.id, depth: 0 })
      expect(closed.status).toBe('failed')
      expect(closed.mercadopago?.statusDetail ?? null).toBe(alerted ? 'nao_encontrado_no_mp' : null)
    },
  )

  test('(b) busca vazia, mas o webhook mudou a tentativa antes de ela fechar: nada fecha e nenhum alerta', async () => {
    const { cart, old } = await unansweredAttempt(3)
    search = async () => {
      await payload.db.updateOne({
        collection: 'transactions',
        where: { id: { equals: old.id } },
        data: { status: 'processing' },
      })
      return []
    }
    const log = vi.spyOn(payload.logger, 'error')
    await initiateOn(cart, PIX)
    expect(alerts(log)).toEqual([])
  })

  // Revisão do G10a-5: a mesma trava do fechamento na consulta do estado (ainda sem id).
  test('(b) busca vazia, mas o webhook gravou o id do pagamento antes de ela fechar: nada fecha, o detalhe real fica e nenhum alerta', async () => {
    const { cart, old } = await unansweredAttempt(3)
    search = async () => {
      await payload.db.updateOne({
        collection: 'transactions',
        where: { id: { equals: old.id } },
        // Id novo a cada rodada: o id do pagamento é único no banco (P-1123).
        data: {
          mercadopago: { paymentId: `ORD-DO-WEBHOOK-${Date.now()}`, statusDetail: 'in_process' },
        },
      })
      return []
    }
    const log = vi.spyOn(payload.logger, 'error')
    await initiateOn(cart, PIX)
    expect(alerts(log)).toEqual([])
    const after = await payload.findByID({ collection: 'transactions', id: old.id, depth: 0 })
    expect(after.status).not.toBe('failed')
    expect(after.mercadopago?.statusDetail).toBe('in_process')
  })

  test('(c) busca no MP falhou → 503, nenhuma transação nova, a antiga continua pending', async () => {
    const { cart, old } = await unansweredAttempt(3)
    search = async () => {
      throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNRESET' } })
    }
    const log = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toMatchObject(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
    // Só o id da transação, o nome e o código do erro.
    expect(log.mock.calls.map(([entry]) => entry)).toEqual([
      {
        msg: 'Falha ao buscar a tentativa anterior no Mercado Pago',
        transactionID: old.id,
        errorName: 'Error',
        code: 'ECONNRESET',
      },
    ])
  })

  test('(d) tentativa anterior sem resposta há menos de 2 min → 409 com a referência dela, sem buscar nem cobrar', async () => {
    const { cart, old } = await unansweredAttempt(1)
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toEqual(refusedInProgress(old.mercadopago!.reference!))
    expect(searched).toEqual([])
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => t.id)).toEqual([old.id])
  })

  test('tentativa anterior recente sem referência (anterior à referência própria) → 409 "em andamento" sem `details`, nada criado', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    const old = await payload.create({
      collection: 'transactions',
      data: {
        customerEmail: 'cliente@exemplo.com.br',
        amount: 5000,
        currency: 'BRL',
        cart: cart.id,
        paymentMethod: 'mercadopago',
        status: 'pending',
      },
    })
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toEqual({ error: true, status: 409, message: IN_PROGRESS, code: 'em_andamento' })
    expect(calls).toHaveLength(0)
    expect(txs.map((t) => t.id)).toEqual([old.id])
  })

  test.each([
    ['Pix', PIX, 'pix'],
    ['cartão', CARD, 'master'],
  ])(
    '%s: a transação já leva o meio pedido quando o pagamento vai ao MP (antes da resposta)',
    async (_, paymentData, method) => {
      await initiate(paymentData)
      expect(calls.map((c) => c.txMethodAtCall)).toEqual([method])
    },
  )

  test('cartão cobrado no MP e não registrado aqui (502 "não pague de novo") → a tentativa seguinte recebe 409 "sendo confirmado" com a referência dele, nada criado', async () => {
    failPaymentWrite(new Error('banco indisponível'))
    const first = await initiate(CARD)
    expect(first.result).toMatchObject({ error: true, status: 502, code: 'confirmando' })
    expect(first.txs[0]!.mercadopago?.paymentId ?? null).toBeNull()
    const { result, txs } = await initiateOn(first.cart, PIX)
    expect(result).toEqual(refusedConfirming(first.txs[0]!.mercadopago!.reference!))
    expect(searched).toEqual([]) // há menos de 2 min: o webhook ainda deve chegar
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[first.txs[0]!.id, 'pending']])
  })

  test('cartão sem resposta do MP (rede) há menos de 2 min → 409 "sendo confirmado": não se sabe se o MP recebeu o cartão', async () => {
    const { cart, old } = await unansweredAttempt(1, CARD)
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
    expect(searched).toEqual([])
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => t.id)).toEqual([old.id])
  })

  test('cartão sem resposta do MP há mais de 2 min e a busca não acha cobrança → a antiga fecha como failed e a nova é criada (a busca decide, como antes)', async () => {
    const { cart, old } = await unansweredAttempt(3, CARD)
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toMatchObject({ status: 'approved' })
    expect(result).not.toHaveProperty('error')
    expect(searched).toEqual([old.mercadopago!.reference])
    expect(calls).toHaveLength(2)
    expect(txs.find((t) => t.id === old.id)!.status).toBe('failed')
  })

  test('transação anterior em processing (webhook liquidando) → 409 "sendo confirmado" com a referência dela, nada criado', async () => {
    const first = await initiate(PIX)
    await payload.update({
      collection: 'transactions',
      id: first.txs[0]!.id,
      data: { status: 'processing' },
    })
    const { result, txs } = await initiateOn(first.cart, PIX)
    expect(result).toEqual(refusedConfirming(first.txs[0]!.mercadopago!.reference!))
    expect(calls).toHaveLength(1)
    expect(txs).toHaveLength(1)
  })

  test('cartão anterior pending com paymentId (em análise no MP) → 409 "sendo confirmado" com a referência dele, nada criado', async () => {
    const first = await initiate(CARD)
    expect(first.txs[0]).toMatchObject({
      status: 'pending',
      mercadopago: { paymentMethodId: 'master' },
    })
    const { result, txs } = await initiateOn(first.cart, PIX)
    expect(result).toEqual(refusedConfirming(first.txs[0]!.mercadopago!.reference!))
    expect(gotten).toEqual([]) // há menos de 2 min: o webhook ainda deve chegar
    expect(calls).toHaveLength(1)
    expect(txs).toHaveLength(1)
  })

  test('novo pagamento cancela o Pix antigo antes de criar: Pix com QR mostrado agora (< 2 min) e pendente no MP → lido, cancelado no MP e só então o novo é criado', async () => {
    const { cart, old, paymentId } = await recentPix({
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
    })
    events = []
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toMatchObject({ status: 'approved' })
    expect(result).not.toHaveProperty('error')
    const fresh = txs.find((t) => t.id !== old.id)!
    expect(events).toEqual([
      `get:${paymentId}`,
      `cancel:${paymentId}`,
      `create:${fresh.mercadopago!.reference}`,
    ])
    expect(searched).toEqual([])
    // Fechado pela resposta do cancelamento, como o webhook faria: nunca dois Pix pagáveis.
    expect(txs.find((t) => t.id === old.id)).toMatchObject({
      status: 'cancelled',
      mercadopago: { statusDetail: 'by_collector' },
    })
    expect(txs).toHaveLength(2)
  })

  test('Pix anterior com QR mostrado agora (< 2 min) e o MP diz aprovado (webhook atrasado) → pedido criado agora, 409 "já comprado", cartão não cobrado', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old, paymentId } = await recentPix({
      status: 'approved',
      status_detail: 'accredited',
    })
    try {
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(gotten).toEqual([paymentId])
      expect(calls).toHaveLength(1) // só o Pix chegou ao MP: o cartão não foi cobrado
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: old.id } },
      })
      expect(orders.totalDocs).toBe(1)
      expect(orders.docs[0]!.stockIssue ?? null).toBeNull()
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  // Status desconhecido (novo no MP) conta como cobrança: na dúvida, não cobra.
  test.each([['authorized'], ['in_process'], ['in_mediation'], ['pending'], ['novo_status']])(
    'busca mostra cartão %s (em cobrança, ainda não aprovado) → 409 "sendo confirmado" com a referência da tentativa anterior, nada criado',
    async (status) => {
      const { cart, old } = await unansweredAttempt(3)
      search = async () => [{ status, payment_method_id: 'master' }]
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
    },
  )

  test.each([
    ['recusado', 'tok_rejected', 'rejected', 'failed', 'cc_rejected_other_reason'],
    ['cancelado', 'tok_cancelled', 'cancelled', 'cancelled', 'by_collector'],
  ])(
    'cartão %s já na resposta do MP → transação fechada, e a nova tentativa com outro cartão segue',
    async (_, token, mpStatus, closedAs, detail) => {
      const first = await initiate({ ...CARD, payment: { ...CARD.payment, token } })
      // Resposta ao navegador igual à de antes: o status do MP.
      expect(first.result).toMatchObject({ message: 'Pagamento iniciado.', status: mpStatus })
      expect(first.txs[0]).toMatchObject({
        status: closedAs,
        mercadopago: { paymentMethodId: 'master', statusDetail: detail },
      })
      // A cancelada há pouco é lida de novo antes de cobrar.
      getPaid = async (id) => ({ id, status: mpStatus, status_detail: detail })
      const { result, txs } = await initiateOn(first.cart, CARD)
      expect(result).toMatchObject({ status: 'approved' })
      expect(result).not.toHaveProperty('error')
      expect(calls).toHaveLength(2)
      expect(txs).toHaveLength(2)
    },
  )

  test('tentativa anterior sem referência (anterior à referência própria) → 503, nada criado', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    const old = await payload.create({
      collection: 'transactions',
      data: {
        customerEmail: 'cliente@exemplo.com.br',
        amount: 5000,
        currency: 'BRL',
        cart: cart.id,
        paymentMethod: 'mercadopago',
        status: 'pending',
      },
    })
    await age(old.id, 3)
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toMatchObject(REFUSED_UNCONFIRMED)
    expect(searched).toEqual([]) // busca sem referência traria pagamentos de outras compras
    expect(calls).toHaveLength(0)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })

  // A troca pending → failed não acontece; quem decide é o createAttempt, pelo estado atual.
  test.each([
    ['liquidando (processing)', 'processing', refusedConfirming],
    // "já comprado" segue sem `code`, com a referência da compra
    [
      'aprovou (succeeded)',
      'succeeded',
      (reference: string) => ({
        error: true,
        status: 409,
        message: PURCHASED,
        details: { reference },
      }),
    ],
  ] as const)(
    'webhook pegou a tentativa antiga durante a busca e a %s → 409 com a mensagem certa, nada criado',
    async (_, status, refusal) => {
      const { cart, old } = await unansweredAttempt(3)
      search = async () => {
        await payload.update({ collection: 'transactions', id: old.id, data: { status } })
        return []
      }
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toEqual(refusal(old.mercadopago!.reference!))
      expect(calls).toHaveLength(1)
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, status]])
    },
  )

  test('clique duplo: 2 tentativas ao mesmo tempo no mesmo carrinho, sem tentativa anterior → o MP é chamado 1 vez e a outra recebe 409', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    // Pior caso: as duas leem as tentativas do carrinho antes de qualquer uma criar a sua.
    const find = payload.find.bind(payload)
    let arrived = 0
    let release!: () => void
    const both = new Promise<void>((resolve) => (release = resolve))
    vi.spyOn(payload, 'find').mockImplementation((async (args: Parameters<typeof find>[0]) => {
      const result = await find(args)
      if (attemptsQuery(args) && arrived < 2) {
        if (++arrived === 2) release()
        await both
      }
      return result
    }) as never)
    // O mesmo clique nas duas (a marca do carrinho deixa passar o próprio código): é a trava
    // do carrinho na criação que segura a 2ª. Com cliques diferentes, a marca recusa antes
    // ("marca de pagamento em andamento", abaixo).
    const click = crypto.randomUUID()
    const results = (
      await Promise.all([
        initiateOn(cart, { ...CARD, click }),
        initiateOn(cart, { ...CARD, click }),
      ])
    ).map((r) => r.result as { error?: boolean; status?: number; message?: string })
    expect(arrived).toBe(2)
    expect(calls).toHaveLength(1)
    const refused = results.filter((r) => r.error)
    expect(refused).toHaveLength(1)
    expect(refused[0]!.status).toBe(409)
    const { docs } = await payload.find({
      collection: 'transactions',
      depth: 0,
      where: { cart: { equals: cart.id } },
    })
    expect(docs).toHaveLength(1)
    // A recusa aponta para a tentativa que passou (a única criada).
    const winner = docs[0]!.mercadopago!.reference!
    expect([refusedInProgress(winner), refusedConfirming(winner)]).toContainEqual(refused[0])
  })

  test.each([
    ['o carrinho ficou comprado', 'cart'],
    ['a transação anterior ficou paga', 'transaction'],
  ])(
    'webhook aprovou a tentativa anterior durante a reconciliação (%s) → 409 "já comprado", sem cobrar de novo',
    async (_, what) => {
      // QR já mostrado e ainda pendente no MP: a reconciliação o cancelaria e seguiria.
      const { cart, old } = await recentPix({
        status: 'pending',
        status_detail: 'pending_waiting_transfer',
      })
      const readPending = getPaid
      let paid = false
      // Logo depois de o MP dizer "pendente" à reconciliação, o webhook aprova a anterior.
      getPaid = async (id) => {
        const payment = await readPending(id)
        paid = true
        await (what === 'cart'
          ? payload.db.updateOne({
              collection: 'carts',
              where: { id: { equals: cart.id } },
              data: { purchasedAt: new Date().toISOString() },
              options: { atomic: true },
            })
          : payload.db.updateOne({
              collection: 'transactions',
              where: { id: { equals: old.id } },
              data: { status: 'succeeded' },
              options: { atomic: true },
            }))
        return payment
      }
      const { result, txs } = await initiateOn(cart, CARD)
      expect(paid).toBe(true)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(calls).toHaveLength(1)
      expect(txs.map((t) => t.id)).toEqual([old.id])
    },
  )

  test('cartão anterior em análise há mais de 2 min (webhook perdido) e o MP diz aprovado → pedido criado agora, 409 "já comprado", sem cobrar de novo', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old, paymentId } = await staleCard({
      status: 'approved',
      status_detail: 'accredited',
    })
    try {
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(gotten).toEqual([paymentId])
      expect(calls).toHaveLength(1)
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: old.id } },
      })
      expect(orders.totalDocs).toBe(1)
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  test('cartão anterior em análise há mais de 2 min e o MP diz recusado → a anterior fecha como failed e a nova tentativa segue', async () => {
    const { cart, old } = await staleCard({
      status: 'rejected',
      status_detail: 'cc_rejected_other_reason',
    })
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toMatchObject({ status: 'approved' })
    expect(result).not.toHaveProperty('error')
    expect(calls).toHaveLength(2)
    expect(txs.find((t) => t.id === old.id)!.status).toBe('failed')
  })

  test('cartão anterior em análise há mais de 2 min e o MP diz que continua em análise → 409 "sendo confirmado" com a referência dele, nada criado', async () => {
    const { cart, old, paymentId } = await staleCard({
      status: 'in_process',
      status_detail: 'pending_review_manual',
    })
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
    expect(gotten).toEqual([paymentId])
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })

  describe('cartão em análise há mais de 48 h que o MP não deixou cancelar ("análise longa", D-0107)', () => {
    /** Cartão em análise no MP há 49 h, com a marca "análise longa" (o MP não deixou cancelar). */
    async function releasedCard() {
      const stale = await staleCard({ status: 'in_process', status_detail: 'in_review' })
      await age(stale.old.id, 49 * 60)
      await payload.update({
        collection: 'transactions',
        id: stale.old.id,
        data: { paymentIssue: ATTEMPT_ISSUES.longReview },
      })
      return stale
    }

    test('sem a marca, o cartão em análise há 49 h ainda barra: 409 "sendo confirmado"', async () => {
      const { cart, old } = await staleCard({ status: 'in_process', status_detail: 'in_review' })
      await age(old.id, 49 * 60)
      const { result } = await initiateOn(cart, PIX)
      expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
      expect(calls).toHaveLength(1)
    })

    test.each([
      ['Pix', PIX, 'pix'],
      ['cartão', CARD, 'master'],
    ])(
      'com a marca, a cliente paga de novo (%s): a nova tentativa nasce e o cartão antigo segue aberto',
      async (_name, paymentData, methodId) => {
        const { cart, old, paymentId } = await releasedCard()
        const { result, txs } = await initiateOn(cart, paymentData)
        expect(result).not.toHaveProperty('error')
        expect(gotten).toContain(paymentId) // lido de novo, como toda tentativa aberta
        expect(calls).toHaveLength(2)
        expect(events).not.toContain(`cancel:${paymentId}`) // o MP já recusou cancelar
        const fresh = txs.find((t) => t.id !== old.id)
        expect(fresh?.mercadopago?.paymentMethodId).toBe(methodId)
        expect(txs.find((t) => t.id === old.id)).toMatchObject({
          status: 'pending',
          paymentIssue: ATTEMPT_ISSUES.longReview,
        })
      },
    )

    test('a nova compra é paga e depois o cartão antigo é aprovado → o 2º pedido nasce como "pagamento em dobro", com o aviso ao dono', async () => {
      const inventory = (await payload.findByID({ collection: 'products', id: productID }))
        .inventory
      const { cart, old, paymentId } = await releasedCard()
      try {
        const { txs } = await initiateOn(cart, PIX)
        const fresh = txs.find((t) => t.id !== old.id)!
        const req = await createLocalReq({}, payload)
        const pixPaid = {
          id: fresh.mercadopago!.paymentId!,
          transaction_amount: fresh.amount! / 100,
          currency_id: 'BRL',
          external_reference: fresh.mercadopago!.reference!,
          payment_method_id: 'pix',
          ...APPROVED,
        } as PaymentResponse
        expect(await settlePayment(req, pixPaid)).toBe('order-created')
        await clearPaymentJobs(payload)
        const cardPaid = { ...(await getPaid(paymentId)), ...APPROVED } as PaymentResponse
        expect(await settlePayment(await createLocalReq({}, payload), cardPaid)).toBe(
          'order-created',
        )
        const orders = await payload.find({
          collection: 'orders',
          depth: 0,
          where: { transactions: { equals: old.id } },
        })
        expect(orders.docs.map((o) => o.stockIssue)).toEqual([DOUBLE_PAYMENT])
        expect(await queuedOwnerAlerts(payload)).toContainEqual(
          expect.objectContaining({
            kind: 'pagamento-em-dobro',
            order: orders.docs[0]!.id,
            transaction: old.id,
          }),
        )
      } finally {
        await payload.update({ collection: 'products', id: productID, data: { inventory } })
      }
    })
  })

  test('tentativa anterior com resposta do MP e sem o meio de pagamento gravado, em análise há mais de 2 min → 409 "sendo confirmado" com a referência dela, nada criado', async () => {
    const { cart, old, paymentId } = await staleCard({
      status: 'in_process',
      status_detail: 'pending_review_manual',
    })
    // Só o `paymentId`: com resposta do MP e sem o meio, a tentativa conta como cartão.
    const { mercadopago } = await payload.update({
      collection: 'transactions',
      id: old.id,
      data: { mercadopago: { ...old.mercadopago, paymentId, paymentMethodId: null } },
    })
    expect(mercadopago).toMatchObject({ paymentId, reference: old.mercadopago!.reference })
    expect(mercadopago?.paymentMethodId ?? null).toBeNull()
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
    expect(gotten).toEqual([paymentId])
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })

  test('Pix anterior com QR mostrado há mais de 2 min e o MP diz aprovado (webhook perdido) → pedido criado agora, 409 "já comprado", sem cobrar de novo', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old, paymentId } = await stalePix({
      status: 'approved',
      status_detail: 'accredited',
    })
    try {
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(gotten).toEqual([paymentId])
      expect(calls).toHaveLength(1)
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: old.id } },
      })
      expect(orders.totalDocs).toBe(1)
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  // Dinheiro recebido sem pedido (o `settlePayment` não aplica o aprovado): nem "já
  // comprado", nem cobrança nova por cima. O carrinho fica recusado enquanto ele existir.
  test.each([
    [
      'Pix com QR mostrado agora (< 2 min), valor diferente',
      () => recentPix({ ...APPROVED, transaction_amount: 1 }),
      'Pagamento aprovado com valor diferente da transação: pedido não criado',
    ],
    [
      'Pix com QR mostrado agora (< 2 min), moeda diferente',
      () => recentPix({ ...APPROVED, currency_id: 'USD' }),
      'Pagamento aprovado com valor diferente da transação: pedido não criado',
    ],
    [
      'Pix com QR mostrado há mais de 2 min, valor diferente',
      () => stalePix({ ...APPROVED, transaction_amount: 1 }),
      'Pagamento aprovado com valor diferente da transação: pedido não criado',
    ],
    [
      'Pix com QR mostrado agora (< 2 min), referência de outra transação',
      () => recentPix({ ...APPROVED, external_reference: crypto.randomUUID() }),
      'Pagamento do MP aponta para outra transação',
    ],
    [
      'cartão em análise há mais de 2 min, valor diferente',
      () => staleCard({ ...APPROVED, transaction_amount: 1 }),
      'Pagamento aprovado com valor diferente da transação: pedido não criado',
    ],
  ])(
    'tentativa anterior aprovada no MP e sem pedido aqui (%s) → 503 "não conseguimos confirmar", nunca "já comprado": nada criado nem cobrado, o erro no log, e o clique seguinte recebe o mesmo 503',
    async (_, previous, logged) => {
      const { cart, old, paymentId } = await previous()
      const logError = vi.spyOn(payload.logger, 'error')
      events = []
      for (const click of [1, 2]) {
        const { result, txs } = await initiateOn(cart, CARD)
        expect(result).toEqual(REFUSED_UNCONFIRMED)
        // Só a leitura: nenhum `cancel:` nem `create:` (o cartão novo não foi cobrado).
        expect(events).toEqual(Array(click).fill(`get:${paymentId}`))
        expect(calls).toHaveLength(1) // só a tentativa de antes chegou ao MP
        expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
        // O valor diferente marca a tentativa (passo 2.5): o alerta vai ao log uma vez só, e o
        // aviso ao dono entra na fila. A referência de outra transação não marca nada: a cada leitura.
        const once = logged !== 'Pagamento do MP aponta para outra transação'
        expect(logError.mock.calls.map(([entry]) => entry)).toEqual(
          Array(once ? 1 : click).fill({ msg: logged, paymentId, transactionID: old.id }),
        )
      }
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: old.id } },
      })
      expect(orders.totalDocs).toBe(0)
    },
  )

  test('Pix anterior aprovado no MP e o webhook cria o pedido entre a leitura e a aplicação daqui (transação já liquidada) → 409 "já comprado", um pedido só, nada novo', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old } = await recentPix(APPROVED)
    const readApproved = getPaid
    getPaid = async (id) => {
      const approved = await readApproved(id)
      // O webhook chega logo depois da leitura e fica com a transação.
      const settled = await settlePayment(
        await createLocalReq({}, payload),
        approved as PaymentResponse,
      )
      expect(settled).toBe('order-created')
      return approved
    }
    try {
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toEqual({
        error: true,
        status: 409,
        message: PURCHASED,
        details: { reference: expect.any(String) },
      })
      expect(calls).toHaveLength(1) // só o Pix chegou ao MP: o cartão não foi cobrado
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: old.id } },
      })
      expect(orders.totalDocs).toBe(1)
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  test('Pix anterior com QR mostrado há mais de 2 min e o MP diz que continua pendente → cancelado no MP e a nova tentativa segue (novo QR)', async () => {
    const { cart, old, paymentId } = await stalePix({
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
    })
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toMatchObject({ status: 'pending', pix: { qrCode: 'copia-e-cola' } })
    expect(result).not.toHaveProperty('error')
    expect(gotten).toEqual([paymentId])
    expect(events).toContain(`cancel:${paymentId}`)
    expect(calls).toHaveLength(2)
    expect(txs.find((t) => t.id === old.id)!.status).toBe('cancelled')
  })

  test('Pix anterior com QR mostrado agora (< 2 min) e a consulta ao MP falhou → 503, cartão não cobrado, nada criado', async () => {
    const { cart, old, paymentId } = await recentPix(new Error('fetch failed'))
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toMatchObject(REFUSED_UNCONFIRMED)
    expect(gotten).toEqual([paymentId])
    expect(calls).toHaveLength(1) // só o Pix chegou ao MP
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })

  test('2 Pix anteriores com QR mostrado, um aprovado e a leitura do outro falhou → o aprovado vira pedido, 409 "já comprado", cartão não cobrado', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old, paymentId } = await recentPix({
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
    })
    const second = await initiateOn(cart, PIX) // 2º QR do mesmo carrinho
    // Dois QR pendentes ao mesmo tempo (dados de antes do cancelamento): o 2º cancelou o 1º.
    await payload.update({ collection: 'transactions', id: old.id, data: { status: 'pending' } })
    const found = second.txs.find((t) => t.id !== old.id)!
    // id próprio (o MP falso devolve sempre o mesmo): o settle acha a transação por ele.
    const otherId = String(Date.now() + 1)
    const other = await payload.update({
      collection: 'transactions',
      id: found.id,
      data: { mercadopago: { ...found.mercadopago, paymentId: otherId } },
    })
    getPaid = async (id) => {
      if (id === paymentId) throw new Error('fetch failed')
      return {
        id,
        status: 'approved',
        status_detail: 'accredited',
        transaction_amount: other.amount! / 100,
        currency_id: 'BRL',
        external_reference: other.mercadopago!.reference!,
        payment_method_id: 'pix',
      }
    }
    try {
      gotten = []
      const { result, txs } = await initiateOn(cart, CARD)
      expect([...gotten].sort()).toEqual([paymentId, otherId].sort())
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(calls).toHaveLength(2) // só os dois Pix chegaram ao MP: o cartão não foi cobrado
      expect(txs.find((t) => t.id === other.id)!.status).toBe('succeeded')
      expect(txs.find((t) => t.id === old.id)!.status).toBe('pending')
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: other.id } },
      })
      expect(orders.totalDocs).toBe(1)
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  test('2 Pix anteriores com QR mostrado → as leituras no MP começam juntas (a 2ª antes de a 1ª terminar) e a nova tentativa segue', async () => {
    const { cart, old, paymentId } = await recentPix({
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
    })
    const second = await initiateOn(cart, PIX) // 2º QR do mesmo carrinho
    // Dois QR pendentes ao mesmo tempo (dados de antes do cancelamento): o 2º cancelou o 1º.
    await payload.update({ collection: 'transactions', id: old.id, data: { status: 'pending' } })
    const other = second.txs.find((t) => t.id !== old.id)!
    expect(other.mercadopago?.paymentId).toBeTruthy()
    const byPayment = new Map([
      [paymentId, old],
      [other.mercadopago!.paymentId!, other],
    ])
    let finished = 0
    const finishedWhenStarted: number[] = []
    gotten = []
    events = []
    getPaid = async (id) => {
      finishedWhenStarted.push(finished)
      await new Promise((resolve) => setTimeout(resolve, 50))
      finished++
      const tx = byPayment.get(id)!
      return {
        id,
        status: 'pending',
        status_detail: 'pending_waiting_transfer',
        transaction_amount: tx.amount! / 100,
        currency_id: 'BRL',
        external_reference: tx.mercadopago!.reference!,
        payment_method_id: 'pix',
      }
    }
    const { result, txs } = await initiateOn(cart, PIX)
    expect([...gotten].sort()).toEqual([...byPayment.keys()].sort())
    expect(finishedWhenStarted).toEqual([0, 0]) // nenhuma leitura terminou antes de a outra começar
    expect(result).toMatchObject({ status: 'pending', pix: { qrCode: 'copia-e-cola' } })
    expect(result).not.toHaveProperty('error')
    // Os dois QR pendentes são cancelados antes do novo.
    expect(events.filter((e) => e.startsWith('cancel:')).sort()).toEqual(
      [...byPayment.keys()].map((id) => `cancel:${id}`).sort(),
    )
    expect(events.at(-1)).toMatch(/^create:/)
    expect(txs).toHaveLength(3)
  })

  test('cartão anterior em análise há mais de 2 min e a consulta ao MP falhou → 503, nada criado', async () => {
    const { cart, old } = await staleCard(new Error('fetch failed'))
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toMatchObject(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })
})

/**
 * Cartão anterior cobrado (`pending` com `paymentId`, sem notícia do webhook) há
 * 3 min; o MP agora responde `mp` (ou falha) quando o pagamento é lido.
 */
const staleCard = (mp: Partial<PaymentResponse> | Error) => staleAttempt(CARD, 'master', mp)
