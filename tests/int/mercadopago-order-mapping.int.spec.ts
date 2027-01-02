import { afterEach, describe, expect, test, vi } from 'vitest'

import { PAYMENT } from '@/lib/payment'
import {
  fromOrder,
  fromRefusalBody,
  pixAwaitingCode,
  toOrderBody,
} from '@/payments/mercadopago/orderMapping'

/**
 * A tradução entre a loja e a API de Orders do Mercado Pago. Os formatos das orders vêm
 * de respostas reais da conta de teste (05/12/2026, plano da migração, seção 7).
 */

/** O 3DS do cartão (D-0039): o desafio só quando o Mercado Pago vê risco. */
const THREE_DS = { validation: 'on_fraud_risk', liability_shift: 'required' }

/** Uma order como o Mercado Pago a devolve; `change` troca o que o caso precisa. */
const order = (change: Record<string, unknown> = {}, payment: Record<string, unknown> = {}) => ({
  id: 'ORDTST01M92WB9JP51KS4237KPQ2S0JM',
  type: 'online',
  processing_mode: 'automatic',
  external_reference: 'ref-1',
  total_amount: '36.05',
  total_paid_amount: '36.05',
  country_code: 'BRA',
  status: 'processed',
  status_detail: 'accredited',
  capture_mode: 'automatic_async',
  currency: 'BRL',
  transactions: {
    payments: [
      {
        id: 'PAY01M92WB9JP51KS4237KQ7A1B2C',
        amount: '36.05',
        paid_amount: '36.05',
        status: 'processed',
        status_detail: 'accredited',
        payment_method: { id: 'master', type: 'credit_card', installments: 1 },
        ...payment,
      },
    ],
  },
  ...change,
})

