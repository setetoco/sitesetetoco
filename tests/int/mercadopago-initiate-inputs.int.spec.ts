import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { resetRateLimiters } from '@/lib/rateLimit'
import { chargeFor, PaymentError } from '@/payments/mercadopago/amount'
import { ACCOUNT_RETRY_MS, resetMercadoPagoAccountCheck } from '@/payments/mercadopago/account'

import { checkoutData } from '../helpers/checkoutData'
import { clearPaymentJobs, queuedOwnerAlerts } from '../helpers/paymentQueue'
import { FAKE_TURNSTILE_TOKEN } from '../helpers/fakeTurnstile'
import {
  buyer,
  CARD,
  CPF,
  gatewayBuilt,
  initiate,
  initiateOn,
  type Knobs,
  meService,
  payload,
  PIX,
  PIX_PENDING,
  PRICE_CENTS,
  productID,
  quoted,
  recentPix,
  setupInitiateTests,
  siteverified,
  VIACEP,
} from '../helpers/mercadopagoInitiate'

/** O "adiantar a fila" depois da resposta (o `after` do Next), espiado. */
const kick = vi.hoisted(() => vi.fn())
vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: kick }))

// O MP falso e as dependências do checkout que os testes daqui leem e trocam: cada
// variável fica ligada ao falso (`setupInitiateTests`, o preparo comum dos arquivos).
let calls: Knobs['calls']
let fail: Knobs['fail']
let events: Knobs['events']
let account: Knobs['account']
let siteverify: Knobs['siteverify']
let viaCep: Knobs['viaCep']
let melhorEnvio: Knobs['melhorEnvio']
setupInitiateTests({
  calls: [() => calls, (value) => (calls = value)],
  fail: [() => fail, (value) => (fail = value)],
  events: [() => events, (value) => (events = value)],
  account: [() => account, (value) => (account = value)],
  siteverify: [() => siteverify, (value) => (siteverify = value)],
  viaCep: [() => viaCep, (value) => (viaCep = value)],
  melhorEnvio: [() => melhorEnvio, (value) => (melhorEnvio = value)],
})

