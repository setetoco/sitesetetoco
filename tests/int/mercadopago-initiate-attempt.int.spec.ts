import { createLocalReq } from 'payload'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { ATTEMPT_CUTOFF_MS } from '@/lib/checkout/deadline'
import { mercadoPagoAdapter } from '@/payments/mercadopago/adapter'
import type { PaymentResponse } from '@/payments/mercadopago/client'
import { markArrival } from '@/payments/mercadopago/initiateGuard'
import { settlePayment } from '@/payments/mercadopago/settle'
import type { Cart } from '@/payload-types'

import { paymentPass } from '../helpers/fakeSiteverify'
import { clearPaymentJobs, queuedOtherPix, runOtherPixJobs } from '../helpers/paymentQueue'
import {
  age,
  APPROVED,
  buyer,
  CARD,
  checkoutDeps,
  CONFIRMING,
  CPF,
  databaseError,
  fakeGateway,
  GENERATING,
  initiate,
  initiateOn,
  type Knobs,
  payload,
  PIX,
  PIX_PENDING,
  PRICE_CENTS,
  productID,
  PURCHASED,
  refusedInProgress,
  setupInitiateTests,
  siteverified,
  stalePix,
  withCheckout,
} from '../helpers/mercadopagoInitiate'

/** O "adiantar a fila" depois da resposta (o `after` do Next), espiado. */
const kick = vi.hoisted(() => vi.fn())
vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: kick }))

// O MP falso e as dependências do checkout que os testes daqui leem e trocam: cada
// variável fica ligada ao falso (`setupInitiateTests`, o preparo comum dos arquivos).
let calls: Knobs['calls']
let duringCreate: Knobs['duringCreate']
let createdPix: Knobs['createdPix']
let createdCard: Knobs['createdCard']
let getPaid: Knobs['getPaid']
let cancelPaid: Knobs['cancelPaid']
let events: Knobs['events']
let siteverify: Knobs['siteverify']
let beforeInitiate: Knobs['beforeInitiate']
setupInitiateTests({
  calls: [() => calls, (value) => (calls = value)],
  duringCreate: [() => duringCreate, (value) => (duringCreate = value)],
  createdPix: [() => createdPix, (value) => (createdPix = value)],
  createdCard: [() => createdCard, (value) => (createdCard = value)],
  getPaid: [() => getPaid, (value) => (getPaid = value)],
  cancelPaid: [() => cancelPaid, (value) => (cancelPaid = value)],
  events: [() => events, (value) => (events = value)],
  siteverify: [() => siteverify, (value) => (siteverify = value)],
  beforeInitiate: [() => beforeInitiate, (value) => (beforeInitiate = value)],
})