describe('order do Mercado Pago → pagamento que a loja lê (fromOrder)', () => {
  test.each([
    // order: status, detalhe | pagamento: status, detalhe | loja: status, detalhe
    ['processed', 'accredited', 'processed', 'accredited', 'approved', 'accredited'],
    [
      'action_required',
      'waiting_transfer',
      'action_required',
      'waiting_transfer',
      'pending',
      'waiting_transfer',
    ],
    ['created', 'created', 'created', 'created', 'pending', 'created'],
    ['processing', 'in_process', 'processing', 'in_process', 'in_process', 'in_process'],
    ['failed', 'failed', 'failed', 'rejected_by_issuer', 'rejected', 'rejected_by_issuer'],
    [
      'canceled',
      'canceled',
      'canceled',
      'canceled_transaction',
      'cancelled',
      'canceled_transaction',
    ],
    ['refunded', 'refunded', 'refunded', 'refunded', 'refunded', 'refunded'],
    ['charged_back', 'in_process', 'charged_back', 'in_process', 'charged_back', 'in_process'],
    // Os outros pares da documentação (status da order e da transação, lidos em 05/12/2026).
    [
      'processed',
      'partially_refunded',
      'processed',
      'partially_refunded',
      'approved',
      'partially_refunded',
    ],
    [
      'action_required',
      'waiting_payment',
      'action_required',
      'waiting_payment',
      'pending',
      'waiting_payment',
    ],
    [
      'action_required',
      'waiting_capture',
      'action_required',
      'waiting_capture',
      'pending',
      'waiting_capture',
    ],
    [
      'action_required',
      'waiting_retry',
      'action_required',
      'waiting_retry',
      'pending',
      'waiting_retry',
    ],
    [
      'action_required',
      'waiting_payment',
      'action_required',
      'pending_challenge',
      'pending',
      'pending_challenge',
    ],
    [
      'processing',
      'in_process',
      'processing',
      'pending_review_manual',
      'in_process',
      'pending_review_manual',
    ],
    ['processing', 'in_process', 'processing', 'in_review', 'in_process', 'in_review'],
    ['in_review', 'in_review', 'in_review', 'in_review', 'in_process', 'in_review'],
    ['charged_back', 'settled', 'charged_back', 'settled', 'charged_back', 'settled'],
    ['charged_back', 'reimbursed', 'charged_back', 'reimbursed', 'charged_back', 'reimbursed'],
  ])(
    'order %s/%s (pagamento %s/%s) → %s/%s',
    (status, statusDetail, paymentStatus, paymentDetail, expected, expectedDetail) => {
      const payment = fromOrder(
        order(
          { status, status_detail: statusDetail },
          { status: paymentStatus, status_detail: paymentDetail },
        ),
      )
      expect(payment.status).toBe(expected)
      expect(payment.status_detail).toBe(expectedDetail)
    },
  )

  const pix = { id: 'pix', type: 'bank_transfer' }

  test.each([
    ['canceled', 'expired', 'canceled', 'expired'],
    ['failed', 'expired', 'failed', 'expired'],
    ['canceled', 'expired', 'canceled', 'canceled_transaction'],
    // O "vencido" só no pagamento: a order ainda diz só que falhou ou foi cancelada.
    ['failed', 'failed', 'expired', 'expired'],
    ['canceled', 'canceled', 'expired', 'expired'],
    // `expired` como status da própria order: a página "Status da order" não o lista, mas a
    // busca de orders de teste o aceita como filtro (05/12/2026). Vencida não se paga mais:
    // contar como cobrança travaria o carrinho em "sendo confirmado".
    ['expired', 'expired', 'expired', 'expired'],
    ['expired', 'expired', 'action_required', 'waiting_transfer'],
  ])(
    'Pix vencido (order %s/%s, pagamento %s/%s) → cancelled/expired, que a loja fecha como vencido',
    (status, statusDetail, paymentStatus, paymentDetail) => {
      const payment = fromOrder(
        order(
          { status, status_detail: statusDetail },
          { status: paymentStatus, status_detail: paymentDetail, payment_method: pix },
        ),
      )
      expect(payment).toMatchObject({ status: 'cancelled', status_detail: 'expired' })
    },
  )

  test.each([
    ['failed', 'expired', 'failed', 'expired'],
    ['failed', 'failed', 'expired', 'expired'],
    ['canceled', 'expired', 'canceled', 'expired'],
    ['canceled', 'canceled', 'expired', 'expired'],
    ['canceled', 'expired', 'canceled', 'canceled_transaction'],
    ['expired', 'expired', 'expired', 'expired'],
  ])(
    'cartão que o Mercado Pago encerra por tempo (order %s/%s, pagamento %s/%s) é recusa, nunca "Pix vencido"',
    (status, statusDetail, paymentStatus, paymentDetail) => {
      const payment = fromOrder(
        order(
          { status, status_detail: statusDetail },
          { status: paymentStatus, status_detail: paymentDetail },
        ),
      )
      expect(payment).toMatchObject({ status: 'rejected', status_detail: 'expired' })
    },
  )

  test('Pix pendente não é vencido só por ter a palavra no detalhe de outro estado', () => {
    const payment = fromOrder(
      order(
        { status: 'action_required', status_detail: 'expired' },
        { status: 'action_required', status_detail: 'expired', payment_method: pix },
      ),
    )
    expect(payment.status).toBe('pending')
  })

  test('status desconhecido passa como veio: fora da lista dos que não cobram, conta como cobrança', () => {
    const payment = fromOrder(order({ status: 'novo_status', status_detail: 'algo' }, {}))
    expect(payment.status).toBe('novo_status')
  })

  test.each(['constructor', '__proto__', 'toString', 'hasOwnProperty'])(
    'status com nome de propriedade interna de objeto (%s) também passa como texto',
    (status) => {
      expect(fromOrder(order({ status })).status).toBe(status)
    },
  )

  test('os casos de contestação da order (C2): só o número do caso, conferido', () => {
    const disputed = {
      ...order({ status: 'charged_back', status_detail: 'in_process' }),
    }
    const read = fromOrder({
      ...disputed,
      transactions: {
        ...disputed.transactions,
        chargebacks: [
          { id: 'CBK01', transaction_id: 'PAY01', case_id: '123456789', status: 'in_process' },
          { id: 'CBK02', case_id: 987654321, status: 'settled' },
          { id: 'CBK03', case_id: '12/../users/me' },
          { id: 'CBK04' },
          'torto',
          { case_id: '123456789' },
        ],
      },
    } as never)
    // O status do caso na order vai junto: é ele que diz que a contestação terminou.
    expect(read.chargebacks).toEqual([
      { caseId: '123456789', status: 'in_process' },
      { caseId: '987654321', status: 'settled' },
    ])
    // Os tortos e os sem número contam, para a contestação não parecer lida inteira.
    expect(read.chargebacksUnread).toBe(3)
    expect(fromOrder(order()).chargebacks).toBeUndefined()
    expect(fromOrder(order()).chargebacksUnread).toBeUndefined()
  })

  test('o status do caso: só um texto curto passa, e o mesmo caso com outro status não conta como lido', () => {
    const disputed = order({ status: 'charged_back', status_detail: 'in_process' })
    const withCases = (chargebacks: unknown[]) =>
      fromOrder({ ...disputed, transactions: { ...disputed.transactions, chargebacks } } as never)
    expect(
      withCases([
        { case_id: '1', status: 'IN PROCESS' },
        { case_id: '2', status: 'a'.repeat(41) },
        { case_id: '3', status: 7 },
      ]).chargebacks,
    ).toEqual([{ caseId: '1' }, { caseId: '2' }, { caseId: '3' }])
    // O item sem status não diz nada: vale o status do outro.
    const filled = withCases([{ case_id: '1' }, { case_id: '1', status: 'reimbursed' }])
    expect(filled.chargebacks).toEqual([{ caseId: '1', status: 'reimbursed' }])
    expect(filled.chargebacksUnread).toBeUndefined()
    // Com dois status, o caso fica sem nenhum: o 1º não pode decidir a contestação.
    const conflict = withCases([
      { case_id: '1', status: 'reimbursed' },
      { case_id: '1', status: 'settled' },
      { case_id: '1', status: 'reimbursed' },
    ])
    expect(conflict.chargebacks).toEqual([{ caseId: '1' }])
    expect(conflict.chargebacksUnread).toBe(2)
  })

  test('sem o detalhe do pagamento, vale o da order', () => {
    const payment = fromOrder(
      order({ status: 'failed', status_detail: 'failed' }, { status_detail: undefined }),
    )
    expect(payment).toMatchObject({ status: 'rejected', status_detail: 'failed' })
  })

  test('id da order, referência, valor em reais, moeda, meio e parcelas', () => {
    const payment = fromOrder(
      order({}, { payment_method: { id: 'visa', type: 'credit_card', installments: 3 } }),
    )
    expect(payment).toMatchObject({
      id: 'ORDTST01M92WB9JP51KS4237KPQ2S0JM',
      external_reference: 'ref-1',
      transaction_amount: 36.05,
      currency_id: 'BRL',
      payment_method_id: 'visa',
      installments: 3,
    })
  })

  test('a última mudança da order (a Orders não tem `date_approved`): vale como a hora da aprovação', () => {
    const payment = fromOrder(order({ last_updated_date: '2026-12-11T09:12:24.943Z' }))
    expect(payment.date_last_updated).toBe('2026-12-11T09:12:24.943Z')
    expect(fromOrder(order()).date_last_updated).toBeUndefined()
  })

  test('o total pago da order (com juros, se houver), nunca o `paid_amount` do pagamento', () => {
    const payment = fromOrder(
      order({ total_amount: '100.00', total_paid_amount: '100.00' }, { paid_amount: '99.99' }),
    )
    expect(payment.total_paid_amount).toBe(100)
    expect(fromOrder(order({ total_paid_amount: '33.37' })).total_paid_amount).toBe(33.37)
  })

  test.each([undefined, '', 'abc', '12,50'])(
    'total pago ilegível (%j) → sem total pago',
    (paid) => {
      expect(fromOrder(order({ total_paid_amount: paid })).total_paid_amount).toBeUndefined()
    },
  )

  test.each([
    ['36.050', 36.05],
    ['36.0500', 36.05],
    ['100.000', 100],
    ['36.5', 36.5],
    ['36', 36],
  ])('valor com mais ou menos casas (%s) → centavos exatos (%d)', (text, value) => {
    const payment = fromOrder(order({ total_amount: text, total_paid_amount: text }))
    expect(payment.transaction_amount).toBe(value)
    expect(payment.total_paid_amount).toBe(value)
  })

  test.each(['36.051', '36.0501', '0.001'])(
    'fração de centavo (%s) → sem valor (a conferência da loja reprova, nunca arredonda)',
    (text) => {
      const payment = fromOrder(order({ total_amount: text, total_paid_amount: text }))
      expect(payment.transaction_amount).toBeUndefined()
      expect(payment.total_paid_amount).toBeUndefined()
    },
  )

  test.each([
    ['partially_refunded', 'accredited', true],
    ['accredited', 'partially_refunded', true],
    ['accredited', 'accredited', undefined],
  ])(
    'order processada com detalhe %s (pagamento %s) → estorno parcial: %s',
    (orderDetail, paymentDetail, partial) => {
      const payment = fromOrder(
        order(
          { status: 'processed', status_detail: orderDetail },
          { status: 'processed', status_detail: paymentDetail },
        ),
      )
      expect(payment.status).toBe('approved')
      expect(payment.partially_refunded).toBe(partial)
    },
  )

  // A documentação dá o parcial de 2 jeitos: `processed`/`partially_refunded` (página "Status da order")
  // e `processed`/`refunded` (o exemplo da resposta de `POST /v1/orders/{id}/refund` com valor). E a
  // marca de parcial numa order dita `refunded` não prova que o valor inteiro voltou.
  test.each([
    ['processed', 'partially_refunded', 'processed', 'partially_refunded'],
    ['processed', 'partially_refunded', 'processed', 'accredited'],
    ['processed', 'refunded', 'processed', 'refunded'],
    ['processed', 'refunded', 'processed', 'accredited'],
    ['processed', 'accredited', 'processed', 'refunded'],
    ['refunded', 'partially_refunded', 'refunded', 'refunded'],
    ['refunded', 'refunded', 'refunded', 'partially_refunded'],
    ['refunded', 'refunded', 'processed', 'partially_refunded'],
  ])(
    'order %s/%s com o pagamento %s/%s → parte devolvida: aprovado, nunca reembolso inteiro',
    (status, detail, paymentStatus, paymentDetail) => {
      expect(
        fromOrder(
          order(
            { status, status_detail: detail },
            { status: paymentStatus, status_detail: paymentDetail },
          ),
        ),
      ).toMatchObject({
        status: 'approved',
        status_detail: 'partially_refunded',
        partially_refunded: true,
      })
    },
  )

  test('order e pagamento refunded/refunded → o reembolso inteiro, sem a marca de parcial', () => {
    const whole = { status: 'refunded', status_detail: 'refunded' }
    const payment = fromOrder(order(whole, whole))
    expect(payment).toMatchObject(whole)
    expect(payment.partially_refunded).toBeUndefined()
  })

  test('parcelado com juros do comprador: o valor é o que a loja cobrou, não o total pago', () => {
    const payment = fromOrder(order({ total_amount: '30.00', total_paid_amount: '33.37' }))
    expect(payment.transaction_amount).toBe(30)
  })

  test.each([undefined, '', 'abc', '12,50'])(
    'total ilegível (%j) → sem valor (a conferência de valor da loja reprova)',
    (total) => {
      expect(fromOrder(order({ total_amount: total })).transaction_amount).toBeUndefined()
    },
  )

  test('Pix pendente: QR, copia e cola, link e validade', () => {
    const payment = fromOrder(
      order(
        { status: 'action_required', status_detail: 'waiting_transfer' },
        {
          status: 'action_required',
          status_detail: 'waiting_transfer',
          date_of_expiration: '2026-12-05T11:40:57.302+00:00',
          expiration_time: 'PT1H',
          payment_method: {
            id: 'pix',
            type: 'bank_transfer',
            qr_code: '00020126580014br.gov.bcb.pix',
            qr_code_base64: 'iVBORw0KGgo=',
            ticket_url: 'https://www.mercadopago.com.br/payments/1/ticket',
          },
        },
      ),
    )
    expect(payment).toMatchObject({
      status: 'pending',
      payment_method_id: 'pix',
      date_of_expiration: '2026-12-05T11:40:57.302+00:00',
      point_of_interaction: {
        transaction_data: {
          qr_code: '00020126580014br.gov.bcb.pix',
          qr_code_base64: 'iVBORw0KGgo=',
          ticket_url: 'https://www.mercadopago.com.br/payments/1/ticket',
        },
      },
    })
  })

  describe('desafio do 3DS (D-0039; doc "3DS 2.0" da API de Orders, 15/12/2026)', () => {
    /** A URL do desafio no formato da documentação (a de teste é do Mercado Pago argentino). */
    const URL_AR =
      'https://www.mercadopago.com.ar/auth/card/validation/pages/remedies/019ada0a-fe1f-7a82-ba1a-1ccb4e0232e7?display_mode=self_hosted&guest_token=0661345a-e0e1-4c09-aff9-b7929ca9a24a'
    const challenged = (url: unknown, change: Record<string, unknown> = {}) =>
      order(
        {
          status: 'action_required',
          status_detail: 'pending_challenge',
          total_paid_amount: '0.00',
          ...change,
        },
        {
          status: 'action_required',
          status_detail: 'pending_challenge',
          paid_amount: null,
          payment_method: {
            id: 'master',
            type: 'credit_card',
            installments: 1,
            transaction_security: { url, validation: 'on_fraud_risk', liability_shift: 'required' },
          },
        },
      )

    test('`action_required`/`pending_challenge`: pendente, com a URL do desafio', () => {
      expect(fromOrder(challenged(URL_AR))).toMatchObject({
        status: 'pending',
        status_detail: 'pending_challenge',
        challenge_url: URL_AR,
      })
      const br = 'https://www.mercadopago.com.br/auth/card/validation/pages/remedies/abc'
      expect(fromOrder(challenged(br)).challenge_url).toBe(br)
      const com = 'https://www.mercadopago.com/auth/card/validation/pages/remedies/abc'
      expect(fromOrder(challenged(com)).challenge_url).toBe(com)
    })

    test.each([
      ['sem URL', undefined],
      ['vazia', ''],
      ['sem https', 'http://www.mercadopago.com.br/auth/card/validation'],
      ['outro site com o nome no começo', 'https://www.mercadopago.com.br.example.com/x'],
      ['outro site com o nome no caminho', 'https://example.com/www.mercadopago.com.br'],
      ['parecido', 'https://www.fakemercadopago.com.br/x'],
      // só os países que a loja usa ou a documentação mostra (o Brasil, o .com e o argentino)
      ['de outro país', 'https://www.mercadopago.com.mx/x'],
      ['de um país sem o Mercado Pago', 'https://www.mercadopago.com.zz/x'],
      ['com usuário', 'https://x@www.mercadopago.com.br/x'],
      ['com porta', 'https://www.mercadopago.com.br:8443/x'],
      ['script', 'javascript:alert(1)'],
      ['não é texto', 42],
    ])('URL do desafio %s: não vai à tela (só uma página https do Mercado Pago)', (_, url) => {
      const payment = fromOrder(challenged(url))
      expect(payment).toMatchObject({ status: 'pending', status_detail: 'pending_challenge' })
      expect(payment).not.toHaveProperty('challenge_url')
    })

    test('a URL só vale com o desafio pendente: aprovada ou recusada depois dele, nada de desafio', () => {
      for (const [status, detail] of [
        ['processed', 'accredited'],
        ['failed', 'cc_rejected_3ds_challenge'],
        ['canceled', 'expired'],
      ]) {
        const payment = fromOrder(challenged(URL_AR, { status, status_detail: detail }))
        expect(payment).not.toHaveProperty('challenge_url')
      }
    })
  })

  test('cartão não traz dados de Pix', () => {
    expect(fromOrder(order()).point_of_interaction).toBeUndefined()
  })

  test.each([{}, { transactions: {} }, { transactions: { payments: [] } }])(
    'order sem pagamento dentro (%j): não quebra, vale o que a order traz',
    (change) => {
      const payment = fromOrder({
        id: 'ORD1',
        status: 'processing',
        status_detail: 'in_process',
        ...change,
      })
      expect(payment).toMatchObject({
        id: 'ORD1',
        status: 'in_process',
        status_detail: 'in_process',
      })
      expect(payment.payment_method_id).toBeUndefined()
    },
  )
})