describe('entrada do checkout: contato, entrega, frete, Turnstile e CPF do titular', () => {
  const { contact, delivery } = checkoutData()
  const withContact = (patch: Record<string, unknown>) => ({
    ...PIX,
    contact: { ...contact, ...patch },
  })
  const withDelivery = (patch: Record<string, unknown>) => ({
    ...PIX,
    delivery: { ...delivery, ...patch },
  })
  const withShipping = (patch: Record<string, unknown>) => ({
    ...PIX,
    shipping: { service: 'sedex', seenCents: 2350, ...patch },
  })
  const withHolder = (holderCpf: unknown) => ({
    ...CARD,
    payment: { ...CARD.payment, holderCpf },
  })
  const ROBOT = 'Não conseguimos confirmar que você não é um robô. Tente de novo.'
  const INVALID = 'Dados de pagamento inválidos.'
  const SHIPPING = 'Escolha uma opção de entrega.'
  const long = (n: number) => 'a'.repeat(n)

  async function expectRefused(data: unknown, message: string) {
    const { result, txs } = await initiate(data)
    expect(result).toEqual({ error: true, status: 400, message })
    expect(txs).toHaveLength(0)
    expect(calls).toHaveLength(0)
  }

  test.each([
    ['nome vazio', withContact({ name: '' }), 'Digite seu nome e sobrenome.'],
    ['nome sem sobrenome', withContact({ name: 'Maria' }), 'Digite seu nome e sobrenome.'],
    ['nome com emoji', withContact({ name: 'Maria Silva🌿' }), 'Digite o nome sem emoji.'],
    ['nome longo', withContact({ name: `Maria ${long(80)}` }), 'Use no máximo 80 caracteres.'],
    ['celular vazio', withContact({ phone: '' }), 'Informe o celular.'],
    [
      'celular sem DDD',
      withContact({ phone: '987654321' }),
      'Informe um celular com DDD e o 9 na frente, sem o +55. Exemplo: (11) 98765-4321.',
    ],
    [
      'celular com o código do país',
      withContact({ phone: '5511987654321' }),
      'Informe um celular com DDD e o 9 na frente, sem o +55. Exemplo: (11) 98765-4321.',
    ],
    [
      'celular sem o 9 depois do DDD',
      withContact({ phone: '11887654321' }),
      'Informe um celular com DDD e o 9 na frente, sem o +55. Exemplo: (11) 98765-4321.',
    ],
    ['CEP vazio', withDelivery({ postalCode: '' }), 'Informe o CEP.'],
    ['CEP curto', withDelivery({ postalCode: '0131010' }), 'Informe um CEP válido (8 números).'],
    ['rua vazia', withDelivery({ street: '  ' }), 'Digite a rua.'],
    ['rua longa', withDelivery({ street: long(81) }), 'Use no máximo 80 caracteres.'],
    ['número vazio', withDelivery({ number: '' }), 'Obrigatório.'],
    ['número longo', withDelivery({ number: long(11) }), 'Use no máximo 10 caracteres.'],
    ['complemento longo', withDelivery({ complement: long(81) }), 'Use no máximo 80 caracteres.'],
    ['destinatário com emoji', withDelivery({ recipient: 'Maria🌿' }), 'Digite o nome sem emoji.'],
    ['bairro vazio', withDelivery({ district: '' }), 'Digite o bairro.'],
    ['cidade vazia', withDelivery({ city: '' }), 'Digite a cidade.'],
    ['UF vazia', withDelivery({ state: '' }), 'Selecione.'],
    ['UF minúscula', withDelivery({ state: 'sp' }), 'Selecione.'],
    ['UF fora da lista', withDelivery({ state: 'XX' }), 'Selecione.'],
    ['destinatário longo', withDelivery({ recipient: long(81) }), 'Use no máximo 80 caracteres.'],
    ['referência longa', withDelivery({ reference: long(81) }), 'Use no máximo 80 caracteres.'],
    ['serviço de frete desconhecido', withShipping({ service: 'motoboy' }), SHIPPING],
    ['sem serviço de frete', withShipping({ service: undefined }), SHIPPING],
    ['sem token do Turnstile', { ...PIX, turnstileToken: undefined }, ROBOT],
    ['token do Turnstile vazio', { ...PIX, turnstileToken: '' }, ROBOT],
    ['cartão sem CPF do titular', withHolder(undefined), 'Informe o CPF.'],
    ['CPF do titular vazio', withHolder(''), 'Informe o CPF.'],
    ['CPF do titular inválido', withHolder('11111111111'), 'Informe um CPF válido (11 números).'],
  ])('%s: 400 com a mensagem do campo, nada criado, MP não chamado', async (_, data, message) => {
    await expectRefused(data, message)
  })

  test.each([
    ['sem contato', { ...PIX, contact: undefined }],
    ['sem entrega', { ...PIX, delivery: undefined }],
    ['entrega sem a chave da rua', { ...PIX, delivery: { ...delivery, street: undefined } }],
    ['sem frete', { ...PIX, shipping: undefined }],
    ['frete sem valor visto', withShipping({ seenCents: undefined })],
    ['valor visto negativo', withShipping({ seenCents: -1 })],
    ['valor visto fracionado', withShipping({ seenCents: 23.5 })],
    ['valor visto em texto', withShipping({ seenCents: '2350' })],
    ['sem total dos produtos visto', { ...PIX, seenProductsCents: undefined }],
    ['total dos produtos visto negativo', { ...PIX, seenProductsCents: -1 }],
    ['total dos produtos visto fracionado', { ...PIX, seenProductsCents: 100.5 }],
    ['total dos produtos visto em texto', { ...PIX, seenProductsCents: '10000' }],
    ['token do Turnstile acima de 2048', { ...PIX, turnstileToken: long(2049) }],
    ['token do cartão acima de 200', { ...CARD, payment: { ...CARD.payment, token: long(201) } }],
    [
      'bandeira acima de 200',
      { ...CARD, payment: { ...CARD.payment, paymentMethodID: long(201) } },
    ],
  ])('%s: 400 "Dados de pagamento inválidos.", nada criado', async (_, data) => {
    await expectRefused(data, INVALID)
  })

  test.each([
    ['S/N aceito no número', withDelivery({ number: 'S/N' })],
    [
      'sem complemento, destinatário e referência',
      withDelivery({
        complement: undefined,
        recipient: undefined,
        reference: undefined,
      }),
    ],
    ['Pix sem CPF do titular (só o cartão pede)', PIX],
    ['identificação do aparelho com 200', { ...PIX, deviceId: long(200) }],
    ['token do Turnstile com 2048', { ...PIX, turnstileToken: long(2048) }],
    ['cartão com CPF do titular', withHolder(CPF)],
  ])('%s: pagamento criado', async (_, data) => {
    const { result, txs } = await initiate(data)
    expect(result).not.toHaveProperty('error')
    expect(txs).toHaveLength(1)
    expect(calls).toHaveLength(1)
  })

  test('Turnstile: token e IP do pedido vão ao siteverify com o segredo (o IP do proxy, não o forjado)', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    // O 1º item do x-forwarded-for vem do cliente (forjável); o último, do proxy (clientAddress).
    const { result } = await initiateOn(cart, PIX, { 'x-forwarded-for': '6.6.6.6, 203.0.113.7' })
    expect(result).not.toHaveProperty('error')
    expect(siteverified).toEqual([
      { secret: 'segredo-do-teste', response: FAKE_TURNSTILE_TOKEN, remoteip: '203.0.113.7' },
    ])
  })

  test.each([
    ['token recusado pela Cloudflare', async () => Response.json({ success: false })],
    [
      'siteverify fora do ar',
      async (): Promise<Response> => {
        throw new TypeError('fetch failed')
      },
    ],
  ])('%s: 403 code turnstile, sem ler o carrinho nem chamar o MP', async (_, answer) => {
    siteverify = answer
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    const findByID = vi.spyOn(payload, 'findByID')
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toEqual({ error: true, status: 403, message: ROBOT, code: 'turnstile' })
    expect(siteverified).toHaveLength(1)
    // cartCharge lê o carrinho no banco: não leu, e o cliente do MP nem foi montado.
    expect(findByID.mock.calls.map(([a]) => a.collection)).not.toContain('carts')
    expect(gatewayBuilt).toBe(0)
    expect(calls).toHaveLength(0)
    expect(txs).toHaveLength(0)
    // Turnstile recusado não chama o Melhor Envio (nem o ViaCEP).
    expect(quoted).toEqual([])
  })

  test('entrada inválida para antes do Turnstile (a conferência mais barata primeiro)', async () => {
    await expectRefused({ ...PIX, contact: undefined }, INVALID)
    expect(siteverified).toEqual([])
  })

  test('PaymentError com code e details: os dois chegam ao corpo da resposta', async () => {
    fail = new PaymentError('O frete mudou.', 409, {
      code: 'SHIPPING_CHANGED',
      details: { cents: 2500 },
    })
    const { result } = await initiate(PIX)
    expect(result).toEqual({
      error: true,
      status: 409,
      message: 'O frete mudou.',
      code: 'SHIPPING_CHANGED',
      details: { cents: 2500 },
    })
  })

  test('PaymentError sem code: o corpo não ganha code nem details', async () => {
    fail = new PaymentError('Recusado.', 409)
    const { result } = await initiate(PIX)
    expect(result).toEqual({ error: true, status: 409, message: 'Recusado.' })
  })
})