describe('chamada sem resposta: a marca fica no banco, na própria tentativa', () => {
  const savedToken = process.env.MERCADOPAGO_ACCESS_TOKEN
  afterEach(() => {
    if (savedToken === undefined) delete process.env.MERCADOPAGO_ACCESS_TOKEN
    else process.env.MERCADOPAGO_ACCESS_TOKEN = savedToken
  })

  /**
   * Faz as vezes de outra instância da loja (outro processo, ou o mesmo depois de
   * reiniciar): adaptador e gateway de verdade, criados do zero a cada chamada, sem
   * guardar nada entre uma e outra. Só a rede do Mercado Pago é falsa (o `fetch` global).
   * O que prova a marca é a linha da tentativa lida direto do banco, mais abaixo.
   */
  async function initiateOnFreshStore(cart: Cart, paymentData: unknown) {
    const store = mercadoPagoAdapter({ checkoutDeps })
    const req = await createLocalReq({ user: buyer }, payload)
    req.headers = new Headers()
    const units = (cart.items ?? []).reduce((sum, item) => sum + item.quantity, 0)
    req.data = withCheckout(paymentData, units * PRICE_CENTS) as Record<string, unknown>
    return store.initiatePayment({
      data: {
        cart: cart as never,
        currency: 'BRL',
        customerEmail: buyer.email,
        billingAddress: {} as never,
      },
      req,
      transactionsSlug: 'transactions',
    })
  }
  const attemptsOfCart = async (cart: Cart) =>
    (
      await payload.find({
        collection: 'transactions',
        depth: 0,
        sort: 'createdAt',
        where: { cart: { equals: cart.id } },
      })
    ).docs

  test('1ª chamada sem resposta e as seguintes recusadas (429): a tentativa fica pendente no banco; outra instância não cobra de novo e, achando a order aprovada, cria o pedido', async () => {
    process.env.MERCADOPAGO_ACCESS_TOKEN = 'TEST-sentinela-nao-real'
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    /** Chamadas de criação (`POST /v1/orders`) que chegaram ao Mercado Pago falso. */
    const creations: string[] = []
    /** A order que o Mercado Pago falso mostra na busca e na leitura (nenhuma, no começo). */
    const shown: { order?: Record<string, unknown> } = {}
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const href = String(url)
      if (init?.method === 'POST' && href.endsWith('/v1/orders')) {
        creations.push(new Headers(init.headers).get('X-Idempotency-Key') ?? '')
        // A 1ª chamada dá erro do servidor (pode ter criado a order); as outras, 429.
        return creations.length === 1
          ? Response.json({ message: 'internal_error' }, { status: 500 })
          : Response.json({}, { status: 429, headers: { 'Retry-After': '0' } })
      }
      // Busca pela referência e leitura pelo id: a order que a 1ª chamada criou, aprovada.
      if (href.includes('/v1/orders?'))
        return Response.json({ data: shown.order ? [shown.order] : [] })
      if (shown.order && href.endsWith(`/v1/orders/${String(shown.order.id)}`)) {
        return Response.json(shown.order)
      }
      throw new Error(`chamada inesperada ao Mercado Pago falso: ${init?.method} ${href}`)
    })

    // Instância A: o Mercado Pago não deu resposta definitiva.
    const first = await initiateOnFreshStore(cart, CARD)
    // Cartão sem resposta definitiva: "sendo confirmado" (decisão do dono, 07/12/2026).
    expect(first).toMatchObject({ error: true, code: 'confirmando', message: CONFIRMING })
    expect(creations).toHaveLength(3)
    expect(new Set(creations).size).toBe(1) // as 3 chamadas com a mesma chave
    const [attempt] = await attemptsOfCart(cart)
    // A marca: a tentativa fica `pending`, sem id do pagamento, no banco. Não `failed`.
    expect(attempt).toMatchObject({ status: 'pending', mercadopago: { reference: creations[0] } })
    expect(attempt!.mercadopago?.paymentId ?? null).toBeNull()

    // Instância B, logo depois (reinício do servidor ou outra máquina): lê a tentativa do
    // banco e recusa, sem cobrar de novo.
    creations.length = 0
    expect(await initiateOnFreshStore(cart, CARD)).toMatchObject({
      error: true,
      status: 409,
      message: CONFIRMING,
      code: 'confirmando',
    })
    expect(creations).toEqual([])

    // Instância C, minutos depois: o Mercado Pago mostra a order que a 1ª chamada criou.
    // Id único: o banco de teste guarda transações de outras rodadas.
    const orderId = `ORDTST${crypto.randomUUID().replaceAll('-', '').toUpperCase()}`
    shown.order = {
      id: orderId,
      external_reference: attempt!.mercadopago!.reference,
      total_amount: (attempt!.amount! / 100).toFixed(2),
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
    }
    await age(attempt!.id, 3)
    expect(await initiateOnFreshStore(cart, CARD)).toMatchObject({
      error: true,
      status: 409,
      message: PURCHASED,
    })
    expect(creations).toEqual([]) // nenhuma cobrança nova
    const after = await attemptsOfCart(cart)
    expect(after.map((tx) => tx.status)).toEqual(['succeeded'])
    expect(after[0]!.mercadopago?.paymentId).toBe(orderId)
    expect(after[0]!.order).toBeTruthy()
  })
})