/** O corpo que o `initiatePayment` monta hoje (formato da API de Payments). */
const cardBody = () => ({
  transaction_amount: 36.05,
  description: 'Compra na 7 Toco',
  external_reference: 'ref-1',
  statement_descriptor: 'SETETOCO',
  additional_info: {
    items: [
      { id: '12', title: 'Vela 7 dias', quantity: 2, unit_price: 12.45, category_id: 'others' },
      {
        id: 'frete-pac',
        title: 'Frete Correios PAC',
        quantity: 1,
        unit_price: 11.15,
        category_id: 'others',
      },
    ],
    payer: {
      first_name: 'Maria',
      last_name: 'da Silva',
      phone: { area_code: '11', number: '987654321' },
      address: {
        zip_code: '01310100',
        street_name: 'Avenida Paulista',
        street_number: '1000',
        neighborhood: 'Bela Vista',
        city_name: 'São Paulo',
        state_name: 'SP',
      },
    },
    shipments: {
      receiver_address: {
        zip_code: '01310100',
        street_name: 'Avenida Paulista',
        street_number: '1000',
        neighborhood: 'Bela Vista',
        city_name: 'São Paulo',
        state_name: 'SP',
      },
    },
  },
  installments: 3,
  payer: {
    email: 'maria@example.com',
    first_name: 'Maria',
    last_name: 'da Silva',
    identification: { type: 'CPF', number: '12345678909' },
  },
  payment_method_id: 'master',
  token: 'token-do-cartao',
  issuer_id: 24,
})

