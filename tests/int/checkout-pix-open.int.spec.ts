// @vitest-environment node
import { Order } from 'mercadopago'
import { getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import * as route from '@/app/(app)/checkout/pix-aberto/route'
import { checkoutFingerprint } from '@/lib/checkout/fingerprint'
import { saoPauloDayKey } from '@/lib/locale'
import { addBusinessDays } from '@/lib/shipping/deliveryDate'
import type { Cart, User } from '@/payload-types'
import config from '@/payload.config'
import { keepPix } from '@/payments/jobs/otherPixTask'
import { mercadoPagoGateway } from '@/payments/mercadopago/client'

import { BUYER_CPF, checkoutData } from '../helpers/checkoutData'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import {
  clearPaymentJobs,
  laterOtherPix,
  queuedOtherPix,
  runOtherPixJobs,
} from '../helpers/paymentQueue'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'
import { sessionToken } from '../helpers/session'

/**
 * Etapa 11, tarefa 7: reabrir o Pix pendente (`POST /checkout/pix-aberto`) só
 * quando itens, frete, endereço e contato são os mesmos da tentativa
 * (impressão digital do checkout, `transactions.checkoutFingerprint`; sem o e-mail, P-1171).
 */

const base = () => ({
  ...checkoutData(),
  items: [
    { product: 10, quantity: 2, unitCents: 5000 },
    { product: 11, variant: 3, quantity: 1, unitCents: 1990 },
  ],
})

describe('impressão digital do checkout', () => {
  test('SHA-256 em hex; a ordem das chaves e dos itens não muda o resultado', () => {
    const fp = checkoutFingerprint(base())
    expect(fp).toMatch(/^[0-9a-f]{64}$/)
    const { contact, delivery, shipping, items } = base()
    const reordered = {
      items: [...items].reverse().map(({ unitCents, quantity, ...rest }) => ({
        unitCents,
        quantity,
        ...rest,
      })),
      shipping: {
        maxDays: shipping.maxDays,
        minDays: shipping.minDays,
        cents: shipping.cents,
        service: shipping.service,
      },
      delivery: Object.fromEntries(Object.entries(delivery).reverse()) as typeof delivery,
      contact: { phone: contact.phone, name: contact.name },
    }
    expect(checkoutFingerprint(reordered)).toBe(fp)
  })

  test('duas linhas do mesmo produto e variação: a ordem delas não muda o resultado', () => {
    // O "Desfazer" do carrinho cria uma linha nova do mesmo item.
    const lines = [
      { product: 10, quantity: 2, unitCents: 5000 },
      { product: 10, quantity: 1, unitCents: 5000 },
      { product: 11, variant: 3, quantity: 1, unitCents: 1990 },
      { product: 11, variant: 3, quantity: 1, unitCents: 2490 },
    ]
    const fp = checkoutFingerprint({ ...base(), items: lines })
    expect(checkoutFingerprint({ ...base(), items: [...lines].reverse() })).toBe(fp)
  })

  test.each([
    ['telefone', { contact: { ...checkoutData().contact, phone: '11912345678' } }],
    ['nome', { contact: { ...checkoutData().contact, name: 'Maria da Silva Souza' } }],
    ['número do endereço', { delivery: { ...checkoutData().delivery, number: '1001' } }],
    ['complemento', { delivery: { ...checkoutData().delivery, complement: undefined } }],
    ['serviço do frete', { shipping: { ...checkoutData().shipping, service: 'pac' as const } }],
    ['valor do frete', { shipping: { ...checkoutData().shipping, cents: 2351 } }],
    ['quantidade', { items: [{ product: 10, quantity: 1, unitCents: 5000 }] }],
    [
      'preço',
      {
        items: [
          { product: 10, quantity: 2, unitCents: 4990 },
          { product: 11, variant: 3, quantity: 1, unitCents: 1990 },
        ],
      },
    ],
    [
      'variação',
      {
        items: [
          { product: 10, quantity: 2, unitCents: 5000 },
          { product: 11, variant: 4, quantity: 1, unitCents: 1990 },
        ],
      },
    ],
  ])('%s diferente → outra impressão', (_, change) => {
    expect(checkoutFingerprint({ ...base(), ...change })).not.toBe(checkoutFingerprint(base()))
  })
})

let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
let productID: number
let owner: User
let ownerToken: string
let otherToken: string
const EMAIL = 'cliente@exemplo.com.br'
const PASSWORD = 'senha-de-teste'

/** O Pix como está no MP: pendente por padrão. Vira a order que o `Order.get` do SDK devolve. */
type MpPix = {
  total_amount?: string
  status?: string
  status_detail?: string
  external_reference?: string
  date_of_expiration?: string
  qr?: { qr_code?: string; qr_code_base64?: string; ticket_url?: string }
}
let mpPayment: (id: string) => MpPix
let mpReads: string[]
/** Os cancelamentos pedidos ao MP (ids) e como o MP responde a cada um. */
let mpCancels: string[]
let mpCancel: (id: string) => MpPix
const savedToken = process.env.MERCADOPAGO_ACCESS_TOKEN

beforeAll(async () => {
  payload = await getPayload({ config })
  const photo = await fakeMedia(payload, 'Foto do Pix aberto')
  productID = (
    await payload.create({
      collection: 'products',
      data: {
        title: `Vela Pix aberto ${stamp}`,
        slug: `vela-pix-aberto-${stamp}`,
        gallery: [{ image: photo }],
        priceInBRLEnabled: true,
        priceInBRL: 5000,
        inventory: 5,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
  ).id
  const user = async (name: string) => {
    const email = `pix-aberto-${name}-${stamp}@exemplo.com.br`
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
      email: `pix-aberto-admin-${stamp}@exemplo.com.br`,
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
  mpCancels = []
  mpPayment = () => ({})
  mpCancel = (id) => ({ ...mpPayment(id), status: 'canceled', status_detail: 'canceled' })
  // Sem rede: a order de um Pix, no formato da API de Orders (a tradução é a de verdade).
  vi.spyOn(Order.prototype, 'get').mockImplementation((async ({ id }: { id: string }) => {
    mpReads.push(String(id))
    const pix = mpPayment(String(id))
    return {
      id: String(id),
      ...(pix.total_amount ? { total_amount: pix.total_amount, currency: 'BRL' } : {}),
      status: pix.status ?? 'action_required',
      status_detail: pix.status_detail ?? 'waiting_transfer',
      external_reference: pix.external_reference,
      transactions: {
        payments: [
          {
            date_of_expiration: pix.date_of_expiration,
            payment_method: { id: 'pix', type: 'bank_transfer', ...pix.qr },
          },
        ],
      },
    }
  }) as never)
})
beforeEach(() => {
  // O cancelamento no MP: devolve a order cancelada (ou o que `mpCancel` disser).
  vi.spyOn(Order.prototype, 'cancel').mockImplementation((async ({ id }: { id: string }) => {
    mpCancels.push(String(id))
    const pix = mpCancel(String(id))
    return {
      id: String(id),
      ...(pix.total_amount ? { total_amount: pix.total_amount, currency: 'BRL' } : {}),
      status: pix.status,
      status_detail: pix.status_detail,
      external_reference: pix.external_reference,
      transactions: {
        payments: [
          {
            date_of_expiration: pix.date_of_expiration,
            payment_method: { id: 'pix', type: 'bank_transfer', ...pix.qr },
          },
        ],
      },
    }
  }) as never)
})
afterEach(() => vi.restoreAllMocks())
afterAll(async () => {
  process.env.MERCADOPAGO_ACCESS_TOKEN = savedToken
  await deleteDocsCreatedSince(startedAt)
})

/** Por padrão, como a dona do carrinho logada (só ela reabre o Pix: P-1152, passo 3.5). */
const post = (
  body: unknown,
  headers: Record<string, string> = { Authorization: `JWT ${ownerToken}` },
) =>
  route.POST(
    new Request('http://localhost/checkout/pix-aberto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )

/**
 * Id do pagamento único no banco de teste: o relógio com um contador. Com um número aleatório
 * somado ao relógio, dois Pix do arquivo podiam ter o mesmo id, e o `settlePayment` ignora o
 * pagamento cujo id está em duas tentativas (o cancelamento não fechava a tentativa: teste
 * instável, 11/12/2026).
 */
let paymentSeq = 0
const nextPaymentId = () => `${Date.now()}${String(++paymentSeq % 1000).padStart(3, '0')}`

/**
 * Carrinho com um Pix pendente gravado como o `initiatePayment` grava (impressão do
 * checkout, frete, QR mostrado: `paymentId`); de conta (por padrão, da dona) ou, com
 * `customer: null`, de convidado (com o segredo). O MP falso responde por esse Pix: pendente,
 * válido por 1 h, com o QR.
 */
async function pendingPix(
  opts: { customer?: User | null; line?: { product: number; variant: number } } = {},
) {
  const customer = opts.customer === undefined ? owner : opts.customer
  const line = { ...(opts.line ?? { product: productID }), quantity: 2 }
  const { contact, delivery, shipping } = checkoutData()
  const cart = await payload.create({
    collection: 'carts',
    data: {
      items: [line],
      currency: 'BRL',
      ...(customer ? { customer: customer.id } : {}),
    },
  })
  const secret = customer
    ? undefined
    : (cart.secret ??
      (await payload.db.findOne<Cart>({ collection: 'carts', where: { id: { equals: cart.id } } }))
        ?.secret)
  const email = customer?.email ?? EMAIL
  const reference = crypto.randomUUID()
  const paymentId = nextPaymentId()
  const tx = await payload.create({
    collection: 'transactions',
    data: {
      ...(customer ? { customer: customer.id } : { customerEmail: email }),
      amount: 11850,
      currency: 'BRL',
      cart: cart.id,
      paymentMethod: 'mercadopago',
      status: 'pending',
      mercadopago: { reference, paymentId, paymentMethodId: 'pix' },
      // Retrato da compra (preço de quando o Pix foi criado): a impressão usa o preço de agora.
      items: [{ ...line, title: 'Vela', unitPrice: 5000 }],
      delivery,
      shipping,
      // A tentativa guarda o CPF do comprador; a tela não o manda e a resposta não o traz.
      contact: { ...contact, cpf: BUYER_CPF },
      checkoutFingerprint: checkoutFingerprint({
        contact,
        delivery,
        shipping,
        items: [{ ...line, unitCents: 5000 }],
      }),
    },
  })
  const expiresAt = new Date(Date.now() + 60 * 60_000).toISOString()
  mpPayment = () => ({
    // O valor que o MP cobra: o da tentativa (R$ 118,50).
    total_amount: '118.50',
    external_reference: reference,
    date_of_expiration: expiresAt,
    qr: { qr_code: 'copia-e-cola', qr_code_base64: 'aW1n', ticket_url: 'x' },
  })
  // O que a tela manda: sem CPF nem e-mail, com o frete que o cliente vê (aqui, o da
  // tentativa). O segredo só no carrinho de convidado (a tela não o manda; aqui, para provar
  // que a rota o ignora).
  const body = {
    cartID: cart.id,
    ...(secret ? { secret } : {}),
    contact,
    delivery,
    shipping: {
      service: shipping.service,
      seenCents: shipping.cents,
      seenMaxDays: shipping.maxDays,
    },
  }
  return { cart, tx, reference, paymentId, expiresAt, body }
}

describe('POST /checkout/pix-aberto: reabre o Pix pendente com o mesmo checkout', () => {
  test('mesma impressão → o mesmo código do Pix, lido no MP, sem cache', async () => {
    const { body, tx, reference, paymentId, expiresAt } = await pendingPix()
    const { minDays, maxDays } = checkoutData().shipping
    // O "chega até" do dia de antes e do de depois da resposta: a virada da meia-noite no
    // meio do teste não o faz falhar.
    const arrivalOn = () => saoPauloDayKey(addBusinessDays(new Date(), maxDays))
    const before = arrivalOn()
    const res = await post(body)
    const after = arrivalOn()
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    const text = await res.text()
    // O prazo deste Pix (o gravado na tentativa), para o resumo mostrar o que ele cobra
    // (decisão do dono, 07/12/2026); o "chega até" contado de hoje, como na cotação.
    expect(JSON.parse(text)).toEqual({
      reference,
      // O valor que este Pix cobra (o da tentativa): o QR o mostra, não o resumo da tela.
      // Dentro da validade: sem a marca `vencido`.
      pix: { qrCode: 'copia-e-cola', qrCodeBase64: 'aW1n', expiresAt, totalCents: 11850 },
      days: { prazoMin: minDays, prazoMax: maxDays, chegaAte: expect.any(String) },
    })
    expect([before, after]).toContain(JSON.parse(text).days.chegaAte)
    expect(mpReads).toEqual([paymentId])
    // A tentativa reaberta tem o CPF do comprador gravado: ele não sai daqui.
    const stored = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
    expect(stored.contact?.cpf).toBe(BUYER_CPF)
    expect(text).not.toContain(BUYER_CPF)
  })

  test.each([
    ['serviço do frete', { shipping: { service: 'pac', seenCents: 2350 } }],
    // O mesmo serviço recotado na Entrega: o QR antigo cobraria outro frete que o da tela.
    ['frete visto (recotado, mais caro)', { shipping: { service: 'sedex', seenCents: 2351 } }],
    ['frete visto (recotado, mais barato)', { shipping: { service: 'sedex', seenCents: 2349 } }],
    ['endereço', { delivery: { ...checkoutData().delivery, number: '1001' } }],
    ['contato', { contact: { ...checkoutData().contact, phone: '11912345678' } }],
  ])(
    '%s diferente → { reference: null }, e o Pix que não bate mais é cancelado no MP',
    async (_, change) => {
      const { body, tx, paymentId } = await pendingPix()
      const res = await post({ ...body, ...change })
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ reference: null })
      // Decisão A do dono (07/12/2026): o QR antigo, que alguém ainda pode ter no app do banco,
      // não fica pagável com o carrinho, o endereço ou o frete de antes.
      expect(mpCancels).toEqual([paymentId])
      const stored = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
      expect(stored.status).toBe('cancelled')
    },
  )

  /** O Pix de uma variação cuja opção o dono apagou depois. */
  async function pixWithoutOption() {
    const context = { disableRevalidate: true }
    const unique = `${stamp}-${nextPaymentId()}`
    const type = await payload.create({
      collection: 'variantTypes',
      data: { name: `cor-pix-${unique}`, label: 'Cor' },
      context,
    })
    const option = await payload.create({
      collection: 'variantOptions',
      data: { variantType: type.id, label: 'Branca', value: 'branca' },
      context,
    })
    const sale = {
      priceInBRLEnabled: true,
      priceInBRL: 5000,
      inventory: 5,
      _status: 'published' as const,
      ...shippingData(),
    }
    const product = await payload.create({
      collection: 'products',
      data: {
        ...sale,
        title: `Guia Pix aberto ${unique}`,
        slug: `guia-pix-aberto-${unique}`,
        gallery: [{ image: await fakeMedia(payload) }],
        enableVariants: true,
        variantTypes: [type.id],
      },
      context,
    })
    const variant = await payload.create({
      collection: 'variants',
      data: { ...sale, product: product.id, options: [option.id] },
      context,
    })
    const pix = await pendingPix({ line: { product: product.id, variant: variant.id } })
    await payload.delete({ collection: 'variantOptions', id: option.id, context })
    return { ...pix, variant }
  }

  // Decisão do dono (24/12/2026): o Pix já gerado não muda por uma opção que sumiu do painel.
  test('a variação perdeu a opção depois do Pix, e o resto é igual → o mesmo Pix, sem cancelar', async () => {
    const { body, tx, reference } = await pixWithoutOption()
    expect(await (await post(body)).json()).toMatchObject({ reference })
    expect(mpCancels).toEqual([])
    const stored = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
    expect(stored.status).toBe('pending')
  })

  test('a variação perdeu a opção, e o Pix já foi pago → acompanhar: a tela vai à Confirmação dele', async () => {
    const { body, reference } = await pixWithoutOption()
    const pending = mpPayment
    mpPayment = (id) => ({ ...pending(id), status: 'processed', status_detail: 'accredited' })
    expect(await (await post(body)).json()).toEqual({ reference, acompanhar: true })
    expect(mpCancels).toEqual([])
  })

  type WithoutOption = Awaited<ReturnType<typeof pixWithoutOption>>
  test.each<[string, (pix: WithoutOption) => Promise<object>]>([
    [
      'a cliente mudou o endereço',
      async () => ({ delivery: { ...checkoutData().delivery, number: '1001' } }),
    ],
    [
      'a cliente mudou o carrinho',
      async ({ cart }) => {
        const items = cart.items!.map((item) => ({ ...item, quantity: 1 }))
        await payload.update({ collection: 'carts', id: cart.id, data: { items } })
        return {}
      },
    ],
    [
      'o estoque acabou',
      async ({ variant }) => {
        await payload.db.updateOne({
          collection: 'variants',
          where: { id: { equals: variant.id } },
          data: { inventory: 0 },
        })
        return {}
      },
    ],
  ])('a variação perdeu a opção, e %s → o Pix é cancelado no MP', async (_, change) => {
    const pix = await pixWithoutOption()
    const changed = await change(pix)
    expect(await (await post({ ...pix.body, ...changed })).json()).toEqual({ reference: null })
    expect(mpCancels).toEqual([pix.paymentId])
  })

  // P-1171 (item 4.4 da auditoria de 17/12/2026): o carrinho é da conta, e a impressão não leva o
  // e-mail. Antes, a conta que trocou de e-mail depois do Pix tinha "outro checkout": a tela
  // gerava um Pix novo e o de antes era cancelado.
  test('a conta trocou de e-mail depois do Pix → o mesmo Pix reaberto, sem cancelar', async () => {
    const { body, reference } = await pendingPix()
    await payload.db.updateOne({
      collection: 'users',
      where: { id: { equals: owner.id } },
      data: { email: `pix-aberto-dono-novo-${stamp}@exemplo.com.br` },
    })
    try {
      expect(await (await post(body)).json()).toMatchObject({ reference })
      expect(mpCancels).toEqual([])
    } finally {
      await payload.db.updateOne({
        collection: 'users',
        where: { id: { equals: owner.id } },
        data: { email: owner.email },
      })
    }
  })

  // Decisão do dono (07/12/2026): o prazo que a tela mostra cresceu (o frete recotado chega
  // depois) → o Pix antigo, que promete o prazo de antes, é cancelado como o que não bate mais.
  test('prazo visto maior que o do Pix → { reference: null }, e o Pix é cancelado no MP', async () => {
    const { body, tx, paymentId } = await pendingPix()
    const longer = { ...body.shipping, seenMaxDays: body.shipping.seenMaxDays + 1 }
    expect(await (await post({ ...body, shipping: longer })).json()).toEqual({ reference: null })
    expect(mpCancels).toEqual([paymentId])
    const stored = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
    expect(stored.status).toBe('cancelled')
    // Histórico (P-1130): o cancelamento entra com a origem desta rota.
    const { docs } = await payload.find({
      collection: 'paymentEvents',
      depth: 0,
      sort: ['createdAt', 'id'],
      where: { transaction: { equals: tx.id } },
    })
    expect(docs.at(-1)).toMatchObject({ source: 'pix-aberto', status: 'cancelled', paymentId })
  })

  test.each([
    ['igual', 0],
    ['menor (só o maior cancela)', -1],
    ['sem ele (página de antes)', null],
  ])('prazo visto %s → o mesmo código, nada cancelado', async (_, delta) => {
    const { body, reference } = await pendingPix()
    const { seenMaxDays, ...rest } = body.shipping
    const shipping = delta === null ? rest : { ...rest, seenMaxDays: seenMaxDays + delta }
    expect(await (await post({ ...body, shipping })).json()).toMatchObject({ reference })
    expect(mpCancels).toEqual([])
  })

  test('prazo visto fora do formato → 400 { reference: null }, nada cancelado', async () => {
    const { body } = await pendingPix()
    const res = await post({ ...body, shipping: { ...body.shipping, seenMaxDays: -1 } })
    expect(res.status).toBe(400)
    expect(mpCancels).toEqual([])
  })

  test.each([
    ['quantidade', 'quantity'],
    ['preço', 'price'],
  ])('itens diferentes (%s, lidos do banco) → { reference: null }', async (_, what) => {
    const { body, cart } = await pendingPix()
    if (what === 'quantity') {
      await payload.update({
        collection: 'carts',
        id: cart.id,
        data: { items: [{ product: productID, quantity: 1 }] },
      })
    } else {
      await payload.update({
        collection: 'products',
        id: productID,
        data: { priceInBRL: 4990 },
        context: { disableRevalidate: true },
      })
    }
    try {
      expect(await (await post(body)).json()).toEqual({ reference: null })
      // o carrinho ou o preço mudou depois do Pix: ele é cancelado (decisão A do dono)
      expect(mpCancels).toHaveLength(1)
    } finally {
      await payload.update({
        collection: 'products',
        id: productID,
        data: { priceInBRL: 5000 },
        context: { disableRevalidate: true },
      })
    }
  })

  // P-1213: vencido há pouco, ainda nos 2 min da folga (`PIX_EXPIRY_MARGIN_MS`), o Pix pode ter
  // sido pago no último instante: a rota o devolve, e a tela, vendo-o vencido, não mostra o código
  // e segue conferindo pela folga ("venceu, se já pagou aparece aqui", item 2.1).
  test('vencido há 1 min, dentro da folga → o mesmo Pix (a tela o dá por vencido e espera a folga)', async () => {
    const { body, reference } = await pendingPix()
    const expiresAt = new Date(Date.now() - 60_000).toISOString()
    const read = mpPayment
    mpPayment = (id) => ({ ...read(id), date_of_expiration: expiresAt })
    const answer = await (await post(body)).json()
    // `vencido` pelo relógio do servidor: o do aparelho pode estar atrasado e mostraria o código.
    expect(answer).toMatchObject({ reference, pix: { expiresAt, vencido: true } })
    expect(mpCancels).toEqual([])
  })

  test.each([
    ['vencido além da folga', { date_of_expiration: new Date(Date.now() - 121_000).toISOString() }],
    ['cancelado no MP', { status: 'canceled', status_detail: 'expired' }],
    ['de outra tentativa', { external_reference: 'outra-referencia' }],
    ['sem a imagem do QR (a tela mostraria um QR quebrado)', { qr: { qr_code: 'copia-e-cola' } }],
    ['sem o código copia e cola', { qr: { qr_code_base64: 'aW1n' } }],
  ])('Pix %s → { reference: null }', async (_, mp) => {
    const { body } = await pendingPix()
    const read = mpPayment
    mpPayment = (id) => ({ ...read(id), ...mp })
    expect(await (await post(body)).json()).toEqual({ reference: null })
  })

  // P-2495: o Pix vencido que a loja não conseguiu cancelar segue pendente no banco; o cartão
  // pago depois dele (o desafio do banco, a cliente foi ao app e a aba recarregou) não some atrás
  // dele: a rota responde o cartão, como sem Pix nenhum.
  test.each([
    ['vencido além da folga', { date_of_expiration: new Date(Date.now() - 121_000).toISOString() }],
    ['cancelado no MP', { status: 'canceled', status_detail: 'expired' }],
  ])('Pix %s e o desafio do cartão aberto depois → o desafio do cartão', async (_, mp) => {
    const { body, cart } = await pendingPix()
    const read = mpPayment
    mpPayment = (id) => ({ ...read(id), ...mp })
    const reference = crypto.randomUUID()
    await payload.create({
      collection: 'transactions',
      data: {
        customer: owner.id,
        amount: 11850,
        currency: 'BRL',
        cart: cart.id,
        paymentMethod: 'mercadopago',
        status: 'pending',
        mercadopago: {
          reference,
          paymentMethodId: 'master',
          paymentId: nextPaymentId(),
          statusDetail: 'pending_challenge',
        },
      },
    })
    expect(await (await post(body)).json()).toEqual({
      reference,
      cartao: 'desafio',
      ate: expect.any(String),
    })
    expect(mpCancels).toEqual([])
  })

  // P-1128: o Pix desta tentativa pago (o aviso ainda não chegou) ou em análise não deixa a tela
  // seguir para um pagamento novo (que seria recusado): ela acompanha na Confirmação, onde o
  // estado da compra concilia. Nada cancelado, nada liquidado aqui.
  test.each([
    ['pago', { status: 'processed', status_detail: 'accredited' }],
    ['em análise', { status: 'in_review', status_detail: 'in_review' }],
  ])('Pix %s no MP → { reference, acompanhar: true }, nada cancelado', async (_, mp) => {
    const { body, tx, reference } = await pendingPix()
    const read = mpPayment
    mpPayment = (id) => ({ ...read(id), ...mp })
    const res = await post(body)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({ reference, acompanhar: true })
    expect(mpCancels).toEqual([])
    const stored = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
    expect(stored.status).toBe('pending')
  })

  test('Pix pago de outra tentativa → { reference: null } (a referência desta nunca é dada por outra)', async () => {
    const { body } = await pendingPix()
    const read = mpPayment
    mpPayment = (id) => ({
      ...read(id),
      status: 'processed',
      status_detail: 'accredited',
      external_reference: 'outra-referencia',
    })
    expect(await (await post(body)).json()).toEqual({ reference: null })
  })

  // Lote de Minors do fechamento (07/12/2026, dinheiro): o QR reaberto diz o valor da tentativa;
  // o MP cobrando outro (ou sem dizer qual), o Pix não reabre e é cancelado, como todo Pix que
  // não bate mais (o QR antigo pode estar aberto no app do banco).
  test.each([
    ['cobrando outro valor no MP', { total_amount: '99.00' }],
    ['sem o valor no MP', { total_amount: undefined }],
  ])('Pix %s → { reference: null }, e ele é cancelado no MP', async (_, mp) => {
    const { body, paymentId } = await pendingPix()
    const read = mpPayment
    mpPayment = (id) => ({ ...read(id), ...mp })
    expect(await (await post(body)).json()).toEqual({ reference: null })
    expect(mpCancels).toEqual([paymentId])
  })

  // Revisão de pagamento (07/12/2026): como na reconciliação do `initiate` (`sameReference`),
  // o pagamento do MP que aponta para outra tentativa nunca é cancelado por esta.
  test('não bate mais, mas o pagamento no MP é de outra tentativa → nada é cancelado; { reference: null }', async () => {
    const { body, tx, paymentId } = await pendingPix()
    const read = mpPayment
    mpPayment = (id) => ({ ...read(id), external_reference: 'outra-referencia' })
    expect(
      await (await post({ ...body, contact: { ...body.contact, phone: '11912345678' } })).json(),
    ).toEqual({
      reference: null,
    })
    expect(mpReads).toEqual([paymentId])
    expect(mpCancels).toEqual([])
    const stored = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
    expect(stored.status).toBe('pending')
  })

  test('mesma impressão → nada é cancelado', async () => {
    const { body } = await pendingPix()
    await post(body)
    expect(mpCancels).toEqual([])
  })

  test('tentativa sem a impressão gravada (anterior ao checkout) → { reference: null }, nada é cancelado', async () => {
    const { body, tx } = await pendingPix()
    await payload.db.updateOne({
      collection: 'transactions',
      where: { id: { equals: tx.id } },
      data: { checkoutFingerprint: null },
    })
    expect(await (await post(body)).json()).toEqual({ reference: null })
    expect(mpCancels).toEqual([])
  })

  test('o cancelamento falha e a nova leitura diz pendente → { reference: null }, a tentativa segue aberta, vai ao log e o cancelamento só deste Pix entra na fila', async () => {
    const { body, tx, cart } = await pendingPix()
    await clearPaymentJobs(payload)
    vi.mocked(Order.prototype.cancel).mockRejectedValueOnce(new Error('fetch failed'))
    const error = vi.spyOn(payload.logger, 'error')
    expect(
      await (await post({ ...body, contact: { ...body.contact, phone: '11912345678' } })).json(),
    ).toEqual({
      reference: null,
    })
    const stored = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
    expect(stored.status).toBe('pending')
    // Segue pagável (dentro da validade): o alerta, só com o id da tentativa.
    expect(error).toHaveBeenCalledWith({
      msg: 'ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)',
      transactionID: tx.id,
    })
    // A fila tenta de novo mesmo que a cliente feche a aba (só ele, nunca o Pix novo do carrinho).
    expect(await queuedOtherPix(payload)).toEqual([
      { cart: cart.id, paid: tx.id, only: tx.id, mark: expect.any(Number) },
    ])
    await clearPaymentJobs(payload)
  })

  // P-2495: o Pix de um checkout mudado que o MP não deixou cancelar não esconde o cartão pago
  // depois dele; o descarte dele segue na fila.
  test.each([
    ['o cancelamento falha', 'cancel'],
    ['o pagamento aponta para outra tentativa', 'reference'],
  ] as const)(
    'checkout mudado, %s, e o desafio do cartão aberto depois → o desafio do cartão',
    async (_, how) => {
      const { body, cart } = await pendingPix()
      await clearPaymentJobs(payload)
      if (how === 'cancel') {
        vi.mocked(Order.prototype.cancel).mockRejectedValueOnce(new Error('fetch failed'))
      } else {
        const read = mpPayment
        mpPayment = (id) => ({ ...read(id), external_reference: 'outra-referencia' })
      }
      const reference = crypto.randomUUID()
      await payload.create({
        collection: 'transactions',
        data: {
          customer: owner.id,
          amount: 11850,
          currency: 'BRL',
          cart: cart.id,
          paymentMethod: 'mercadopago',
          status: 'pending',
          mercadopago: {
            reference,
            paymentMethodId: 'master',
            paymentId: nextPaymentId(),
            statusDetail: 'pending_challenge',
          },
        },
      })
      const changed = { ...body, contact: { ...body.contact, phone: '11912345678' } }
      expect(await (await post(changed)).json()).toEqual({
        reference,
        cartao: 'desafio',
        ate: expect.any(String),
      })
      await clearPaymentJobs(payload)
    },
  )

  test('o cancelamento falha 3 vezes seguidas (a tela pergunta de novo) → o cancelamento entra na fila uma vez só', async () => {
    const { body, tx, cart } = await pendingPix()
    await clearPaymentJobs(payload)
    vi.mocked(Order.prototype.cancel).mockRejectedValue(new Error('fetch failed'))
    const changed = { ...body, contact: { ...body.contact, phone: '11912345678' } }
    for (let i = 0; i < 3; i++) {
      expect(await (await post(changed)).json()).toEqual({ reference: null })
    }
    expect(await queuedOtherPix(payload)).toEqual([
      { cart: cart.id, paid: tx.id, only: tx.id, mark: expect.any(Number) },
    ])
    await clearPaymentJobs(payload)
  })

  test('o checkout mudou e a leitura do MP falha antes de cancelar → 503, nada cancelado agora, e o cancelamento só deste Pix entra na fila', async () => {
    const { body, tx, cart } = await pendingPix()
    await clearPaymentJobs(payload)
    vi.mocked(Order.prototype.get).mockRejectedValueOnce(new Error('fetch failed'))
    const res = await post({ ...body, contact: { ...body.contact, phone: '11912345678' } })
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ reference: null })
    expect(mpCancels).toEqual([])
    const stored = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
    expect(stored.status).toBe('pending')
    expect(await queuedOtherPix(payload)).toEqual([
      { cart: cart.id, paid: tx.id, only: tx.id, mark: expect.any(Number) },
    ])
    await clearPaymentJobs(payload)
  })

  describe('o teto de tempo da rota (15 s)', () => {
    /** Uma chamada ao MP que só responde quando o teste solta; avisa quando começou. */
    function hang() {
      let release!: () => void
      let started!: () => void
      const released = new Promise<void>((resolve) => (release = resolve))
      const began = new Promise<void>((resolve) => (started = resolve))
      return { release, began, wait: () => (started(), released) }
    }
    afterEach(() => vi.useRealTimers())

    test('mesmo checkout e o MP sem responder → 503 "não sei" aos 15 s, nada entra na fila', async () => {
      const { body } = await pendingPix()
      await clearPaymentJobs(payload)
      const read = hang()
      const answer = vi.mocked(Order.prototype.get).getMockImplementation()!
      vi.mocked(Order.prototype.get).mockImplementationOnce((async (args: { id: string }) => {
        await read.wait()
        return answer(args as never)
      }) as never)
      const warn = vi.spyOn(payload.logger, 'warn')
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
      const pending = post(body)
      await read.began
      await vi.advanceTimersByTimeAsync(14_900)
      let done = false
      void pending.then(() => (done = true))
      await Promise.resolve()
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(100)
      const res = await pending
      expect(res.status).toBe(503)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(await res.json()).toEqual({ reference: null })
      expect(warn).toHaveBeenCalledWith({
        msg: 'Pix aberto: passou do teto de tempo; respondeu "não sei"',
      })
      // A leitura que chega depois não responde a ninguém nem cancela nada.
      read.release()
      await vi.waitFor(() => expect(mpReads).toHaveLength(1))
      expect(mpCancels).toEqual([])
      expect(await queuedOtherPix(payload)).toEqual([])
    })

    test('o checkout mudou e a leitura no MP sem responder → 503 "não sei" aos 15 s, e o cancelamento só deste Pix vai à fila', async () => {
      const { body, tx, cart } = await pendingPix()
      await clearPaymentJobs(payload)
      const read = hang()
      const answer = vi.mocked(Order.prototype.get).getMockImplementation()!
      vi.mocked(Order.prototype.get).mockImplementationOnce((async (args: { id: string }) => {
        await read.wait()
        return answer(args as never)
      }) as never)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
      const pending = post({ ...body, contact: { ...body.contact, phone: '11912345678' } })
      await read.began
      await vi.advanceTimersByTimeAsync(15_000)
      const res = await pending
      expect(res.status).toBe(503)
      expect(await res.json()).toEqual({ reference: null })
      expect(await queuedOtherPix(payload)).toEqual([
        { cart: cart.id, paid: tx.id, only: tx.id, mark: expect.any(Number) },
      ])
      // A leitura que responde depois não cancela direto: só a fila, pela marca dela.
      read.release()
      await vi.waitFor(() => expect(mpReads).toHaveLength(1))
      await new Promise((resolve) => setImmediate(resolve))
      expect(mpCancels).toEqual([])
      expect(
        (await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })).status,
      ).toBe('pending')
      await runOtherPixJobs(payload, mercadoPagoGateway)
      expect(mpCancels).toEqual([tx.mercadopago!.paymentId])
      await clearPaymentJobs(payload)
    })

    test.each([
      ['responde', false],
      ['falha', true],
    ])(
      'passou do teto e a cliente volta ao checkout deste Pix: a leitura que chega depois (%s) não cancela o QR que a tela mostra',
      async (_, fails) => {
        const { body, tx } = await pendingPix()
        await clearPaymentJobs(payload)
        const read = hang()
        const answer = vi.mocked(Order.prototype.get).getMockImplementation()!
        vi.mocked(Order.prototype.get).mockImplementationOnce((async (args: { id: string }) => {
          await read.wait()
          if (fails) throw new Error('fetch failed')
          return answer(args as never)
        }) as never)
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
        const changed = post({ ...body, contact: { ...body.contact, phone: '11912345678' } })
        await read.began
        await vi.advanceTimersByTimeAsync(15_000)
        expect((await changed).status).toBe(503)
        vi.useRealTimers()
        // De volta ao checkout deste Pix: o mesmo código (e a marca de descartado sai).
        expect(await (await post(body)).json()).toMatchObject({ pix: { qrCode: 'copia-e-cola' } })
        read.release()
        // A do checkout de volta e, agora, a que estava presa (a que falha não chega ao MP falso).
        await vi.waitFor(() => expect(mpReads).toHaveLength(fails ? 1 : 2))
        await new Promise((resolve) => setImmediate(resolve))
        await runOtherPixJobs(payload, mercadoPagoGateway)
        expect(mpCancels).toEqual([])
        expect(
          (await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })).status,
        ).toBe('pending')
        await clearPaymentJobs(payload)
      },
    )
  })

  test('o cancelamento responde `in_review` (no sandbox, pago no instante do cancelamento) → acompanhar, a tentativa segue aberta e o alerta de que pode ser aprovado', async () => {
    const { body, tx, reference } = await pendingPix()
    mpCancel = (id) => ({ ...mpPayment(id), status: 'in_review', status_detail: 'in_review' })
    const error = vi.spyOn(payload.logger, 'error')
    const warn = vi.spyOn(payload.logger, 'warn')
    // P-1128: em análise, nada a pagar de novo; a Confirmação acompanha.
    expect(
      await (await post({ ...body, contact: { ...body.contact, phone: '11912345678' } })).json(),
    ).toEqual({ reference, acompanhar: true })
    const stored = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
    expect(stored.status).toBe('pending')
    expect(error).toHaveBeenCalledWith({
      msg: 'ALERTA: Pix em análise no Mercado Pago depois do cancelamento: pode ser aprovado',
      transactionID: tx.id,
    })
    expect(warn).not.toHaveBeenCalledWith(
      expect.objectContaining({ msg: 'Pix anterior não cancelado no Mercado Pago' }),
    )
  })

  test('o cancelamento responde numa situação que a loja não conhece → acompanhar: o "Pagar" também esperaria', async () => {
    const { body, reference } = await pendingPix()
    mpCancel = (id) => ({ ...mpPayment(id), status: 'novo_status', status_detail: 'novo' })
    expect(
      await (await post({ ...body, contact: { ...body.contact, phone: '11912345678' } })).json(),
    ).toEqual({ reference, acompanhar: true })
  })

  /** O Pix como o MP o lê criado sem código ainda (order `processing`/`in_process`, P-1106). */
  const generating =
    (pix: typeof mpPayment) =>
    (id: string): MpPix => ({
      ...pix(id),
      status: 'processing',
      status_detail: 'in_process',
      qr: undefined,
    })

  test('o checkout mudou e o Pix ainda está sendo gerado (sem código) → { reference: null } sem cancelar (a API não cancela) e sem alerta falso; o cancelamento só deste Pix vai para a fila (P-1106)', async () => {
    const { body, tx, cart } = await pendingPix()
    await clearPaymentJobs(payload)
    mpPayment = generating(mpPayment)
    const error = vi.spyOn(payload.logger, 'error')
    expect(
      await (await post({ ...body, contact: { ...body.contact, phone: '11912345678' } })).json(),
    ).toEqual({ reference: null })
    expect(mpCancels).toEqual([])
    const stored = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
    expect(stored.status).toBe('pending')
    expect(error).not.toHaveBeenCalledWith(expect.objectContaining({ transactionID: tx.id }))
    // Só este Pix: um Pix novo do carrinho, criado depois, não é tocado pela tarefa.
    expect(await queuedOtherPix(payload)).toEqual([
      { cart: cart.id, paid: tx.id, only: tx.id, mark: expect.any(Number) },
    ])
    await clearPaymentJobs(payload)
  })

  // Cada F5 do Pagamento pergunta de novo: o cancelamento deste Pix entra na fila uma vez só (a
  // tarefa já se repete sozinha enquanto ele é gerado), nunca uma fila por recarga.
  test('o checkout mudou, o Pix sendo gerado e a tela pergunta 3 vezes → o cancelamento dele entra na fila uma vez só', async () => {
    const { body, tx, cart } = await pendingPix()
    await clearPaymentJobs(payload)
    mpPayment = generating(mpPayment)
    const changed = { ...body, contact: { ...body.contact, phone: '11912345678' } }
    for (let i = 0; i < 3; i++) {
      expect(await (await post(changed)).json()).toEqual({ reference: null })
    }
    expect(await queuedOtherPix(payload)).toEqual([
      { cart: cart.id, paid: tx.id, only: tx.id, mark: expect.any(Number) },
    ])
    await clearPaymentJobs(payload)
  })

  // Duas abas recarregando juntas: a contagem única no banco, na transação da fila, nunca 2 tarefas.
  test('duas abas perguntam ao mesmo tempo → o cancelamento entra na fila uma vez só', async () => {
    const { body, tx, cart } = await pendingPix()
    await clearPaymentJobs(payload)
    mpPayment = generating(mpPayment)
    const changed = { ...body, contact: { ...body.contact, phone: '11912345678' } }
    const answers = await Promise.all([post(changed), post(changed), post(changed)])
    for (const res of answers) expect(await res.json()).toEqual({ reference: null })
    expect(await queuedOtherPix(payload)).toEqual([
      { cart: cart.id, paid: tx.id, only: tx.id, mark: expect.any(Number) },
    ])
    await clearPaymentJobs(payload)
  })

  test('mesmo checkout e o Pix ainda sendo gerado → acompanhar na Confirmação (é o Pix deste checkout), nada cancelado', async () => {
    const { body, reference } = await pendingPix()
    mpPayment = generating(mpPayment)
    expect(await (await post(body)).json()).toEqual({ reference, acompanhar: true })
    expect(mpCancels).toEqual([])
  })

  // Revisão final do ramo (21/12/2026): a tarefa da fila cancelava o Pix que a cliente voltou a
  // acompanhar (mudou a entrega, desfez a mudança e recarregou).
  test.each([
    ['ainda sem o código: acompanhar na Confirmação', false],
    ['com o código já pronto: o mesmo QR reaberto', true],
  ])(
    'o checkout mudou com o Pix sendo gerado e voltou ao de antes (%s) → a fila não cancela o Pix que a tela mostra',
    async (_, codeFirst) => {
      const { body, tx, cart, reference } = await pendingPix()
      await clearPaymentJobs(payload)
      const ready = mpPayment
      mpPayment = generating(ready)
      const changed = { ...body, contact: { ...body.contact, phone: '11912345678' } }
      expect(await (await post(changed)).json()).toEqual({ reference: null })
      expect(await queuedOtherPix(payload)).toEqual([
        { cart: cart.id, paid: tx.id, only: tx.id, mark: expect.any(Number) },
      ])
      if (codeFirst) mpPayment = ready
      const back = await (await post(body)).json()
      if (codeFirst) expect(back).toMatchObject({ reference, pix: { qrCode: 'copia-e-cola' } })
      else expect(back).toEqual({ reference, acompanhar: true })
      // O código chega; a fila roda depois.
      mpPayment = ready
      await runOtherPixJobs(payload, mercadoPagoGateway)
      expect(mpCancels).toEqual([])
      expect(
        (await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })).status,
      ).toBe('pending')
      expect(await laterOtherPix(payload)).toEqual([])
      await clearPaymentJobs(payload)
    },
  )

  // A cliente volta ao checkout do Pix enquanto a tarefa o lê no MP: conferida de novo logo antes
  // de cancelar, a marca apagada segura o cancelamento.
  test('a cliente volta ao checkout dele enquanto a fila lê o Pix → a fila não o cancela', async () => {
    const { body, tx } = await pendingPix()
    await clearPaymentJobs(payload)
    const ready = mpPayment
    mpPayment = generating(ready)
    const changed = { ...body, contact: { ...body.contact, phone: '11912345678' } }
    expect(await (await post(changed)).json()).toEqual({ reference: null })
    mpPayment = ready
    const read = vi.mocked(Order.prototype.get).getMockImplementation()!
    vi.mocked(Order.prototype.get).mockImplementation(async (args) => {
      await keepPix(payload, tx.id)
      return read(args)
    })
    await runOtherPixJobs(payload, mercadoPagoGateway)
    expect(mpReads.length).toBeGreaterThan(0)
    expect(mpCancels).toEqual([])
    expect(await laterOtherPix(payload)).toEqual([])
    await clearPaymentJobs(payload)
  })

  // Uma tarefa viva por Pix: a de antes de voltar ao checkout dele para sozinha (a senha da marca
  // mudou), e só a nova se repete enquanto ele é gerado (nunca duas, nem dois avisos ao dono).
  test('mudou, voltou e mudou de novo, ainda sem o código → só a tarefa nova volta à fila', async () => {
    const { body, tx, cart } = await pendingPix()
    await clearPaymentJobs(payload)
    mpPayment = generating(mpPayment)
    const changed = { ...body, contact: { ...body.contact, phone: '11912345678' } }
    expect(await (await post(changed)).json()).toEqual({ reference: null })
    const [first] = await queuedOtherPix(payload)
    expect((await (await post(body)).json()).acompanhar).toBe(true)
    expect(await (await post(changed)).json()).toEqual({ reference: null })
    const queued = await queuedOtherPix(payload)
    expect(queued).toHaveLength(2)
    expect(queued[1]!.mark).not.toBe(first!.mark)
    await runOtherPixJobs(payload, mercadoPagoGateway)
    expect(mpCancels).toEqual([])
    expect(await laterOtherPix(payload)).toEqual([
      {
        cart: cart.id,
        paid: tx.id,
        only: tx.id,
        mark: queued[1]!.mark,
        waitUntil: expect.any(String),
      },
    ])
    await clearPaymentJobs(payload)
  })

  test('mudou, voltou e mudou de novo, com o Pix sendo gerado → a fila cancela o Pix antigo (uma vez)', async () => {
    const { body, tx, paymentId } = await pendingPix()
    await clearPaymentJobs(payload)
    const ready = mpPayment
    mpPayment = generating(ready)
    const changed = { ...body, contact: { ...body.contact, phone: '11912345678' } }
    expect(await (await post(changed)).json()).toEqual({ reference: null })
    expect((await (await post(body)).json()).acompanhar).toBe(true)
    expect(await (await post(changed)).json()).toEqual({ reference: null })
    mpPayment = ready
    await runOtherPixJobs(payload, mercadoPagoGateway)
    expect(mpCancels).toEqual([paymentId])
    expect(
      (await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })).status,
    ).toBe('cancelled')
    await clearPaymentJobs(payload)
  })

  // P-1128: antes, `{ reference: null }` levava a um carrinho vazio (o comprado sai do navegador).
  test('pago no instante do cancelamento → vira pedido; a tela acompanha na Confirmação', async () => {
    const { body, tx, reference } = await pendingPix()
    mpCancel = (id) => ({
      ...mpPayment(id),
      status: 'processed',
      status_detail: 'accredited',
      total_amount: '118.50',
    })
    expect(
      await (await post({ ...body, contact: { ...body.contact, phone: '11912345678' } })).json(),
    ).toEqual({ reference, acompanhar: true })
    const stored = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
    expect(stored.status).toBe('succeeded')
    expect(stored.order).toBeTruthy()
  })

  // Aprovado no MP e sem pedido aqui (o valor não bate: dinheiro recebido sem pedido, marcado e
  // avisado ao dono): nada a pagar de novo (o pagamento novo daria 503); a Confirmação acompanha.
  test('aprovado no cancelamento com outro valor (sem pedido) → acompanhar, sem pedido criado', async () => {
    const { body, tx, reference } = await pendingPix()
    mpCancel = (id) => ({
      ...mpPayment(id),
      status: 'processed',
      status_detail: 'accredited',
      total_amount: '99.00',
    })
    expect(
      await (await post({ ...body, contact: { ...body.contact, phone: '11912345678' } })).json(),
    ).toEqual({ reference, acompanhar: true })
    const stored = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
    expect(stored.order).toBeFalsy()
  })

  test('outra tentativa do carrinho aprovada sem pedido → { reference: null }: o QR não volta, e nada é lido nem cancelado', async () => {
    const { body, tx } = await pendingPix()
    await payload.create({
      collection: 'transactions',
      data: {
        customer: owner.id,
        amount: 11850,
        currency: 'BRL',
        cart: body.cartID,
        paymentMethod: 'mercadopago',
        items: [{ product: productID, quantity: 2, title: 'Vela', unitPrice: 5000 }],
        status: 'expired',
        paymentIssue: 'aprovado sem pedido',
        mercadopago: { reference: crypto.randomUUID(), paymentId: nextPaymentId() },
      },
    })
    const res = await post(body)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ reference: null })
    expect(mpReads).toEqual([])
    expect(mpCancels).toEqual([])
    expect(
      (await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })).status,
    ).toBe('pending')
  })

  // O dinheiro foi aprovado: a Confirmação dela diz o que houve, com o checkout igual ou mudado.
  test('esta tentativa com valor diferente → acompanhar, nunca outro Pix', async () => {
    const { body, tx, reference } = await pendingPix()
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { paymentIssue: 'valor diferente' },
    })
    mpPayment = () => ({
      status: 'processed',
      status_detail: 'accredited',
      total_amount: '99.00',
      external_reference: reference,
    })
    mpCancel = mpPayment
    const follow = { reference, acompanhar: true }
    expect(await (await post(body)).json()).toEqual(follow)
    expect(
      await (await post({ ...body, contact: { ...body.contact, phone: '11912345678' } })).json(),
    ).toEqual(follow)
  })

  test('transação já fechada (cancelada) → { reference: null }, sem ler o MP', async () => {
    const { body, tx } = await pendingPix()
    await payload.update({ collection: 'transactions', id: tx.id, data: { status: 'cancelled' } })
    expect(await (await post(body)).json()).toEqual({ reference: null })
    expect(mpReads).toEqual([])
  })

  test.each<[string, Record<string, string>]>([
    ['outro site', { 'Sec-Fetch-Site': 'cross-site' }],
    ['outro subdomínio', { 'Sec-Fetch-Site': 'same-site' }],
    ['outra origem, sem Sec-Fetch-Site (navegador antigo)', { Origin: 'https://golpe.example' }],
  ])('pedido de %s → 403 { reference: null }, sem ler nem cancelar no MP', async (_, from) => {
    const { body, tx } = await pendingPix()
    const res = await post(
      { ...body, contact: { ...body.contact, phone: '11912345678' } },
      { Authorization: `JWT ${ownerToken}`, ...from },
    )
    expect(res.status).toBe(403)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ reference: null })
    expect(mpReads).toEqual([])
    expect(mpCancels).toEqual([])
    expect(
      (await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })).status,
    ).toBe('pending')
  })

  test('a própria loja, com a Origin dela → o mesmo Pix', async () => {
    const { body, reference } = await pendingPix()
    const res = await post(body, {
      Authorization: `JWT ${ownerToken}`,
      'Sec-Fetch-Site': 'same-origin',
      Origin: payload.config.serverURL,
    })
    expect(await res.json()).toMatchObject({ reference })
  })

  test('carrinho de convidado, mesmo com o segredo certo, → 404; sem login, 401; nada revelado', async () => {
    const { body } = await pendingPix({ customer: null })
    expect(body).toHaveProperty('secret')
    for (const [headers, status] of [
      [{}, 401],
      [undefined, 404],
    ] as const) {
      const res = await post(body, headers)
      expect(res.status).toBe(status)
      expect(await res.json()).toEqual({ reference: null })
    }
    expect(mpReads).toEqual([])
  })

  test('carrinho de conta: o dono logado → o mesmo código; outra conta → 404; sem login → 401', async () => {
    const { body, reference } = await pendingPix()
    const asOwner = await post(body, { Authorization: `JWT ${ownerToken}` })
    expect(asOwner.status).toBe(200)
    expect(await asOwner.json()).toMatchObject({ reference, pix: { qrCode: 'copia-e-cola' } })
    const asOther = await post(body, { Authorization: `JWT ${otherToken}` })
    expect(asOther.status).toBe(404)
    expect(await asOther.json()).toEqual({ reference: null })
    expect((await post(body, {})).status).toBe(401)
  })

  test('um e-mail a mais no corpo é ignorado: a impressão não leva e-mail (P-1171), o mesmo Pix', async () => {
    const { body, reference } = await pendingPix()
    const res = await post(
      { ...body, email: 'outro@exemplo.com.br' },
      {
        Authorization: `JWT ${ownerToken}`,
      },
    )
    expect(await res.json()).toMatchObject({ reference })
  })

  test('MP fora do ar → 503 { reference: null } (a tela não sabe se há Pix aberto); com o mesmo checkout, nada entra na fila', async () => {
    const { body } = await pendingPix()
    await clearPaymentJobs(payload)
    mpPayment = () => {
      throw new Error('fetch failed')
    }
    const res = await post(body)
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ reference: null })
    expect(await queuedOtherPix(payload)).toEqual([])
  })

  test('MP fora do ar: o log leva só o nome e o código do erro, sem a mensagem', async () => {
    const { body } = await pendingPix()
    mpPayment = () => {
      throw Object.assign(new Error(`fetch failed: ${EMAIL}`), { cause: { code: 'ECONNRESET' } })
    }
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await post(body)).status).toBe(503)
    expect(log.mock.calls).toEqual([
      ['Pix aberto: falhou', { errorName: 'Error', code: 'ECONNRESET' }],
    ])
  })

  test.each([
    ['JSON inválido', '{'],
    [
      'sem o contato',
      {
        cartID: 1,
        email: EMAIL,
        delivery: checkoutData().delivery,
        shipping: { service: 'sedex', seenCents: 2350 },
      },
    ],
    [
      'sem o frete visto',
      {
        cartID: 1,
        email: EMAIL,
        contact: checkoutData().contact,
        delivery: checkoutData().delivery,
        shipping: { service: 'sedex' },
      },
    ],
    [
      'frete visto que não é um valor em centavos',
      {
        cartID: 1,
        email: EMAIL,
        contact: checkoutData().contact,
        delivery: checkoutData().delivery,
        shipping: { service: 'sedex', seenCents: 23.5 },
      },
    ],
  ])('%s → 400 { reference: null }', async (_, body) => {
    const res = await post(body)
    expect(res.status).toBe(400)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({ reference: null })
  })

  test('corpo acima de 16 KB → 400, mesmo sendo um pedido válido (com o teto exato passa)', async () => {
    const { body, reference } = await pendingPix()
    const json = JSON.stringify(body)
    // O JSON aceita espaços no fim: o mesmo pedido com exatamente o teto e 1 byte acima.
    const padded = (bytes: number) => json + ' '.repeat(bytes - Buffer.byteLength(json))
    expect(await (await post(padded(16_384))).json()).toMatchObject({ reference })
    const res = await post(padded(16_385))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ reference: null })
  })
})