describe('a tentativa pendente é a marca de "em andamento" (D-0049)', () => {
  const newCart = () =>
    payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
  /** O anti-robô sem resposta até `release()`: o pedido para antes de tudo no Mercado Pago. */
  function holdTurnstile() {
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    siteverify = async () => {
      await held
      return Response.json(paymentPass())
    }
    return () => release()
  }

  test('a tentativa guarda o código do clique; o carrinho não guarda nada do pedido', async () => {
    const cart = await newCart()
    const click = crypto.randomUUID()
    const { result, txs } = await initiateOn(cart, { ...PIX, click })
    expect(result).not.toHaveProperty('error')
    expect(txs).toHaveLength(1)
    expect(txs[0]!.checkoutClick).toBe(click)
    const stored = await payload.db.findOne<Cart>({
      collection: 'carts',
      where: { id: { equals: cart.id } },
    })
    expect(Object.keys(stored!).filter((k) => /checkout|version/i.test(k))).toEqual([])
  })

  test('dois cliques ao mesmo tempo no mesmo carrinho: os dois passam o anti-robô; um cria a tentativa e paga, o outro recebe "em andamento" apontando para ela', async () => {
    const cart = await newCart()
    const release = holdTurnstile()
    const first = initiateOn(cart, { ...PIX, click: crypto.randomUUID() })
    const second = initiateOn(cart, { ...PIX, click: crypto.randomUUID() })
    await vi.waitFor(() => expect(siteverified).toHaveLength(2))
    release()
    const results = await Promise.all([first, second])
    const txs = await payload.find({
      collection: 'transactions',
      depth: 0,
      where: { cart: { equals: cart.id } },
    })
    expect(txs.docs).toHaveLength(1)
    expect(calls).toHaveLength(1)
    const refused = results.map((r) => r.result).filter((r) => 'error' in r)
    expect(refused).toEqual([refusedInProgress(txs.docs[0]!.mercadopago!.reference!)])
  })

  test('prazo: passou de ATTEMPT_CUTOFF_MS desde a chegada do pedido (a tela pode ter desistido) → 503, nada criado nem cobrado', async () => {
    const cart = await newCart()
    const release = holdTurnstile()
    const running = initiateOn(cart, { ...PIX, click: crypto.randomUUID() })
    await vi.waitFor(() => expect(siteverified).toHaveLength(1))
    const realNow = Date.now.bind(Date)
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + ATTEMPT_CUTOFF_MS + 1_000)
    release()
    const { result, txs } = await running
    expect(result).toEqual({
      error: true,
      status: 503,
      message: 'Não foi possível iniciar o pagamento. Tente de novo.',
    })
    expect(txs).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  test('prazo: conta da chegada marcada pelo envelope, não do início do initiate (corpo lento) → 503, nada criado nem cobrado', async () => {
    const cart = await newCart()
    beforeInitiate = (req) => markArrival(req, Date.now() - ATTEMPT_CUTOFF_MS - 1_000)
    try {
      const { result, txs } = await initiateOn(cart, { ...PIX, click: crypto.randomUUID() })
      expect(result).toMatchObject({ error: true, status: 503 })
      expect(txs).toHaveLength(0)
      expect(calls).toHaveLength(0)
    } finally {
      beforeInitiate = undefined
    }
  })

  test('chegada marcada no futuro (relógio esquisito) não estica o prazo: vale a hora do initiate', async () => {
    const cart = await newCart()
    const release = holdTurnstile()
    beforeInitiate = (req) => markArrival(req, Date.now() + 60_000)
    let running
    try {
      running = initiateOn(cart, { ...PIX, click: crypto.randomUUID() })
      await vi.waitFor(() => expect(siteverified).toHaveLength(1))
    } finally {
      beforeInitiate = undefined
    }
    const realNow = Date.now.bind(Date)
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + ATTEMPT_CUTOFF_MS + 1_000)
    release()
    const { result, txs } = await running
    expect(result).toMatchObject({ error: true, status: 503 })
    expect(txs).toHaveLength(0)
  })

  test('prazo ainda dentro (1 s antes do corte) → a tentativa é criada', async () => {
    const cart = await newCart()
    const release = holdTurnstile()
    const running = initiateOn(cart, { ...PIX, click: crypto.randomUUID() })
    await vi.waitFor(() => expect(siteverified).toHaveLength(1))
    const realNow = Date.now.bind(Date)
    const offset = ATTEMPT_CUTOFF_MS - 1_000
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset)
    release()
    const { result, txs } = await running
    expect(result).not.toHaveProperty('error')
    expect(txs).toHaveLength(1)
  })

  test.each([
    ['fora do formato', 'abc'],
    ['ausente', undefined],
    ['número', 123],
    ['UUID com espaço', ` ${crypto.randomUUID()}`],
  ])('código do clique %s → 400 "Dados de pagamento inválidos.", nada criado', async (_, click) => {
    const cart = await newCart()
    const { result, txs } = await initiateOn(cart, { ...PIX, click })
    expect(result).toMatchObject({
      error: true,
      status: 400,
      message: 'Dados de pagamento inválidos.',
    })
    expect(txs).toHaveLength(0)
  })
})