const pixBody = (change: Record<string, unknown> = {}) => {
  const { token: _token, issuer_id: _issuer, ...rest } = cardBody()
  return {
    ...rest,
    installments: 1,
    payment_method_id: 'pix',
    date_of_expiration: '2026-12-05T08:40:57.000-03:00',
    ...change,
  }
}

/**
 * O Pix criado sem código (P-1106): a order nasce `processing`/`in_process`, "sem informações",
 * e o código chega depois (doc "Pix" da API de Orders, lida em 17/12/2026). A tradução junta
 * esse caso com a análise (`in_process` para a loja); só aqui se separa um do outro: a análise
 * pode virar pago, o Pix sendo gerado ainda nem foi mostrado.
 */
describe('Pix sendo gerado, sem código ainda (pixAwaitingCode)', () => {
  /** A tentativa de Pix gravada na criação, antes de qualquer resposta do Mercado Pago. */
  const PIX_SENT = { paymentMethodId: 'pix' }
  /** A order recém-criada sem nada do meio de pagamento, como a documentação descreve. */
  const generating = (payment: Record<string, unknown> = {}) =>
    fromOrder(
      order(
        { status: 'processing', status_detail: 'in_process' },
        {
          status: 'processing',
          status_detail: 'in_process',
          payment_method: undefined,
          ...payment,
        },
      ),
    )

  test('order processing/in_process sem código e sem o meio: gerando, pelo meio gravado na tentativa', () => {
    const payment = generating()
    expect(payment.status).toBe('in_process')
    expect(payment.payment_method_id).toBeUndefined()
    expect(pixAwaitingCode(payment, PIX_SENT)).toBe(true)
  })

  test('o mesmo, sem o detalhe no pagamento (vale o da order): gerando', () => {
    expect(pixAwaitingCode(generating({ status_detail: undefined }), PIX_SENT)).toBe(true)
  })

  test('com o meio Pix na order e ainda sem código: gerando', () => {
    const payment = generating({ payment_method: { id: 'pix', type: 'bank_transfer' } })
    expect(pixAwaitingCode(payment, PIX_SENT)).toBe(true)
    // O meio da order vale mais que o da tentativa.
    expect(pixAwaitingCode(payment, {})).toBe(true)
  })

  test('tentativa de cartão em processing: nunca é Pix sendo gerado (é cartão em análise)', () => {
    expect(pixAwaitingCode(generating(), { paymentMethodId: 'master' })).toBe(false)
    expect(pixAwaitingCode(generating(), {})).toBe(false)
    expect(pixAwaitingCode(generating(), null)).toBe(false)
    expect(
      pixAwaitingCode(
        generating({ payment_method: { id: 'master', type: 'credit_card' } }),
        PIX_SENT,
      ),
    ).toBe(false)
  })

  test.each([
    // A análise e a revisão manual podem virar pagas: continuam "em análise".
    ['processing', 'in_process', 'processing', 'in_review'],
    ['processing', 'in_process', 'processing', 'pending_review_manual'],
    // A order em análise: o Pix pago no instante do cancelamento.
    ['in_review', 'in_review', 'in_review', 'in_review'],
    ['in_review', 'in_review', 'processing', 'in_process'],
  ])(
    'order %s/%s (pagamento %s/%s): em análise, nunca "gerando"',
    (status, statusDetail, paymentStatus, paymentDetail) => {
      const payment = fromOrder(
        order(
          { status, status_detail: statusDetail },
          {
            status: paymentStatus,
            status_detail: paymentDetail,
            payment_method: { id: 'pix', type: 'bank_transfer' },
          },
        ),
      )
      expect(payment.status).toBe('in_process')
      expect(pixAwaitingCode(payment, PIX_SENT)).toBe(false)
    },
  )

  test('com o código: não é mais "gerando", nem em processing', () => {
    const payment = generating({
      payment_method: {
        id: 'pix',
        type: 'bank_transfer',
        qr_code: '000201',
        qr_code_base64: 'aW1n',
      },
    })
    expect(pixAwaitingCode(payment, PIX_SENT)).toBe(false)
  })

  test('a resposta da criação sem código já gravada (`in_process`): continua gerando', () => {
    expect(
      pixAwaitingCode(generating(), { paymentMethodId: 'pix', statusDetail: 'in_process' }),
    ).toBe(true)
  })

  test.each(['waiting_transfer', 'accredited', 'in_review'])(
    'a tentativa já gravou outro detalhe (%s, o código já foi mostrado): a leitura sem código não volta a "gerando"',
    (statusDetail) => {
      expect(pixAwaitingCode(generating(), { paymentMethodId: 'pix', statusDetail })).toBe(false)
    },
  )

  test.each([
    ['só o copia e cola', { qr_code: '000201' }],
    ['só a imagem', { qr_code_base64: 'aW1n' }],
    ['só o link', { ticket_url: 'https://www.mercadopago.com.br/payments/1/ticket' }],
  ])('código pela metade (%s): ainda gerando, a tela só mostra o código inteiro', (_, parts) => {
    const payment = generating({ payment_method: { id: 'pix', type: 'bank_transfer', ...parts } })
    expect(pixAwaitingCode(payment, PIX_SENT)).toBe(true)
  })

  test.each([
    ['action_required', 'waiting_transfer'],
    ['processed', 'accredited'],
    ['failed', 'failed'],
    ['canceled', 'canceled'],
  ])('order %s/%s sem código: não é "gerando"', (status, statusDetail) => {
    const payment = fromOrder(
      order(
        { status, status_detail: statusDetail },
        { status, status_detail: statusDetail, payment_method: undefined },
      ),
    )
    expect(pixAwaitingCode(payment, PIX_SENT)).toBe(false)
  })
})