describe('total dos produtos visto: o servidor só cobra o total que a tela mostrou', () => {
  const TOTAL_CHANGED = {
    error: true,
    status: 409,
    code: 'total_mudou',
    details: { cents: 11000 },
    message: 'O total dos produtos mudou para R$\u00a0110,00. Confira o novo total e confirme.',
  }
  /** O dono muda o preço no painel com o Pagamento aberto: 2 × R$ 55,00 em vez de 2 × R$ 50,00. */
  async function withNewPrice<T>(run: () => Promise<T>): Promise<T> {
    await payload.update({ collection: 'products', id: productID, data: { priceInBRL: 5500 } })
    try {
      return await run()
    } finally {
      await payload.update({
        collection: 'products',
        id: productID,
        data: { priceInBRL: PRICE_CENTS },
      })
    }
  }

  test('igual ao do banco → pagamento criado', async () => {
    const { result, txs } = await initiate({ ...PIX, seenProductsCents: 10000 })
    expect(result).not.toHaveProperty('error')
    expect(txs).toHaveLength(1)
    expect(calls).toHaveLength(1)
  })

  test.each([
    ['Pix', PIX],
    ['cartão', CARD],
  ])(
    'preço mudou no painel (%s) → 409 total_mudou com o total novo sem o desconto do Pix, nada criado, frete nem cotado',
    async (_, paymentData) => {
      const { result, txs } = await withNewPrice(() => initiate(paymentData))
      expect(result).toEqual(TOTAL_CHANGED)
      expect(txs).toHaveLength(0)
      expect(gatewayBuilt).toBe(0)
      expect(calls).toHaveLength(0)
      // Depois do Turnstile e do carrinho, antes do frete.
      expect(siteverified).toHaveLength(1)
      expect(quoted).toEqual([])
    },
  )

  test('carrinho mudou em outra aba (a tela mostrava 1 unidade) → 409 total_mudou, nada criado', async () => {
    const { result, txs } = await initiate({ ...PIX, seenProductsCents: 5000 })
    expect(result).toMatchObject({ status: 409, code: 'total_mudou', details: { cents: 10000 } })
    expect(txs).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  test('total mudou não cancela o Pix antigo: nem lido nem cancelado', async () => {
    const { cart, old } = await recentPix(PIX_PENDING)
    events = []
    const { result, txs } = await withNewPrice(() => initiateOn(cart, CARD))
    expect(result).toEqual(TOTAL_CHANGED)
    expect(events).toEqual([])
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })
})

describe('frete recotado no pagamento: o servidor cobra produtos + frete', () => {
  const { contact, delivery } = checkoutData()
  const SEDEX = { service: 'sedex', cents: 2350, minDays: 3, maxDays: 4 }

  /** Nada criado: nem transação, nem cliente do MP, nem pagamento. */
  function expectNothingCreated(txs: unknown[]) {
    expect(txs).toHaveLength(0)
    expect(gatewayBuilt).toBe(0)
    expect(calls).toHaveLength(0)
  }

  test('transação gravada com delivery/shipping/contact; cotação com o CEP da entrega', async () => {
    const { result, txs } = await initiate(PIX)
    expect(result).not.toHaveProperty('error')
    expect(txs).toHaveLength(1)
    expect(txs[0]).toMatchObject({ delivery, shipping: SEDEX, contact, amount: 11850 })
    expect(quoted.some((url) => url === `${VIACEP}/ws/${delivery.postalCode}/json/`)).toBe(true)
  })

  test('CPF do comprador gravado em contact.cpf, só dígitos; no cartão de outra pessoa, não o do titular', async () => {
    const HOLDER_CPF = '52998224725'
    const card = await initiate({ ...CARD, payment: { ...CARD.payment, holderCpf: HOLDER_CPF } })
    expect(card.result).not.toHaveProperty('error')
    expect(card.txs[0]!.contact).toEqual({ ...contact, cpf: CPF })
    // Ao MP vai o CPF de quem paga (o titular); a loja guarda o de quem comprou.
    expect(calls[0]!.body.payer?.identification?.number).toBe(HOLDER_CPF)
    const pix = await initiate(PIX)
    expect(pix.txs[0]!.contact).toEqual({ ...contact, cpf: CPF })
  })

  test('cartão com PAC: produtos + PAC, em 3x, e o PAC gravado', async () => {
    const { result, txs } = await initiate({
      ...CARD,
      payment: { ...CARD.payment, installments: 3 },
      shipping: { service: 'pac', seenCents: 1827 },
    })
    expect(result).not.toHaveProperty('error')
    expect(calls[0]!.body).toMatchObject({ transaction_amount: 118.27, installments: 3 })
    expect(txs[0]).toMatchObject({
      amount: 11827,
      shipping: { service: 'pac', cents: 1827, minDays: 7, maxDays: 9 },
    })
  })

  test('preço mudou → 409 frete_mudou com o preço e o prazo da cotação nova, nada criado', async () => {
    melhorEnvio = () => Response.json([meService(1), meService(2, '25.00')])
    const { result, txs } = await initiate(PIX)
    expect(result).toEqual({
      error: true,
      status: 409,
      code: 'frete_mudou',
      details: {
        cents: 2500,
        prazoMin: 3,
        prazoMax: 4,
        chegaAte: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      },
      message: 'O frete mudou para R$\u00a025,00. Confira o novo total e confirme.',
    })
    expectNothingCreated(txs)
  })

  test('serviço sumiu → 409 frete_indisponivel, nada criado', async () => {
    melhorEnvio = () => Response.json([meService(1)])
    const { result, txs } = await initiate(PIX)
    expect(result).toMatchObject({ error: true, status: 409, code: 'frete_indisponivel' })
    expectNothingCreated(txs)
  })

  test('UF do ViaCEP diferente → 400 endereco_cep, nada criado', async () => {
    viaCep = () => Response.json({ cep: '01310-100', localidade: 'São Paulo', uf: 'RJ' })
    const { result, txs } = await initiate(PIX)
    expect(result).toEqual({
      error: true,
      status: 400,
      code: 'endereco_cep',
      message: 'Este CEP é de São Paulo — RJ. Corrija a cidade e o estado, ou troque o CEP.',
      details: { campo: 'state' },
    })
    expectNothingCreated(txs)
  })

  test('ViaCEP fora → aceita o endereço digitado e cobra', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    viaCep = () => Response.json({}, { status: 500 })
    const { result, txs } = await initiate(PIX)
    expect(result).not.toHaveProperty('error')
    expect(txs[0]).toMatchObject({ amount: 11850, shipping: SEDEX })
  })

  test('Melhor Envio fora → 503 frete_fora, nada criado', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    melhorEnvio = () => Response.json({ message: 'x' }, { status: 500 })
    const { result, txs } = await initiate(PIX)
    expect(result).toMatchObject({ error: true, status: 503, code: 'frete_fora' })
    expectNothingCreated(txs)
  })
})