/**
 * D-0049: pago o Pix, o carrinho inteiro vira comprado e o que entrou depois vai para um
 * carrinho novo da conta. Nunca se cobra de novo o que já foi pago: o carrinho comprado recusa a
 * tentativa nova ("já comprado"), e a do carrinho novo cobra só a sobra.
 */
describe('carrinho comprado com sobra: a tentativa nova vai no carrinho novo e cobra só a sobra', () => {
  const restoreInventory = async (inventory: number | null | undefined) =>
    payload.update({ collection: 'products', id: productID, data: { inventory } })
  /** Uma conta nova (a sobra só tem onde ficar num carrinho de conta). */
  const newCustomer = () =>
    payload.create({
      collection: 'users',
      data: {
        email: `sobra-${Date.now()}-${Math.random()}@exemplo.com.br`,
        password: 'senha-de-teste',
        roles: ['customer'],
      },
    })

  test('um Pix de 2 é pago com 3 no carrinho → o carrinho comprado recusa ("já comprado"); o carrinho novo da conta tem 1 e a tentativa nele cobra 1', async () => {
    const { inventory } = await payload.findByID({ collection: 'products', id: productID })
    // Estoque próprio: os testes de cima deixam o do produto em qualquer valor.
    await restoreInventory(10)
    try {
      const owner = await newCustomer()
      const cart = await payload.create({
        collection: 'carts',
        data: { customer: owner.id, items: [{ product: productID, quantity: 2 }], currency: 'BRL' },
      })
      const first = await initiateOn(cart, PIX)
      // id próprio: o MP falso devolve sempre o mesmo, e a liquidação acha a tentativa por ele.
      const old = await payload.update({
        collection: 'transactions',
        id: first.txs[0]!.id,
        data: { mercadopago: { ...first.txs[0]!.mercadopago, paymentId: `sobra-${Date.now()}` } },
      })
      // O cliente pôs mais 1 depois do Pix; o Pix (de 2) é pago.
      await payload.update({
        collection: 'carts',
        id: cart.id,
        data: { items: [{ product: productID, quantity: 3 }] },
      })
      await settlePayment(await createLocalReq({}, payload), {
        id: old.mercadopago!.paymentId!,
        status: 'approved',
        status_detail: 'accredited',
        transaction_amount: old.amount! / 100,
        currency_id: 'BRL',
        external_reference: old.mercadopago!.reference!,
        payment_method_id: 'pix',
      } as PaymentResponse)
      const bought = await payload.findByID({ collection: 'carts', id: cart.id, depth: 0 })
      expect(bought.purchasedAt).toBeTruthy()
      const again = await initiateOn(bought, PIX)
      // A5: o "já comprado" leva a referência da compra da própria conta, e a tela abre a
      // Confirmação dela.
      expect(again.result).toEqual({
        error: true,
        status: 409,
        message: PURCHASED,
        details: { reference: old.mercadopago!.reference! },
      })
      expect(calls).toHaveLength(1)
      // A compra de outra conta no mesmo carrinho não leva a referência dela (D-0093): o mesmo
      // "já comprado", sem nada da compra.
      const stranger = await newCustomer()
      await payload.db.updateOne({
        collection: 'transactions',
        where: { id: { equals: old.id } },
        data: { customer: stranger.id },
      })
      expect((await initiateOn(bought, PIX)).result).toEqual({
        error: true,
        status: 409,
        message: PURCHASED,
      })
      await payload.db.updateOne({
        collection: 'transactions',
        where: { id: { equals: old.id } },
        data: { customer: owner.id },
      })

      const found = await payload.find({
        collection: 'carts',
        depth: 0,
        where: { and: [{ customer: { equals: owner.id } }, { purchasedAt: { exists: false } }] },
      })
      expect(found.docs).toHaveLength(1)
      const left = found.docs[0]!
      expect(left.items?.map((i) => i.quantity)).toEqual([1])
      const { result, txs } = await initiateOn(left, PIX)
      expect(result).not.toHaveProperty('error')
      expect(txs).toHaveLength(1)
      expect(txs[0]!.items?.map((i) => i.quantity)).toEqual([1])
    } finally {
      await restoreInventory(inventory)
    }
  })

  test('o Pix anterior vira pedido durante o pagamento novo → 409 "já comprado"; nada cobrado de novo', async () => {
    const { inventory } = await payload.findByID({ collection: 'products', id: productID })
    // Estoque próprio: os testes de cima deixam o do produto em qualquer valor.
    await restoreInventory(10)
    try {
      const { cart, old } = await stalePix(APPROVED)
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(calls).toHaveLength(1)
      expect(txs.map((t) => t.id)).toEqual([old.id])
    } finally {
      await restoreInventory(inventory)
    }
  })

  test('o carrinho muda entre a leitura e a criação da tentativa (outra aba) → 409 "total mudou"; nada criado nem cobrado', async () => {
    const { cart, old } = await stalePix(PIX_PENDING)
    cancelPaid = async (id) => {
      // No meio do pagamento novo: o carrinho perde 1 (a cliente mudou em outra aba).
      await payload.db.updateOne({
        collection: 'carts',
        where: { id: { equals: cart.id } },
        data: {
          items: (cart.items ?? []).map((i) => ({
            id: i.id,
            product: productID,
            quantity: i.quantity - 1,
          })),
        },
      })
      return {
        id,
        status: 'cancelled',
        status_detail: 'by_collector',
        external_reference: old.mercadopago!.reference!,
      }
    }
    // A transação de cada leitura do carrinho, no instante dela (o `req` a perde no commit).
    const cartReads: string[] = []
    const realFindOne = payload.db.findOne.bind(payload.db)
    vi.spyOn(payload.db, 'findOne').mockImplementation(((args: {
      collection: string
      req?: { transactionID?: unknown }
    }) => {
      if (args.collection === 'carts') cartReads.push(String(args.req?.transactionID ?? ''))
      return realFindOne(args as never)
    }) as never)
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toMatchObject({
      error: true,
      status: 409,
      code: 'total_mudou',
      details: { cents: PRICE_CENTS },
    })
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => t.id)).toEqual([old.id])
    // Com a linha travada, as releituras do carrinho (a da trava e a do "mudou") vão pela conexão
    // dela (o `req`): por outra, cada pagamento nessa hora prenderia 2 conexões do banco.
    const locked = cartReads.findIndex(Boolean)
    expect(locked).toBeGreaterThanOrEqual(0)
    const afterLock = cartReads.slice(locked)
    expect(afterLock.length).toBeGreaterThanOrEqual(2)
    expect(afterLock.every((id) => id === cartReads[locked])).toBe(true)
  })
})