describe('corpo de ida: do formato da loja para a API de Orders (toOrderBody)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  test('cartão: order online automática, valor em texto, token, parcelas, nome na fatura, itens, comprador e entrega', () => {
    expect(toOrderBody(cardBody())).toEqual({
      type: 'online',
      processing_mode: 'automatic',
      capture_mode: 'automatic_async',
      total_amount: '36.05',
      external_reference: 'ref-1',
      description: 'Compra na 7 Toco',
      payer: {
        email: 'maria@example.com',
        first_name: 'Maria',
        last_name: 'da Silva',
        identification: { type: 'CPF', number: '12345678909' },
        phone: { area_code: '11', number: '987654321' },
        address: {
          zip_code: '01310100',
          street_name: 'Avenida Paulista',
          street_number: '1000',
          neighborhood: 'Bela Vista',
          city: 'São Paulo',
          state: 'SP',
        },
      },
      items: [
        {
          external_code: '12',
          title: 'Vela 7 dias',
          quantity: 2,
          unit_price: '12.45',
          category_id: 'others',
        },
        {
          external_code: 'frete-pac',
          title: 'Frete Correios PAC',
          quantity: 1,
          unit_price: '11.15',
          category_id: 'others',
        },
      ],
      shipment: {
        address: {
          zip_code: '01310100',
          street_name: 'Avenida Paulista',
          street_number: '1000',
          neighborhood: 'Bela Vista',
          city: 'São Paulo',
          state: 'SP',
        },
      },
      config: { online: { transaction_security: THREE_DS } },
      transactions: {
        payments: [
          {
            amount: '36.05',
            payment_method: {
              id: 'master',
              type: 'credit_card',
              token: 'token-do-cartao',
              installments: 3,
              statement_descriptor: 'SETETOCO',
            },
          },
        ],
      },
    })
  })

  test('cartão: o máximo de parcelas e o "sem juros" vão na order (a loja paga os juros até o máximo, P-1125)', () => {
    expect(toOrderBody({ ...cardBody(), max_installments: 3 }).config).toEqual({
      online: { transaction_security: THREE_DS },
      payment_method: {
        max_installments: 3,
        installments: { interest_free: { type: 'range', values: [1, 3] } },
      },
    })
    // Sem o máximo (quem chama sempre o manda no cartão), só o 3DS.
    expect(toOrderBody(cardBody()).config).toEqual({ online: { transaction_security: THREE_DS } })
  })

  test('cartão: 3DS quando o Mercado Pago vê risco e captura automática (D-0039; doc "3DS 2.0" da API de Orders)', () => {
    const body = toOrderBody(cardBody())
    // `liability_shift` só vai com o 3DS ligado, e `required` é o único valor aceito.
    expect(body.config?.online?.transaction_security).toEqual({
      validation: 'on_fraud_risk',
      liability_shift: 'required',
    })
    // Com o desafio, a order fica `action_required`/`pending_challenge`; aprovada, `processed`
    // (com `manual`, ficaria esperando a captura).
    expect(body.capture_mode).toBe('automatic_async')
  })

  test('Pix: sem parcelas, sem 3DS e sem captura, mesmo se o máximo vier', () => {
    const body = toOrderBody(pixBody({ max_installments: 3 }))
    expect(body).not.toHaveProperty('config')
    expect(body).not.toHaveProperty('capture_mode')
  })

  test('Pix: transferência, validade como duração (a do PAYMENT), sem token nem parcelas', () => {
    const body = toOrderBody(pixBody({ transaction_amount: 36.05 }))
    expect(body.transactions).toEqual({
      payments: [
        {
          amount: '36.05',
          expiration_time: 'PT60M',
          payment_method: { id: 'pix', type: 'bank_transfer', statement_descriptor: 'SETETOCO' },
        },
      ],
    })
    // O texto acima é o que vai ao Mercado Pago. Ele vem do PAYMENT: se a validade mudar,
    // este teste falha e obriga a conferir o novo valor (a Orders pede minutos inteiros,
    // no mínimo 30).
    expect(PAYMENT.pixExpirationMinutes).toBe(60)
    expect(Number.isInteger(PAYMENT.pixExpirationMinutes)).toBe(true)
    expect(PAYMENT.pixExpirationMinutes).toBeGreaterThanOrEqual(30)
    // A data absoluta do formato antigo não vai: mudaria a cada repetição da chamada.
    expect(JSON.stringify(body)).not.toContain('2026-12-05')
  })

  test.each([
    [30, '30.00'],
    [36.05, '36.05'],
    [0.1 + 0.2, '0.30'],
    [1234.5, '1234.50'],
  ])('valor %d → texto %s, na order e no pagamento', (amount, text) => {
    const { items: _items, ...additional } = cardBody().additional_info
    const body = toOrderBody({
      ...cardBody(),
      transaction_amount: amount,
      additional_info: additional,
    })
    expect(body.total_amount).toBe(text)
    expect(body.transactions?.payments?.[0]?.amount).toBe(text)
  })

  test('itens que não somam o total (Pix com desconto) não vão: o Mercado Pago recusaria a order (400)', () => {
    // 2 × 12,45 + 11,15 = 36,05; com o desconto do Pix a cobrança é 34,81.
    const body = toOrderBody(pixBody({ transaction_amount: 34.81 }))
    expect(body.items).toBeUndefined()
    expect(body.total_amount).toBe('34.81')
    // O resto dos dados do comprador e da entrega continua indo.
    expect(body.shipment?.address?.zip_code).toBe('01310100')
    expect(body.payer?.phone).toEqual({ area_code: '11', number: '987654321' })
  })

  test('itens que somam o total vão, mesmo com centavos quebrados na conta', () => {
    const body = toOrderBody({
      ...cardBody(),
      transaction_amount: 0.3,
      additional_info: {
        items: [
          { id: 'a', title: 'A', quantity: 1, unit_price: 0.1, category_id: 'others' },
          { id: 'b', title: 'B', quantity: 1, unit_price: 0.2, category_id: 'others' },
        ],
      },
    })
    expect(body.items?.map((i) => i.unit_price)).toEqual(['0.10', '0.20'])
  })

  test('sem dados extras: só o essencial, sem itens, entrega, telefone ou endereço vazios', () => {
    const { additional_info: _info, statement_descriptor: _descriptor, ...rest } = cardBody()
    const body = toOrderBody(rest)
    expect(body.items).toBeUndefined()
    expect(body.shipment).toBeUndefined()
    expect(body.payer).toEqual({
      email: 'maria@example.com',
      first_name: 'Maria',
      last_name: 'da Silva',
      identification: { type: 'CPF', number: '12345678909' },
    })
    expect(body.transactions?.payments?.[0]?.payment_method).toEqual({
      id: 'master',
      type: 'credit_card',
      token: 'token-do-cartao',
      installments: 3,
    })
  })

  test.each([undefined, 0, -1, Number.NaN, 0.004])(
    'pedido sem valor a cobrar (%j) é erro aqui, nunca uma order de R$ 0,00 no Mercado Pago',
    (amount) => {
      expect(() => toOrderBody({ ...cardBody(), transaction_amount: amount })).toThrow(RangeError)
    },
  )

  test('endereço sem número ("S/N") vai como o cliente digitou, no comprador e na entrega', () => {
    const body = cardBody()
    body.additional_info.payer.address.street_number = 'S/N'
    body.additional_info.shipments.receiver_address.street_number = 'S/N'
    const sent = toOrderBody(body)
    expect(sent.payer?.address?.street_number).toBe('S/N')
    expect(sent.shipment?.address?.street_number).toBe('S/N')
  })

  test('o emissor do cartão não tem campo na Orders e não vai', () => {
    expect(JSON.stringify(toOrderBody(cardBody()))).not.toContain('issuer')
  })

  test('o mesmo pedido dá o mesmo texto, seja qual for a hora (a repetição com a mesma chave exige corpo idêntico)', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-05T10:00:00Z'))
    const first = JSON.stringify(toOrderBody(pixBody()))
    vi.setSystemTime(new Date('2026-12-05T10:00:37Z'))
    expect(JSON.stringify(toOrderBody(pixBody()))).toBe(first)
  })
})