describe('dados ao Mercado Pago: pagador, entrega, frete e aparelho (aprovação)', () => {
  /** CPF de outra pessoa (dona do cartão), válido e fictício. */
  const HOLDER_CPF = '52998224725'
  const { contact, delivery } = checkoutData()

  test('corpo do cartão leva o CPF do titular', async () => {
    await initiate({ ...CARD, payment: { ...CARD.payment, holderCpf: HOLDER_CPF } })
    expect(calls[0]!.body.payer?.identification).toEqual({ type: 'CPF', number: HOLDER_CPF })
  })

  test('Pix leva o CPF do comprador', async () => {
    await initiate({ ...PIX, payer: { cpf: HOLDER_CPF } })
    expect(calls[0]!.body.payer?.identification).toEqual({ type: 'CPF', number: HOLDER_CPF })
  })

  test.each([
    ['Maria da Silva', 'Maria', 'da Silva'],
    ['  José   Carlos  ', 'José', 'Carlos'],
  ])('nome "%s" → first %s, last %s', async (name, first, last) => {
    await initiate({ ...PIX, contact: { ...contact, name } })
    const { payer, additional_info } = calls[0]!.body
    expect(payer).toMatchObject({ first_name: first, last_name: last })
    expect(additional_info?.payer).toMatchObject({ first_name: first, last_name: last })
  })

  test('telefone, endereço do comprador e endereço de entrega vão em additional_info', async () => {
    await initiate(PIX)
    const { additional_info } = calls[0]!.body
    expect(additional_info?.payer).toEqual({
      first_name: 'Maria',
      last_name: 'da Silva',
      phone: { area_code: '11', number: '987654321' },
      // Bairro, cidade e estado: o antifraude do MP pontua o endereço completo.
      address: {
        zip_code: '01310100',
        street_name: 'Avenida Paulista',
        street_number: '1000',
        neighborhood: 'Bela Vista',
        city_name: 'São Paulo',
        state_name: 'SP',
      },
    })
    // Complemento é texto livre: não vira andar/apartamento.
    expect(additional_info?.shipments).toEqual({
      receiver_address: {
        zip_code: delivery.postalCode,
        street_name: delivery.street,
        street_number: delivery.number,
        neighborhood: delivery.district,
        city_name: delivery.city,
        state_name: delivery.state,
      },
    })
  })

  test.each([
    [
      'deviceId do script de segurança → cabeçalho',
      { ...PIX, deviceId: 'aparelho-1' },
      'aparelho-1',
    ],
    ['sem deviceId → sem cabeçalho', PIX, undefined],
    ['deviceId com 500 caracteres → descartado', { ...PIX, deviceId: 'a'.repeat(500) }, undefined],
    ['deviceId com 201 caracteres → descartado', { ...PIX, deviceId: 'a'.repeat(201) }, undefined],
    ['deviceId em número → descartado', { ...PIX, deviceId: 123 }, undefined],
    // P-1709: o valor vira cabeçalho HTTP; quebra de linha faria a chamada ao MP falhar.
    [
      'deviceId com quebra de linha → descartado',
      { ...PIX, deviceId: 'a\r\nX-Outro: 1' },
      undefined,
    ],
    ['deviceId com espaço → descartado', { ...PIX, deviceId: 'a b' }, undefined],
    ['deviceId com acento → descartado', { ...PIX, deviceId: 'aparelho-ç' }, undefined],
    [
      'deviceId com caractere de controle → descartado',
      { ...PIX, deviceId: 'a\u0000b' },
      undefined,
    ],
    [
      'deviceId com pontuação visível → cabeçalho',
      { ...PIX, deviceId: 'armor.0a1B:2c/3d+4e=_~' },
      'armor.0a1B:2c/3d+4e=_~',
    ],
  ])(
    'deviceId vira o cabeçalho de sessão; ausente → sem cabeçalho: %s',
    async (_, data, header) => {
      // A identificação do aparelho nunca bloqueia o pagamento.
      const { result, txs } = await initiate(data)
      expect(result).not.toHaveProperty('error')
      expect(txs).toHaveLength(1)
      expect(calls).toHaveLength(1)
      expect(calls[0]!.meliSessionId).toBe(header)
    },
  )

  test.each([
    ['veio', { ...PIX, deviceId: 'aparelho-1' }, true],
    ['não veio', PIX, false],
    ['veio inválida e foi descartada', { ...PIX, deviceId: 'b'.repeat(201) }, false],
    // Vazia não vira cabeçalho (client.ts): o log não pode dizer que chegou.
    ['veio vazia', { ...PIX, deviceId: '' }, false],
  ])(
    'o log do pagamento criado diz se a identificação do aparelho chegou, nunca o valor: %s',
    async (_, data, sent) => {
      const logs = (['info', 'warn', 'error'] as const).map((level) =>
        vi.spyOn(payload.logger, level),
      )
      const { txs } = await initiate(data)
      const logged = logs.flatMap((log) => log.mock.calls)
      expect(logged.filter(([entry]) => JSON.stringify(entry).includes('deviceId'))).toEqual([
        [{ msg: 'Pagamento criado no Mercado Pago', transactionID: txs[0]!.id, deviceId: sent }],
      ])
      if ('deviceId' in data && data.deviceId) {
        expect(JSON.stringify(logged)).not.toContain(data.deviceId)
      }
    },
  )

  test.each([
    ['pix', PIX],
    ['card', CARD],
  ] as const)('transaction_amount = valor de chargeFor (com frete): %s', async (method, data) => {
    await initiate(data)
    const { body } = calls[0]!
    // 2 × R$ 50,00 + SEDEX R$ 23,50 (o frete visto das fixtures).
    expect(body.transaction_amount).toBe(chargeFor(method, 10000, 2350).amountCents / 100)
    // Frete uma vez só, como item; nenhum campo de frete que o MP somaria de novo.
    const freight = body.additional_info?.items?.filter((i) => i.id.startsWith('frete-'))
    expect(freight).toEqual([expect.objectContaining({ quantity: 1, unit_price: 23.5 })])
    expect(body).not.toHaveProperty('shipping_amount')
    if (method === 'card') {
      const sum = body.additional_info!.items!.reduce((t, i) => t + i.unit_price * i.quantity, 0)
      expect(sum).toBe(body.transaction_amount)
    }
  })
})

