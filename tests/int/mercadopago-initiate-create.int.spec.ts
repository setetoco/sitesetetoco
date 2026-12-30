import { createLocalReq } from 'payload'
import { describe, expect, test, vi } from 'vitest'

import { PaymentError } from '@/payments/mercadopago/amount'
import { CONFIRMING_WAIT_MS } from '@/components/Checkout/paymentRefusal'
import { PREVIOUS_ATTEMPT_GRACE_MS } from '@/payments/mercadopago/settle'
import type { User } from '@/payload-types'

import { checkoutData } from '../helpers/checkoutData'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'
import {
  adapter,
  buyer,
  BUYER_EMAIL,
  CARD,
  CHALLENGE_URL,
  CONFIRMING,
  CPF,
  databaseError,
  failPaymentWrite,
  gatewayBuilt,
  initiate,
  initiateOn,
  type Knobs,
  meService,
  payload,
  paymentIdOf,
  PIX,
  PRICE_CENTS,
  productID,
  quoted,
  RUN,
  setupInitiateTests,
  siteverified,
  withCheckout,
} from '../helpers/mercadopagoInitiate'

/** O "adiantar a fila" depois da resposta (o `after` do Next), espiado. */
const kick = vi.hoisted(() => vi.fn())
vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: kick }))

// O MP falso e as dependências do checkout que os testes daqui leem e trocam: cada
// variável fica ligada ao falso (`setupInitiateTests`, o preparo comum dos arquivos).
let calls: Knobs['calls']
let fail: Knobs['fail']
let duringCreate: Knobs['duringCreate']
let pixExpiry: Knobs['pixExpiry']
let melhorEnvio: Knobs['melhorEnvio']
setupInitiateTests({
  calls: [() => calls, (value) => (calls = value)],
  fail: [() => fail, (value) => (fail = value)],
  duringCreate: [() => duringCreate, (value) => (duringCreate = value)],
  pixExpiry: [() => pixExpiry, (value) => (pixExpiry = value)],
  melhorEnvio: [() => melhorEnvio, (value) => (melhorEnvio = value)],
})

/** A gravação que fecha a transação como `failed` (a recusa do MP na criação) falha uma vez. */
function failFailedWrite(error: Error) {
  const updateOne = payload.db.updateOne.bind(payload.db)
  let failed = false
  vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
    if (!failed && args.collection === 'transactions' && args.data.status === 'failed') {
      failed = true
      throw error
    }
    return updateOne(args)
  })
}