/**
 * A volta ao Pagamento (F5, ou o navegador que recarregou a aba na ida ao app do banco) também vê
 * o cartão desta compra (A2 do item 5 da revisão da etapa 11): só pelo banco, sem ler nem cancelar
 * nada no MP.
 */
describe('POST /checkout/pix-aberto: o cartão desta compra', () => {
  /** Uma tentativa de cartão do carrinho, gravada como o `initiatePayment` grava. */
  async function cardAttempt(
    cartID: number,
    opts: {
      status?: 'pending' | 'processing' | 'succeeded'
      paymentId?: string | null
      statusDetail?: string
      issue?: string
      minutesAgo?: number
    } = {},
  ) {
    const reference = crypto.randomUUID()
    const paymentId = opts.paymentId === undefined ? nextPaymentId() : opts.paymentId
    const tx = await payload.create({
      collection: 'transactions',
      data: {
        customer: owner.id,
        amount: 11850,
        currency: 'BRL',
        cart: cartID,
        paymentMethod: 'mercadopago',
        status: opts.status ?? 'pending',
        mercadopago: {
          reference,
          paymentMethodId: 'master',
          ...(paymentId ? { paymentId } : {}),
          ...(opts.statusDetail ? { statusDetail: opts.statusDetail } : {}),
        },
        ...(opts.issue ? { paymentIssue: opts.issue as never } : {}),
      },
    })
    if (opts.minutesAgo) {
      await payload.update({
        collection: 'transactions',
        id: tx.id,
        data: { createdAt: new Date(Date.now() - opts.minutesAgo * 60_000).toISOString() },
      })
    }
    return { tx, reference }
  }

  /** O carrinho da dona, sem Pix, e o corpo que a tela manda. */
  async function cartOnly() {
    const { contact, delivery, shipping } = checkoutData()
    const cart = await payload.create({
      collection: 'carts',
      data: { items: [{ product: productID, quantity: 2 }], currency: 'BRL', customer: owner.id },
    })
    const body = {
      cartID: cart.id,
      contact,
      delivery,
      shipping: {
        service: shipping.service,
        seenCents: shipping.cents,
        seenMaxDays: shipping.maxDays,
      },
    }
    return { cart, body }
  }

  test.each([
    ['em análise no MP', { statusDetail: 'pending_review_manual' }],
    ['enviado e sem resposta (sem o id do pagamento)', { paymentId: null }],
    [
      'sendo aprovado (`processing`)',
      { status: 'processing' as const, statusDetail: 'accredited' },
    ],
    ['aprovado, à espera do pedido', { statusDetail: 'accredited' }],
  ])('cartão %s → acompanhar na Confirmação dele, sem ler o MP', async (_, opts) => {
    const { cart, body } = await cartOnly()
    const { reference } = await cardAttempt(cart.id, opts)
    const res = await post(body)
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({ reference, acompanhar: true })
    expect(mpReads).toEqual([])
    expect(mpCancels).toEqual([])
  })

  test('desafio do banco ainda aberto → desafio, com o fim da espera dele, sem ler o MP', async () => {
    const { cart, body } = await cartOnly()
    const { tx, reference } = await cardAttempt(cart.id, {
      statusDetail: 'pending_challenge',
      minutesAgo: 10,
    })
    const createdAt = Date.parse(
      (await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })).createdAt,
    )
    const answer = await (await post(body)).json()
    // Os 40 min do desafio, com 1 de folga (a mesma espera da tela), contados da criação.
    expect(answer).toEqual({ reference, cartao: 'desafio', ate: expect.any(String) })
    expect(Date.parse(answer.ate)).toBe(createdAt + 41 * 60_000)
    expect(mpReads).toEqual([])
  })

  test('desafio já vencido (mais de 41 min) → { reference: null }: o pagamento novo o cancela antes de cobrar', async () => {
    const { cart, body } = await cartOnly()
    await cardAttempt(cart.id, { statusDetail: 'pending_challenge', minutesAgo: 42 })
    expect(await (await post(body)).json()).toEqual({ reference: null })
    expect(mpReads).toEqual([])
  })

  test('cartão liberado depois de 48 h em análise (D-0107) → { reference: null, cartaoLiberado: true }', async () => {
    const { cart, body } = await cartOnly()
    await cardAttempt(cart.id, {
      statusDetail: 'pending_review_manual',
      issue: 'análise longa',
      minutesAgo: 49 * 60,
    })
    expect(await (await post(body)).json()).toEqual({ reference: null, cartaoLiberado: true })
    expect(mpReads).toEqual([])
  })

  test('cartão liberado e um desafio mais novo → o desafio', async () => {
    const { cart, body } = await cartOnly()
    await cardAttempt(cart.id, {
      statusDetail: 'pending_review_manual',
      issue: 'análise longa',
      minutesAgo: 49 * 60,
    })
    const { reference } = await cardAttempt(cart.id, { statusDetail: 'pending_challenge' })
    expect(await (await post(body)).json()).toMatchObject({ reference, cartao: 'desafio' })
  })

  test('o cartão de outro carrinho da mesma conta não conta → { reference: null }', async () => {
    const { body } = await cartOnly()
    const other = await cartOnly()
    await cardAttempt(other.cart.id, { statusDetail: 'pending_review_manual' })
    expect(await (await post(body)).json()).toEqual({ reference: null })
  })

  test('carrinho já comprado → acompanhar a tentativa que o comprou, sem ler nada no Mercado Pago', async () => {
    const { cart, body } = await cartOnly()
    const { reference } = await cardAttempt(cart.id, {
      status: 'succeeded',
      statusDetail: 'accredited',
    })
    await payload.update({
      collection: 'carts',
      id: cart.id,
      data: { purchasedAt: new Date().toISOString() },
    })
    expect(await (await post(body)).json()).toEqual({ reference, acompanhar: true })
    expect(mpReads).toEqual([])
    expect(mpCancels).toEqual([])
  })

  test('carrinho já comprado com um Pix que sobrou → acompanhar a compra, sem ler nem cancelar no Mercado Pago (a fila da compra cancela)', async () => {
    const { cart, body } = await pendingPix()
    const { reference } = await cardAttempt(cart.id, {
      status: 'succeeded',
      statusDetail: 'accredited',
    })
    await payload.update({
      collection: 'carts',
      id: cart.id,
      data: { purchasedAt: new Date().toISOString() },
    })
    // o Mercado Pago fora do ar não muda a resposta
    mpPayment = () => {
      throw new Error('MP fora')
    }
    expect(await (await post(body)).json()).toEqual({ reference, acompanhar: true })
    expect(mpReads).toEqual([])
    expect(mpCancels).toEqual([])
  })

  test('cartão de outra conta ligado a este carrinho → { reference: null }, nunca a referência dela', async () => {
    const { cart, body } = await cartOnly()
    const { tx } = await cardAttempt(cart.id, { status: 'processing' })
    const stranger = await payload.create({
      collection: 'users',
      data: {
        email: `pix-aberto-outra-${Date.now()}@exemplo.com.br`,
        password: PASSWORD,
        roles: ['customer'],
      },
    })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { customer: stranger.id },
    })
    expect(await (await post(body)).json()).toEqual({ reference: null })
  })

  test('carrinho comprado por outra conta (a tentativa paga não é desta) → { reference: null }', async () => {
    const { cart, body } = await cartOnly()
    const { tx } = await cardAttempt(cart.id, { status: 'succeeded', statusDetail: 'accredited' })
    const stranger = await payload.create({
      collection: 'users',
      data: {
        email: `pix-aberto-estranha-${Date.now()}@exemplo.com.br`,
        password: PASSWORD,
        roles: ['customer'],
      },
    })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { customer: stranger.id },
    })
    await payload.update({
      collection: 'carts',
      id: cart.id,
      data: { purchasedAt: new Date().toISOString() },
    })
    expect(await (await post(body)).json()).toEqual({ reference: null })
  })
})