/**
 * A conta do Mercado Pago na loja no ar (decisão 2 da parte 6): conferida em `GET /users/me`
 * antes do 1º pagamento de cada servidor. Conta de teste, resposta estranha ou o MP sem
 * responder: só o pagamento fica indisponível (503 com código próprio), sem tentativa nem order,
 * com o aviso ao dono no máximo 1 vez por hora; nunca derruba o servidor.
 */
describe('conta do Mercado Pago na loja no ar', () => {
  const UNAVAILABLE = {
    error: true,
    status: 503,
    code: 'pagamento_indisponivel',
    message:
      'Pagamento indisponível no momento. Nada foi cobrado. Tente de novo em alguns minutos.',
  }
  const IP = { 'x-forwarded-for': '203.0.113.200' }
  const readAccount = () => events.filter((e) => e === 'conta').length

  async function payNow(paymentData: unknown = CARD) {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    return initiateOn(cart, paymentData, IP)
  }

  const cleanup = async () => {
    resetMercadoPagoAccountCheck()
    resetRateLimiters()
    await (payload.db as unknown as PostgresAdapter).drizzle.execute(
      sql`delete from rate_limits where key like 'ownerAlarm:%' or key like 'card%' or key like 'payment%'`,
    )
    await clearPaymentJobs(payload)
  }
  beforeEach(async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://www.setetoco.com.br')
    await cleanup()
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await cleanup()
  })

  test('conta real: o pagamento segue, e a conta é lida 1 vez só neste servidor', async () => {
    const first = await payNow()
    expect(first.result).toMatchObject({ status: 'approved' })
    const second = await payNow(PIX)
    expect(second.result).toMatchObject({ status: 'pending', pix: { qrCode: 'copia-e-cola' } })
    expect(readAccount()).toBe(1)
    expect(events.indexOf('conta')).toBeLessThan(events.findIndex((e) => e.startsWith('create:')))
  })

  test.each([
    ['conta de teste (marca test_user)', { id: 1, site_id: 'MLB', tags: ['test_user', 'normal'] }],
    ['sem id', { site_id: 'MLB', tags: ['normal'] }],
    ['id em texto', { id: '1', site_id: 'MLB', tags: ['normal'] }],
    ['de fora do Brasil', { id: 1, site_id: 'MLA', tags: ['normal'] }],
    ['sem a lista de marcas', { id: 1, site_id: 'MLB' }],
    ['marca que não é texto', { id: 1, site_id: 'MLB', tags: [1] }],
    ['corpo vazio (o SDK troca o ilegível por {})', {}],
    ['nada', null],
  ])('%s: pagamento indisponível, nada criado nem cobrado', async (_name, body) => {
    account = async () => body
    const logError = vi.spyOn(payload.logger, 'error')
    for (const paymentData of [CARD, PIX]) {
      const { result, txs } = await payNow(paymentData)
      expect(result).toEqual(UNAVAILABLE)
      expect(txs).toHaveLength(0)
    }
    expect(calls).toHaveLength(0)
    // A falha vale por um tempo: o 2º pagamento não leu a conta de novo.
    expect(readAccount()).toBe(1)
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ msg: expect.stringContaining('conta do Mercado Pago') }),
    )
    // Nada da conta no log (o /users/me traz dados pessoais).
    expect(JSON.stringify(logError.mock.calls)).not.toContain('MLA')
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'mp-conta' }])
  })

  test('MP sem responder na conta: pagamento indisponível, e a resposta volta (nada derruba o servidor)', async () => {
    account = async () => {
      throw Object.assign(new Error('fetch failed'), { status: 0 })
    }
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    const { result, txs } = await payNow()
    expect(result).toEqual(UNAVAILABLE)
    expect(txs).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  test('passado o tempo da falha, lê de novo; o aviso ao dono sai 1 vez só na hora', async () => {
    account = async () => ({ id: 1, site_id: 'MLB', tags: ['test_user'] })
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    expect((await payNow()).result).toEqual(UNAVAILABLE)
    const realNow = Date.now.bind(Date)
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + ACCOUNT_RETRY_MS + 1_000)
    expect((await payNow()).result).toEqual(UNAVAILABLE)
    expect(readAccount()).toBe(2)
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'mp-conta' }])
    // A conta corrigida (o token trocado na hospedagem reinicia o servidor; aqui, a mesma leitura).
    account = async () => ({ id: 1, site_id: 'MLB', tags: ['normal'] })
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 2 * (ACCOUNT_RETRY_MS + 1_000))
    expect((await payNow()).result).toMatchObject({ status: 'approved' })
  })

  test('pagamentos ao mesmo tempo esperam a mesma leitura da conta', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    account = async () => {
      await gate
      return { id: 1, site_id: 'MLB', tags: ['normal'] }
    }
    const both = Promise.all([payNow(), payNow(PIX)])
    await new Promise((resolve) => setTimeout(resolve, 200))
    release()
    const [card, pix] = await both
    expect(card.result).toMatchObject({ status: 'approved' })
    expect(pix.result).toMatchObject({ status: 'pending' })
    expect(readAccount()).toBe(1)
  })

  test('fora da loja no ar (dev, testes, perf local): a conta nunca é lida', async () => {
    vi.unstubAllEnvs()
    account = async () => ({ id: 1, site_id: 'MLB', tags: ['test_user'] })
    expect((await payNow()).result).toMatchObject({ status: 'approved' })
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('LOCAL_PRODUCTION_TEST', '1')
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'http://localhost:3999')
    expect((await payNow()).result).toMatchObject({ status: 'approved' })
    expect(readAccount()).toBe(0)
  })
})