describe('corpo de uma recusa (HTTP 402) → pagamento recusado (fromRefusalBody)', () => {
  const refusal = () => ({
    errors: [
      {
        code: 'failed',
        message: 'The following transactions failed',
        details: ['PAY01M92XJ9E8XGQJ2A390THDK54W: rejected_by_issuer'],
      },
    ],
    data: order(
      { status: 'failed', status_detail: 'failed' },
      { status: 'failed', status_detail: 'rejected_by_issuer' },
    ),
  })

  test('com a order em `data`: recusado, com o motivo do pagamento e o id da order', () => {
    expect(fromRefusalBody(refusal())).toMatchObject({
      id: 'ORDTST01M92WB9JP51KS4237KPQ2S0JM',
      status: 'rejected',
      status_detail: 'rejected_by_issuer',
      external_reference: 'ref-1',
    })
  })

  test.each([
    ['só os erros, sem a order', { errors: refusal().errors }],
    ['order sem id', { ...refusal(), data: { status: 'failed' } }],
    ['`data` que não é objeto', { ...refusal(), data: 'ORD1' }],
    ['nulo', null],
    ['texto', 'failed'],
    ['número', 402],
    ['lista', []],
  ])('%s → null (não dá para saber o que houve com a order)', (_name, body) => {
    expect(fromRefusalBody(body)).toBeNull()
  })
})