describe('Pix criado sem código (P-1106)', () => {
  test('a resposta diz "sendo gerado", sem QR, com a referência e o prazo deste Pix; o log diz "Pix criado sem código" só com o id', async () => {
    createdPix = { ...GENERATING, point_of_interaction: undefined }
    const info = vi.spyOn(payload.logger, 'info')
    const { result, txs } = await initiate(PIX)
    expect(result).toMatchObject({
      status: 'in_process',
      reference: txs[0]!.mercadopago!.reference,
      pixGerando: true,
      days: expect.objectContaining({ prazoMin: expect.any(Number), prazoMax: expect.any(Number) }),
    })
    expect(result).not.toHaveProperty('pix')
    expect(result).not.toHaveProperty('error')
    expect(txs[0]).toMatchObject({
      status: 'pending',
      mercadopago: { statusDetail: 'in_process', paymentMethodId: 'pix' },
    })
    expect(info).toHaveBeenCalledWith({ msg: 'Pix criado sem código', transactionID: txs[0]!.id })
  })

  test('Pix com o código na criação: nada de "sendo gerado"', async () => {
    const { result } = await initiate(PIX)
    expect(result).not.toHaveProperty('pixGerando')
  })

  test('cartão em processamento: nunca "sendo gerado"', async () => {
    createdCard = { ...GENERATING }
    const { result } = await initiate(CARD)
    expect(result).not.toHaveProperty('pixGerando')
  })
})