describe('iniciar pagamento no Mercado Pago', () => {
  test('Pix: transação pending antes do pagamento, referência própria da tentativa, desconto e validade de 1 h', async () => {
    const before = Date.now()
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(txs).toHaveLength(1)
    const tx = txs[0]!
    expect(calls).toHaveLength(1)
    const { body, key, txStatusAtCall } = calls[0]!
    expect(txStatusAtCall).toBe('pending')
    // Referência própria (UUID) gravada na transação: dev e o banco de teste usam as mesmas
    // credenciais do MP e geram os mesmos ids seriais; o id da transação colidiria entre ambientes.
    const reference = tx.mercadopago?.reference
    expect(reference).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
    expect(body.external_reference).toBe(reference)
    expect(key).toBe(reference)
    expect(body.payment_method_id).toBe('pix')
    expect(body.transaction_amount).toBe(118.5) // 2 × R$ 50,00 com 5% + SEDEX R$ 23,50 cheio
    // Qualidade do MP: nome na fatura do cartão e itens do pedido (antifraude).
    expect(body.statement_descriptor).toBe('LOJA 7 TOCO')
    expect(body.additional_info?.items).toEqual([
      {
        id: String(productID),
        title: 'Vela de sete dias',
        quantity: 2,
        unit_price: 50,
        category_id: 'others',
      },
      // Frete como item próprio: o MP não tem campo de frete na criação do pagamento.
      {
        id: 'frete-sedex',
        title: 'Frete Correios SEDEX',
        quantity: 1,
        unit_price: 23.5,
        category_id: 'others',
      },
    ])
    expect(body.payer).toMatchObject({
      email: BUYER_EMAIL,
      identification: { type: 'CPF', number: CPF },
    })
    // A validade não vai como data no pedido: a tradução manda a duração (orderMapping.ts),
    // e a data do pedido antigo mudaria a cada repetição da chamada.
    expect(body).not.toHaveProperty('date_of_expiration')
    expect(body).not.toHaveProperty('max_installments')
    expect(tx).toMatchObject({
      status: 'pending',
      amount: 11850,
      currency: 'BRL',
      paymentMethod: 'mercadopago',
    })
    expect(tx.mercadopago?.paymentId).toBe(paymentIdOf(calls[0]!.key))
    // Retrato do item: nome e preço unitário (centavos, sem o desconto do Pix) da compra.
    expect(
      tx.items?.map((i) => ({
        product: i.product,
        quantity: i.quantity,
        title: i.title,
        unitPrice: i.unitPrice,
      })),
    ).toEqual([{ product: productID, quantity: 2, title: 'Vela de sete dias', unitPrice: 5000 }])
    // Ao navegador, só a referência: o id da tentativa (que conta as vendas tentadas) e o do
    // pagamento no MP ficam no servidor.
    expect(result).not.toHaveProperty('transactionID')
    expect(result).not.toHaveProperty('paymentID')
    expect(result).toMatchObject({
      reference: tx.mercadopago!.reference,
      status: 'pending',
      pix: {
        qrCode: 'copia-e-cola',
        qrCodeBase64: 'aW1n',
        ticketUrl: 'https://mp/ticket',
        expiresAt: expect.any(String),
        // O valor que este Pix cobra (o da tentativa): o QR o mostra, não o resumo da tela.
        totalCents: 11850,
      },
      // O prazo gravado neste Pix (o da recotação do servidor): a tela o grava, como no Pix
      // reaberto, para o F5 não mandar outro prazo e cancelar este Pix.
      days: {
        prazoMin: tx.shipping!.minDays,
        prazoMax: tx.shipping!.maxDays,
        chegaAte: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      },
    })
    // A validade mostrada é a que o Mercado Pago devolveu (aqui, 1 h depois da criação).
    const expires = Date.parse((result as unknown as { pix: { expiresAt: string } }).pix.expiresAt)
    expect(expires - before).toBeGreaterThanOrEqual(60 * 60_000 - 5_000)
    expect(expires - before).toBeLessThanOrEqual(60 * 60_000 + 60_000)
  })

  test('retrato do item com variação: a tentativa grava o nome da variação (decisão 4 da parte 5)', async () => {
    const s = `${RUN}-${Math.random()}`.replace('.', '')
    const cor = await payload.create({
      collection: 'variantTypes',
      data: { name: `cor-${s}`, label: 'Cor' },
      context: { disableRevalidate: true },
    })
    const branca = await payload.create({
      collection: 'variantOptions',
      data: { variantType: cor.id, label: 'Branca', value: `branca-${s}` },
      context: { disableRevalidate: true },
    })
    const photo = await fakeMedia(payload)
    const product = await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image: photo }],
        title: 'Vela de sete dias',
        slug: `vela-cor-${s}`,
        _status: 'published',
        ...shippingData(),
        enableVariants: true,
        variantTypes: [cor.id],
        priceInBRLEnabled: true,
        priceInBRL: PRICE_CENTS,
      },
      context: { disableRevalidate: true },
    })
    const variant = await payload.create({
      collection: 'variants',
      data: {
        product: product.id,
        options: [branca.id],
        inventory: 3,
        priceInBRLEnabled: true,
        priceInBRL: PRICE_CENTS,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
    const { txs } = await initiate(PIX, [{ product: product.id, variant: variant.id, quantity: 1 }])
    expect(txs).toHaveLength(1)
    expect(txs[0]!.items?.map((i) => ({ title: i.title, variantTitle: i.variantTitle }))).toEqual([
      { title: 'Vela de sete dias', variantTitle: 'Cor: Branca' },
    ])
  })

  test('Pix: a validade mostrada é a data que o Mercado Pago devolveu, como veio', async () => {
    pixExpiry = () => '2031-03-04T05:06:07.000-04:00'
    const { result } = await initiate(PIX)
    expect(result).toMatchObject({ pix: { expiresAt: '2031-03-04T05:06:07.000-04:00' } })
  })

  test('Pix: sem a validade na resposta do Mercado Pago, vale a calculada aqui (agora + 1 h)', async () => {
    pixExpiry = () => undefined
    const before = Date.now()
    const { result } = await initiate(PIX)
    const expires = Date.parse((result as unknown as { pix: { expiresAt: string } }).pix.expiresAt)
    expect(expires - before).toBeGreaterThanOrEqual(60 * 60_000 - 5_000)
    expect(expires - before).toBeLessThanOrEqual(60 * 60_000 + 60_000)
  })

  test('prazo visto falso (99 dias) não muda nada: a transação grava o prazo que o servidor recotou', async () => {
    const { result, txs } = await initiate({
      ...PIX,
      shipping: { service: 'sedex', seenCents: 2350, seenMaxDays: 99 },
    })
    expect(result).toMatchObject({ status: 'pending' })
    expect(txs[0]!.shipping).toMatchObject({
      service: 'sedex',
      cents: 2350,
      minDays: 3,
      maxDays: 4,
    })
  })

  test('prazo recotado maior que o visto → 409 frete_mudou, nada criado no MP nem no banco', async () => {
    const { result, txs } = await initiate({
      ...PIX,
      shipping: { service: 'sedex', seenCents: 2350, seenMaxDays: 2 },
    })
    expect(result).toMatchObject({ error: true, status: 409, code: 'frete_mudou' })
    expect(calls).toHaveLength(0)
    expect(txs).toHaveLength(0)
  })

  test('data vista mais cedo que a recotada, com os mesmos dias → 409 frete_mudou, nada criado no MP nem no banco', async () => {
    const { result, txs } = await initiate({
      ...PIX,
      shipping: { service: 'sedex', seenCents: 2350, seenMaxDays: 4, seenChegaAte: '2020-01-02' },
    })
    expect(result).toMatchObject({ error: true, status: 409, code: 'frete_mudou' })
    expect(calls).toHaveLength(0)
    expect(txs).toHaveLength(0)
  })

  test('data vista falsa (bem no futuro) não muda nada: cobra, e a transação não guarda a data vista', async () => {
    const { result, txs } = await initiate({
      ...PIX,
      shipping: { service: 'sedex', seenCents: 2350, seenMaxDays: 4, seenChegaAte: '2099-01-01' },
    })
    expect(result).toMatchObject({ status: 'pending' })
    expect(JSON.stringify(txs[0])).not.toContain('2099-01-01')
  })

  test.each(['19/11/2026', '2026-13-40', 20261119, ''])(
    'data vista fora do formato (%j) → recusado antes de qualquer cobrança',
    async (seenChegaAte) => {
      const { result, txs } = await initiate({
        ...PIX,
        shipping: { service: 'sedex', seenCents: 2350, seenMaxDays: 4, seenChegaAte },
      })
      expect(result).toMatchObject({ error: true, status: 400 })
      expect(calls).toHaveLength(0)
      expect(txs).toHaveLength(0)
    },
  )

  test('frete de R$ 0,00 vindo do Melhor Envio: a loja não tem frete grátis (D-0066), nada é cobrado nem vai ao MP', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    melhorEnvio = () => Response.json([meService(1), meService(2, '0.00')])
    const { result, txs } = await initiate({
      ...PIX,
      shipping: { service: 'sedex', seenCents: 0 },
    })
    expect(result).toMatchObject({ error: true, status: 409, code: 'frete_nao_confirmado' })
    expect(calls).toHaveLength(0)
    expect(txs).toHaveLength(0)
  })

  test('erro antes de enviar o pagamento (banco fora ao ler o frete): 502, nada vai ao MP, e o registro não diz que o Mercado Pago falhou', async () => {
    const findGlobal = payload.findGlobal.bind(payload)
    vi.spyOn(payload, 'findGlobal').mockImplementation(async (args) => {
      if (args.slug === 'shipping') throw databaseError('57P01')
      return findGlobal(args)
    })
    const log = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    const { result, txs } = await initiate(PIX)
    expect(result).toMatchObject({
      error: true,
      status: 502,
      message: 'Não foi possível iniciar o pagamento. Tente de novo.',
    })
    expect(calls).toHaveLength(0)
    expect(txs).toHaveLength(0)
    expect(log.mock.calls.map(([entry]) => entry)).toEqual([
      {
        msg: 'Falha antes de enviar o pagamento ao Mercado Pago',
        transactionID: undefined,
        errorName: 'Error',
        code: '57P01',
      },
    ])
  })
  test('endereço de cobrança vindo do navegador não é gravado: o checkout só grava a entrega conferida', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 2 }], currency: 'BRL' },
    })
    const { result, txs } = await initiateOn(
      cart,
      PIX,
      {},
      {
        city: 'Texto qualquer do navegador',
        addressLine1: 'Rua X',
        country: 'BR',
      },
    )
    expect(result).toMatchObject({ status: 'pending' })
    expect(JSON.stringify(txs[0]!.billingAddress ?? {})).not.toContain('Texto qualquer')
    expect(txs[0]!.delivery).toMatchObject({ city: checkoutData().delivery.city })
  })

  test('cartão: total com frete sem desconto, parcelas pedidas e token; o emissor nunca vai ao Mercado Pago', async () => {
    const { result, txs } = await initiate({
      payment: {
        method: 'card',
        token: 'tok_1',
        paymentMethodID: 'master',
        issuerID: '24',
        installments: 3,
      },
      payer: { cpf: CPF },
    })
    const { body } = calls[0]!
    expect(body).toMatchObject({
      transaction_amount: 123.5, // 2 × R$ 50,00 + SEDEX R$ 23,50, sem desconto
      installments: 3,
      // O máximo sem juros para o valor (`installmentPlan`): vai na order (P-1125).
      max_installments: 3,
      token: 'tok_1',
      payment_method_id: 'master',
    })
    expect(body).not.toHaveProperty('date_of_expiration')
    // O emissor não tem campo na API de Orders e saiu do contrato: não vai.
    expect(body).not.toHaveProperty('issuer_id')
    expect(txs[0]).toMatchObject({ amount: 12350, status: 'pending' })
    expect(result).not.toHaveProperty('pix')
  })

  test('histórico: a criação e a resposta do MP entram com a origem `pagamento`, e as parcelas pedidas ficam na tentativa (P-1130)', async () => {
    const { txs } = await initiate({
      payment: { method: 'card', token: 'tok_1', paymentMethodID: 'master', installments: 3 },
      payer: { cpf: CPF },
    })
    const tx = txs[0]!
    expect(tx.mercadopago?.installments).toBe(3)
    const { docs } = await payload.find({
      collection: 'paymentEvents',
      depth: 0,
      sort: ['createdAt', 'id'],
      where: { transaction: { equals: tx.id } },
    })
    expect(
      docs.map(({ source, status, mpStatus, statusDetail, paymentId }) => ({
        source,
        status,
        mpStatus,
        statusDetail,
        paymentId,
      })),
    ).toEqual([
      {
        source: 'pagamento',
        status: 'pending',
        mpStatus: null,
        statusDetail: null,
        paymentId: null,
      },
      {
        source: 'pagamento',
        status: 'pending',
        mpStatus: 'approved',
        statusDetail: 'accredited',
        paymentId: paymentIdOf(calls[0]!.key),
      },
    ])
  })

  test('histórico: o MP recusa já na resposta → o evento do fechamento, com a origem `pagamento`', async () => {
    const { txs } = await initiate({
      ...CARD,
      payment: { ...CARD.payment, token: 'tok_rejected' },
    })
    const { docs } = await payload.find({
      collection: 'paymentEvents',
      depth: 0,
      sort: ['createdAt', 'id'],
      where: { transaction: { equals: txs[0]!.id } },
    })
    expect(docs.at(-1)).toMatchObject({
      source: 'pagamento',
      status: 'failed',
      mpStatus: 'rejected',
      statusDetail: 'cc_rejected_other_reason',
    })
  })

  test.each([
    ['Pix', { payment: { method: 'pix' } }, 'pending', undefined],
    [
      'cartão recusado',
      {
        payment: {
          method: 'card',
          token: 'tok_rejected',
          paymentMethodID: 'visa',
          installments: 1,
        },
      },
      'rejected',
      'banco',
    ],
  ])(
    'resposta do initiate traz reference e, na recusa, só a categoria do motivo (%s): a tela consulta o estado e escolhe a mensagem',
    async (_, paymentData, status, recusa) => {
      const { result, txs } = await initiate({ ...paymentData, payer: { cpf: CPF } })
      expect(result).toMatchObject({
        message: 'Pagamento iniciado.',
        reference: txs[0]!.mercadopago!.reference,
        status,
      })
      // O `status_detail` cru fica na tentativa (P-1132).
      expect(result).not.toHaveProperty('statusDetail')
      if (recusa) expect(result).toMatchObject({ recusa })
      else expect(result).not.toHaveProperty('recusa')
    },
  )

  test.each([
    [
      'parcelas acima do permitido',
      {
        payment: { method: 'card', token: 't', paymentMethodID: 'visa', installments: 4 },
        payer: { cpf: CPF },
      },
      'parcelas',
    ],
    ['CPF inválido', { payment: { method: 'pix' }, payer: { cpf: '11111111111' } }, 'CPF'],
    ['método desconhecido', { payment: { method: 'boleto' }, payer: { cpf: CPF } }, 'pagamento'],
  ])('%s: erro em PT-BR, nada criado, MP não chamado', async (_, data, word) => {
    const { result, txs } = await initiate(data)
    expect(result).toMatchObject({ error: true })
    expect(String(result.message)).toContain(word)
    expect(txs).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  const card = { method: 'card', token: 't', paymentMethodID: 'visa', installments: 1 }
  const CARD_DATA = 'Não foi possível ler os dados do cartão. Confira e tente de novo.'
  const INSTALLMENTS = 'Número de parcelas indisponível para este valor.'
  const METHOD = 'Forma de pagamento indisponível. Escolha Pix ou cartão.'
  const INVALID = 'Dados de pagamento inválidos.'
  test.each([
    ['sem payment', { payer: { cpf: CPF } }, METHOD],
    ['payment vazio', { payment: {}, payer: { cpf: CPF } }, METHOD],
    ['cartão sem token', { payment: { ...card, token: '' }, payer: { cpf: CPF } }, CARD_DATA],
    [
      'cartão sem bandeira',
      { payment: { ...card, paymentMethodID: '' }, payer: { cpf: CPF } },
      CARD_DATA,
    ],
    // Corpo forjado: a tentativa ficaria gravada como Pix (`isCard` decide por esse campo).
    [
      'cartão com "pix" como bandeira',
      { payment: { ...card, paymentMethodID: 'pix' }, payer: { cpf: CPF } },
      INVALID,
    ],
    [
      'parcelas em texto',
      { payment: { ...card, installments: '3' }, payer: { cpf: CPF } },
      INSTALLMENTS,
    ],
    [
      'parcelas fracionadas',
      { payment: { ...card, installments: 1.5 }, payer: { cpf: CPF } },
      INSTALLMENTS,
    ],
    ['sem payer', { payment: { method: 'pix' } }, 'Informe o CPF.'],
    ['payer sem CPF', { payment: { method: 'pix' }, payer: {} }, 'Informe o CPF.'],
    [
      'CPF inválido',
      { payment: { method: 'pix' }, payer: { cpf: '123' } },
      'Informe um CPF válido (11 números).',
    ],
    ['CPF em número', { payment: { method: 'pix' }, payer: { cpf: 12345678909 } }, INVALID],
    ['payer em texto', { payment: { method: 'pix' }, payer: 'x' }, INVALID],
    ['corpo vazio', null, INVALID],
  ])('%s: 400 com mensagem em PT-BR (nada do zod em inglês)', async (_, data, message) => {
    const { result, txs } = await initiate(data)
    expect(result).toMatchObject({ error: true, status: 400, message })
    expect(String(result.message)).not.toMatch(
      /\b(expected|received|invalid|too small|too big|required|input)\b/i,
    )
    expect(txs).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  // Compra só com conta (D-0036, R1): quem paga é a cliente logada, com o carrinho da conta.
  // A recusa vem antes do anti-robô, do frete e do Mercado Pago, e nada é gravado.
  describe('compra só com conta', () => {
    const LOGIN = 'Entre ou cadastre-se para finalizar a compra.'
    const NOT_YOURS = 'Este carrinho não é o da sua conta. Atualize a página para continuar.'
    const person = (roles: User['roles']) =>
      payload.create({
        collection: 'users',
        data: {
          email: `r1-${Date.now()}-${Math.random()}@exemplo.com.br`,
          password: 'senha-de-teste',
          roles,
        },
      })
    const cartOf = (customer?: number) =>
      payload.create({
        collection: 'carts',
        data: {
          ...(customer ? { customer } : {}),
          items: [{ product: productID, quantity: 1 }],
          currency: 'BRL',
        },
      })
    /** Nada aconteceu: sem tentativa, sem Turnstile, sem cotação e sem Mercado Pago. */
    const nothingDone = (txs: unknown[]) => {
      expect(txs).toHaveLength(0)
      expect(siteverified).toHaveLength(0)
      expect(quoted).toHaveLength(0)
      expect(calls).toHaveLength(0)
      expect(gatewayBuilt).toBe(0)
    }

    test('sem login (carrinho de convidado) → 401 `login`', async () => {
      const { result, txs } = await initiateOn(await cartOf(), PIX, {}, {}, null)
      expect(result).toEqual({ error: true, status: 401, message: LOGIN, code: 'login' })
      nothingDone(txs)
    })

    test('sem login, com o carrinho de uma conta → 401 `login`', async () => {
      const { result, txs } = await initiateOn(await cartOf(buyer.id), PIX, {}, {}, null)
      expect(result).toEqual({ error: true, status: 401, message: LOGIN, code: 'login' })
      nothingDone(txs)
    })

    test('logada com o carrinho de convidado (achado pelo segredo) → 403 `conta`', async () => {
      const { result, txs } = await initiateOn(await cartOf(), PIX, {}, {}, buyer)
      expect(result).toEqual({ error: true, status: 403, message: NOT_YOURS, code: 'conta' })
      nothingDone(txs)
    })

    test('logada com o carrinho de outra conta → 403 `conta`', async () => {
      const other = await person(['customer'])
      const { result, txs } = await initiateOn(await cartOf(other.id), PIX, {}, {}, buyer)
      expect(result).toEqual({ error: true, status: 403, message: NOT_YOURS, code: 'conta' })
      nothingDone(txs)
    })

    test('conta com o e-mail ainda não confirmado (D-0047), com o carrinho dela → 401 `login`', async () => {
      // Ela não entra antes do código; se uma sessão escapasse, o pagamento recusa mesmo assim.
      const pending = await person(['customer'])
      await payload.db.updateOne({
        collection: 'users',
        id: pending.id,
        data: { emailUnconfirmed: true },
      })
      const user = await payload.findByID({ collection: 'users', id: pending.id })
      const { result, txs } = await initiateOn(await cartOf(pending.id), PIX, {}, {}, user)
      expect(result).toEqual({ error: true, status: 401, message: LOGIN, code: 'login' })
      nothingDone(txs)
    })

    test('admin sem o papel de cliente, com o carrinho dele → 403 `conta`', async () => {
      // `admin` só: o papel fica o pedido.
      const admin = await person(['admin'])
      expect(admin.roles).toEqual(['admin'])
      const { result, txs } = await initiateOn(await cartOf(admin.id), PIX)
      expect(result).toEqual({ error: true, status: 403, message: NOT_YOURS, code: 'conta' })
      nothingDone(txs)
    })

    test('o e-mail do pedido é o da conta, nunca o que veio no corpo', async () => {
      const cart = await cartOf(buyer.id)
      const req = await createLocalReq({ user: buyer }, payload)
      req.headers = new Headers()
      req.data = withCheckout(PIX, PRICE_CENTS) as Record<string, unknown>
      const result = await adapter.initiatePayment({
        data: {
          cart: cart as never,
          currency: 'BRL',
          customerEmail: 'digitado@exemplo.com.br',
          billingAddress: {} as never,
        },
        req,
        transactionsSlug: 'transactions',
      })
      expect(result).toMatchObject({ status: 'pending' })
      expect(calls[0]!.body.payer).toMatchObject({ email: BUYER_EMAIL })
      const [tx] = (
        await payload.find({
          collection: 'transactions',
          depth: 0,
          where: { cart: { equals: cart.id } },
        })
      ).docs
      expect(tx!.customer).toBe(buyer.id)
      expect(tx!.customerEmail ?? null).toBeNull()
    })

    test('a dona trocada entre a conferência e a trava → 403 `conta`, nada criado', async () => {
      const cart = await cartOf(buyer.id)
      const other = await person(['customer'])
      const findOne = payload.db.findOne.bind(payload.db)
      // Logo depois de `buyerOf` conferir a dona, o carrinho passa para outra conta.
      vi.spyOn(payload.db, 'findOne').mockImplementationOnce(async (args) => {
        const found = await findOne(args)
        await payload.db.updateOne({
          collection: 'carts',
          where: { id: { equals: cart.id } },
          data: { customer: other.id },
        })
        return found
      })
      const { result, txs } = await initiateOn(cart, PIX, {}, {}, buyer)
      expect(result).toEqual({ error: true, status: 403, message: NOT_YOURS, code: 'conta' })
      expect(txs).toHaveLength(0)
      expect(calls).toHaveLength(0)
    })
  })

  test('sem estoque: erro em PT-BR, nada criado', async () => {
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } }, [
      { product: productID, quantity: 4 },
    ])
    expect(result).toMatchObject({
      error: true,
      message: 'Estoque insuficiente para um item do carrinho.',
    })
    expect(txs).toHaveLength(0)
  })

  test.each([
    [400, 'pedido inválido'],
    [401, 'credencial recusada'],
    // Recusa do cartão que o gateway não conseguiu ler: a order existe, recusada, sem cobrança.
    [402, 'pagamento recusado, sem o motivo'],
    // Só chega aqui com 429 em todas as chamadas: o gateway troca por um erro sem status
    // quando alguma chamada ficou sem resposta (a order poderia existir).
    [429, 'limite de chamadas em todas as chamadas'],
  ])(
    'MP recusou o pedido (%d, %s: nada foi cobrado lá): transação failed e mensagem sem detalhe interno',
    async (status) => {
      fail = Object.assign(new Error('detalhe interno do MP: token TEST-xyz'), { status })
      const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
      expect(txs[0]?.status).toBe('failed')
      expect(result).toMatchObject({
        error: true,
        message: 'Não foi possível iniciar o pagamento. Tente de novo.',
      })
      expect(JSON.stringify(result)).not.toContain('detalhe interno')
    },
  )

  test('MP recusou e gravar failed também falhou: resposta igual, log com o erro original e o da gravação', async () => {
    fail = Object.assign(new RangeError('recusa do MP'), { status: 400 })
    failFailedWrite(new TypeError('banco indisponível'))
    const log = vi.spyOn(payload.logger, 'error')
    const { result } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toMatchObject({
      error: true,
      status: 502,
      message: 'Não foi possível iniciar o pagamento. Tente de novo.',
    })
    const logged = JSON.stringify(log.mock.calls)
    expect(logged).toContain('RangeError')
    expect(logged).toContain('TypeError')
    expect(logged).not.toContain('recusa do MP')
  })

  test('MP recusou e gravar failed falhou no banco: os dois logs levam o nome e o código do erro, sem a mensagem', async () => {
    fail = Object.assign(new RangeError('recusa do MP'), { status: 400 })
    failFailedWrite(databaseError('57P01'))
    const log = vi.spyOn(payload.logger, 'error')
    const { txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(log.mock.calls.map(([entry]) => entry)).toEqual([
      {
        msg: 'Falha ao marcar a transação como failed',
        transactionID: txs[0]!.id,
        errorName: 'Error',
        code: '57P01',
      },
      {
        msg: 'Falha ao criar pagamento no Mercado Pago',
        transactionID: txs[0]!.id,
        errorName: 'RangeError',
      },
    ])
  })

  test('MP recusou, mas a tentativa já saiu de pendente no meio da criação: fica como está (P-1153)', async () => {
    fail = Object.assign(new RangeError('recusa do MP'), { status: 400 })
    duringCreate = async (reference) => {
      await payload.db.updateOne({
        collection: 'transactions',
        where: { 'mercadopago.reference': { equals: reference } },
        data: { status: 'cancelled' },
      })
    }
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toMatchObject({ error: true, status: 502 })
    expect(txs[0]?.status).toBe('cancelled')
  })

  test('MP criou o pagamento e a gravação no banco falhou com 4xx do Payload: transação fica pending (o webhook acha pela referência)', async () => {
    failPaymentWrite(Object.assign(new Error('validação do Payload'), { status: 400 }))
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(calls).toHaveLength(1) // o MP recebeu e criou
    expect(txs[0]?.status).toBe('pending')
    expect(result).toMatchObject({ error: true, status: 502 })
    // Pix: o cliente não viu o QR e pode tentar de novo; não é "sendo confirmado".
    expect(result).not.toHaveProperty('code')
    expect(result).not.toHaveProperty('details')
  })

  test('cartão: MP aprovou e a gravação no banco falhou → 502 `confirmando` (NÃO pagar de novo) com a referência desta tentativa (a tela espera por ela)', async () => {
    failPaymentWrite(new Error('banco indisponível'))
    const { result, txs } = await initiate(CARD)
    expect(calls).toHaveLength(1)
    expect(txs[0]?.status).toBe('pending')
    // Corpo inteiro: a mensagem manda não pagar de novo (nunca "tente de novo").
    expect(result).toEqual({
      error: true,
      status: 502,
      code: 'confirmando',
      details: { reference: txs[0]!.mercadopago!.reference },
      message:
        'Seu pagamento foi recebido pelo Mercado Pago, mas houve uma falha ao registrá-lo aqui. Não pague de novo: o pedido será confirmado em instantes.',
    })
  })

  // Auditoria do checkout, item 2.6: depois de uma recusa (nada cobrado), "foi recebido" é falso.
  test.each([
    ['recusou', 'tok_rejected'],
    ['cancelou', 'tok_cancelled'],
  ])(
    'cartão: MP %s e a gravação no banco falhou → 502 `confirmando` com "sendo confirmado", nunca "recebido"',
    async (_, token) => {
      failPaymentWrite(new Error('banco indisponível'))
      const { result, txs } = await initiate({ ...CARD, payment: { ...CARD.payment, token } })
      expect(calls).toHaveLength(1)
      expect(txs[0]?.status).toBe('pending')
      expect(result).toEqual({
        error: true,
        status: 502,
        code: 'confirmando',
        details: { reference: txs[0]!.mercadopago!.reference },
        message: CONFIRMING,
      })
    },
  )

  test('cartão com o desafio do 3DS e a gravação no banco falhou → a resposta traz o desafio, como sem a falha (a cliente não espera 40 min por nada)', async () => {
    failPaymentWrite(new Error('banco indisponível'))
    const logError = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiate({
      ...CARD,
      payment: { ...CARD.payment, token: 'tok_challenge' },
    })
    expect(calls).toHaveLength(1)
    // A tentativa segue pendente, sem o id: o estado da compra a acha pela referência.
    expect(txs[0]).toMatchObject({ status: 'pending' })
    expect(txs[0]?.mercadopago?.paymentId).toBeFalsy()
    expect(result).toEqual({
      message: 'Pagamento iniciado.',
      reference: txs[0]!.mercadopago!.reference,
      status: 'pending',
      desafio: { url: CHALLENGE_URL },
    })
    // A falha da gravação segue no log, só com a tentativa e o erro.
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Pagamento criado no Mercado Pago, mas não registrado na transação',
        transactionID: txs[0]!.id,
      }),
    )
  })

  // Sem a página do banco e com a gravação falhando: nada foi cobrado, então nunca "recebido". E
  // nunca o desafio sem página: a tentativa não gravou o id nem o motivo, e o próximo pagamento
  // não cancelaria o desafio; a tela espera esta tentativa ("sendo confirmado").
  test('desafio do 3DS sem URL e a gravação no banco falhou → "sendo confirmado" com a referência e o alerta, nunca "recebido"', async () => {
    failPaymentWrite(new Error('banco indisponível'))
    const logError = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiate({
      ...CARD,
      payment: { ...CARD.payment, token: 'tok_challenge_no_url' },
    })
    expect(result).toEqual({
      error: true,
      status: 502,
      code: 'confirmando',
      details: { reference: txs[0]!.mercadopago!.reference },
      message: CONFIRMING,
    })
    expect(logError).toHaveBeenCalledWith({
      msg: 'ALERTA: desafio do 3DS sem URL do Mercado Pago: a cliente não o vê',
      transactionID: txs[0]!.id,
    })
  })

  test('webhook pegou a transação antes de o initiate gravar a resposta do MP → o initiate não desfaz o que o webhook gravou', async () => {
    const updateOne = payload.db.updateOne.bind(payload.db)
    let raced = false
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      const mp = (args.data as { mercadopago?: { paymentId?: unknown } }).mercadopago
      if (!raced && args.collection === 'transactions' && mp?.paymentId) {
        raced = true
        // O webhook achou a transação pela referência e começou a liquidar.
        await updateOne({
          collection: 'transactions',
          where: { 'mercadopago.reference': { equals: calls[0]!.body.external_reference } },
          data: { status: 'processing', mercadopago: { paymentId: paymentIdOf(calls[0]!.key) } },
          options: { atomic: true },
        })
      }
      return updateOne(args)
    })
    const { result, txs } = await initiate(CARD)
    expect(raced).toBe(true)
    const paymentID = paymentIdOf(calls[0]!.key)
    expect(result).toMatchObject({
      message: 'Pagamento iniciado.',
      reference: txs[0]!.mercadopago!.reference,
    })
    expect(txs[0]).toMatchObject({ status: 'processing', mercadopago: { paymentId: paymentID } })
  })

  test.each([
    ['409 (conflito de idempotência: a repetição do SDK achou o pagamento)', 409],
    ['423 (chave de idempotência travada)', 423],
  ])('MP respondeu %s: o pagamento pode existir, transação fica pending', async (_, status) => {
    fail = Object.assign(new Error('idempotência'), { status })
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(txs[0]?.status).toBe('pending')
    expect(result).toMatchObject({ error: true, status: 502 })
  })

  test.each([
    // O `MPConnectionError` do SDK (rede, tempo esgotado) traz `status: 0`.
    ['queda de rede ou tempo esgotado (status 0, como o SDK lança)', { status: 0 }],
    ['erro do servidor do MP (500)', { status: 500 }],
    ['servidor do MP fora (503)', { status: 503 }],
    // O erro do gateway quando uma chamada ficou sem resposta e a última foi recusada,
    // quando o teto estourou ou quando o sucesso veio sem o id.
    ['erro sem status nenhum', {}],
  ])(
    'MP sem resposta definitiva (%s: o pagamento pode existir lá): transação fica pending para o webhook',
    async (_name, extra) => {
      fail = Object.assign(new Error('fetch failed'), extra)
      const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
      expect(txs[0]?.status).toBe('pending')
      expect(txs[0]?.mercadopago?.paymentId ?? null).toBeNull()
      // Repetir é seguro: a próxima tentativa reconcilia esta antes de cobrar de novo.
      expect(result).toMatchObject({
        error: true,
        message: 'Não foi possível confirmar o pagamento. Aguarde um instante e tente de novo.',
      })
    },
  )

  // A tela espera o "sendo confirmado" do cartão mais que o servidor espera antes de conferir a
  // tentativa (decisão do dono, 07/12/2026: 2 min 30 s); só então "Conferir".
  test('a espera do "sendo confirmado" na tela (Pix e cartão) passa da espera do servidor antes de conferir a tentativa anterior, com 30 s de folga', () => {
    expect(CONFIRMING_WAIT_MS).toBeGreaterThanOrEqual(PREVIOUS_ATTEMPT_GRACE_MS + 30_000)
  })

  // A recusa do MP na criação (4xx fora de 402/409/423/424): nada foi cobrado lá, "tente de novo"
  // é seguro. O 402 que o gateway não leu é a recusa do cartão, com o texto geral de recusa
  // (mercadopago-initiate-card.int.spec.ts).
  test.each([
    ['400 (pedido inválido)', 400],
    ['429 (muitas chamadas)', 429],
  ])(
    'cartão recusado na criação (%s) → a tentativa fecha e a tela pode tentar de novo, sem "sendo confirmado"',
    async (_name, status) => {
      fail = Object.assign(new Error('recusado'), { status })
      const { result, txs } = await initiate(CARD)
      expect(txs[0]?.status).toBe('failed')
      expect(result).toMatchObject({
        error: true,
        message: 'Não foi possível iniciar o pagamento. Tente de novo.',
      })
      expect(result).not.toHaveProperty('code')
    },
  )

  // Decisão do dono (07/12/2026): no cartão sem resposta do MP, nunca "tente de novo" (pode ter
  // cobrado): "sendo confirmado" com a referência, e a tela espera por esta tentativa.
  test.each([
    ['queda de rede ou tempo esgotado (status 0)', { status: 0 }],
    ['erro do servidor do MP (500)', { status: 500 }],
    ['servidor do MP fora (503)', { status: 503 }],
    ['409 (a repetição do SDK achou a order já criada)', { status: 409 }],
    ['423 (chave de idempotência travada)', { status: 423 }],
    ['424 (a order da chave falhou noutra chamada)', { status: 424 }],
    ['erro sem status nenhum', {}],
  ])(
    'cartão sem resposta definitiva do MP (%s) → "sendo confirmado" com a referência, nunca "tente de novo"',
    async (_name, extra) => {
      fail = Object.assign(new Error('fetch failed'), extra)
      const { result, txs } = await initiate(CARD)
      expect(txs[0]?.status).toBe('pending')
      expect(result).toEqual({
        error: true,
        status: 502,
        message: CONFIRMING,
        code: 'confirmando',
        details: { reference: txs[0]!.mercadopago!.reference },
      })
    },
  )

  test('erro antes de chamar o MP (banco fora do ar) → "Não foi possível iniciar o pagamento", MP não chamado', async () => {
    const create = payload.create.bind(payload)
    vi.spyOn(payload, 'create').mockImplementation((async (args: Parameters<typeof create>[0]) => {
      if (args.collection === 'transactions') throw new Error('banco indisponível')
      return create(args)
    }) as never)
    const { result, txs } = await initiate(PIX)
    expect(result).toMatchObject({
      error: true,
      status: 502,
      message: 'Não foi possível iniciar o pagamento. Tente de novo.',
    })
    expect(calls).toHaveLength(0)
    expect(txs).toHaveLength(0)
  })

  test('confirmação pelo navegador está desligada: o pedido nasce no webhook', async () => {
    const req = await createLocalReq({}, payload)
    await expect(
      adapter.confirmOrder({
        data: {},
        req,
        finalizeOrder: async () => ({}),
        transactionsSlug: 'transactions',
      } as never),
    ).rejects.toThrow(PaymentError)
  })
})