describe('o Pix desta tentativa foi pago durante a própria criação (item 1.9)', () => {
  test('o carrinho foi comprado por ESTA tentativa: aprovado (a tela vai à Confirmação), nunca "já comprado", nada cancelado', async () => {
    duringCreate = async (reference) => {
      const { docs } = await payload.find({
        collection: 'transactions',
        depth: 0,
        where: { 'mercadopago.reference': { equals: reference } },
      })
      // O aviso do MP liquida a própria tentativa antes de a criação voltar.
      await payload.db.updateOne({
        collection: 'transactions',
        where: { id: { equals: docs[0]!.id } },
        data: { status: 'succeeded' },
      })
      await payload.db.updateOne({
        collection: 'carts',
        where: { id: { equals: docs[0]!.cart as number } },
        data: { purchasedAt: new Date().toISOString() },
      })
    }
    const { result, txs } = await initiate(PIX)
    expect(result).toMatchObject({ status: 'approved', reference: txs[0]!.mercadopago!.reference })
    expect(result).not.toHaveProperty('error')
    expect(result).not.toHaveProperty('pix')
    expect(events.filter((e) => e.startsWith('cancel:'))).toEqual([])
  })
})

describe('carrinho comprado durante a criação do Pix (P-1155)', () => {
  beforeEach(async () => {
    kick.mockClear()
    await clearPaymentJobs(payload)
  })

  /** Outra tentativa do carrinho é paga enquanto o MP cria este Pix. */
  function purchasedDuringCreate() {
    duringCreate = async (reference) => {
      const { docs } = await payload.find({
        collection: 'transactions',
        depth: 0,
        where: { 'mercadopago.reference': { equals: reference } },
      })
      await payload.db.updateOne({
        collection: 'carts',
        where: { id: { equals: docs[0]!.cart as number } },
        data: { purchasedAt: new Date().toISOString() },
      })
    }
  }

  test('o Pix novo é cancelado no MP, a tentativa fecha e a resposta é 409 "já comprado", sem QR', async () => {
    purchasedDuringCreate()
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
    const paymentId = txs[0]!.mercadopago!.paymentId!
    expect(events.filter((e) => e.startsWith('cancel:'))).toEqual([`cancel:${paymentId}`])
    expect(txs[0]!.status).toBe('cancelled')
    expect(await queuedOtherPix(payload)).toEqual([])
    expect(kick).not.toHaveBeenCalled()
  })

  test('o Pix novo veio sem código (sendo gerado): nada de cancelar nem de alerta falso; 409 "já comprado" e o cancelamento vai para a fila (P-1106)', async () => {
    purchasedDuringCreate()
    createdPix = { ...GENERATING, point_of_interaction: undefined }
    const error = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
    // A API só cancela a order `created`/`action_required`: nem tenta.
    expect(events.filter((e) => e.startsWith('cancel:'))).toEqual([])
    expect(txs[0]!.status).toBe('pending')
    expect(error).not.toHaveBeenCalled()
    expect(await queuedOtherPix(payload)).toEqual([
      { cart: txs[0]!.cart as number, paid: txs[0]!.id },
    ])
    expect(kick).toHaveBeenCalledTimes(1)
  })

  test('o cancelamento falha: 409 "já comprado" mesmo assim (o QR nunca é mostrado) e o alerta vai ao log', async () => {
    purchasedDuringCreate()
    cancelPaid = async () => {
      throw Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' })
    }
    getPaid = async () => {
      throw Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' })
    }
    const error = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
    expect(txs[0]!.status).toBe('pending')
    expect(error).toHaveBeenCalledWith({
      msg: 'ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)',
      transactionID: txs[0]!.id,
    })
    // A fila tenta de novo: o carrinho e este Pix, adiantada depois da resposta.
    expect(await queuedOtherPix(payload)).toEqual([
      { cart: txs[0]!.cart as number, paid: txs[0]!.id },
    ])
    expect(kick).toHaveBeenCalledTimes(1)
    // Com o MP de volta, a tarefa acha este Pix (id gravado) e o cancela.
    const tx = txs[0]!
    getPaid = async (id) => ({
      id,
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
      transaction_amount: tx.amount! / 100,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
      payment_method_id: 'pix',
    })
    cancelPaid = async (id) => ({
      ...(await getPaid(id)),
      status: 'cancelled',
      status_detail: 'by_collector',
    })
    await runOtherPixJobs(payload, fakeGateway)
    expect(
      (await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })).status,
    ).toBe('cancelled')
  })

  test('o cancelamento responde numa situação que a loja não conhece: 409 "já comprado", e a fila tenta de novo', async () => {
    purchasedDuringCreate()
    cancelPaid = async (id) => ({ id, status: 'novo_status' })
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
    expect(await queuedOtherPix(payload)).toEqual([
      { cart: txs[0]!.cart as number, paid: txs[0]!.id },
    ])
  })

  test('o banco falha ao aplicar o cancelamento: 409 "já comprado" mesmo assim e o erro vai ao log', async () => {
    purchasedDuringCreate()
    const updateOne = payload.db.updateOne.bind(payload.db)
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if (args.collection === 'transactions' && args.data.status === 'cancelled') {
        throw databaseError('08006')
      }
      return updateOne(args)
    })
    const error = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Falha ao cancelar o Pix de um carrinho já comprado',
        transactionID: txs[0]!.id,
      }),
    )
    expect(await queuedOtherPix(payload)).toEqual([
      { cart: txs[0]!.cart as number, paid: txs[0]!.id },
    ])
  })

  test('a releitura do carrinho falha: na dúvida, nenhum QR na tela, "tente de novo", e o erro vai ao log', async () => {
    const findOne = payload.db.findOne.bind(payload.db)
    vi.spyOn(payload.db, 'findOne').mockImplementation(async (args) => {
      if (args.collection === 'carts' && events.some((e) => e.startsWith('create:'))) {
        throw databaseError('08006')
      }
      return findOne(args)
    })
    const error = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    // Talvez comprado por outra tentativa: o código não vai à tela (seriam 2 pagamentos do mesmo
    // carrinho). O Pix segue aberto e sem ninguém que o veja; o próximo "Gerar" o cancela antes.
    expect(result).toEqual({
      error: true,
      status: 502,
      message: 'Não foi possível iniciar o pagamento. Tente de novo.',
    })
    expect(txs.map((t) => [t.status, !!t.mercadopago?.paymentId])).toEqual([['pending', true]])
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Falha ao reler o carrinho depois de criar o Pix',
        transactionID: txs[0]!.id,
      }),
    )
  })

  test('carrinho ainda aberto depois da criação: o QR vai para a tela, nada é cancelado', async () => {
    const { result } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toMatchObject({ pix: { qrCode: 'copia-e-cola' } })
    expect(events.filter((e) => e.startsWith('cancel:'))).toEqual([])
  })

  test('cartão: não se cancela (a cobrança em dobro é tratada na liquidação, que marca o pedido)', async () => {
    purchasedDuringCreate()
    const { result } = await initiate(CARD)
    expect(result).toMatchObject({ status: 'approved' })
    expect(events.filter((e) => e.startsWith('cancel:'))).toEqual([])
  })
})
