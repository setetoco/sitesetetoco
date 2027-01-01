import { afterEach, beforeEach, describe, expect, expectTypeOf, test, vi } from 'vitest'

import {
  fetchCheckoutAttempt,
  fetchCheckoutStatus,
  fetchOpenPix,
  fetchPreviousAttempt,
  initiateCheckoutPayment,
  type InitiateInput,
  type InitiateOutcome,
  type OpenPixInput,
  OPEN_PIX_UNKNOWN,
} from '@/components/Checkout/api'
import {
  contactSchema,
  knownFields,
  type CheckoutContact,
  type CheckoutStatus,
} from '@/lib/checkout/contract'
import { NOT_YOURS_CART } from '@/lib/checkout/contract'
import {
  CHECKOUT_READ_WAIT_MS,
  OPEN_PIX_WAIT_MS,
  PAYMENT_DEADLINE_MS,
} from '@/lib/checkout/deadline'
import { NO_CLIENT_IP, TOO_MANY_REQUESTS } from '@/lib/rateLimit/messages'
import { TIMEOUT_MS as MELHOR_ENVIO_TIMEOUT_MS } from '@/lib/shipping/melhorEnvio'
import { TIMEOUT_MS as VIACEP_TIMEOUT_MS } from '@/lib/shipping/viaCep'
import { TIMEOUT_MS as TURNSTILE_TIMEOUT_MS } from '@/lib/turnstile'
import {
  ACCOUNT_BUDGET_MS,
  CANCEL_BUDGET_MS,
  CREATE_BUDGET_MS,
  READ_BUDGET_MS,
} from '@/payments/mercadopago/client'
import type { InitiatePaymentInput } from '@/payments/mercadopago/initiate/input'

/**
 * Cliente do pagamento no navegador (spec do checkout, Servidor 3, 7, 8 e 10): as
 * 3 chamadas das telas ao servidor, sempre pelo corpo da resposta. O `fetch` é
 * falso: cada teste diz o que o servidor responde.
 */

const GENERIC = 'Não foi possível iniciar o pagamento. Tente de novo.'
const OFFLINE = 'Sem conexão. Confira a internet e tente de novo.'
const CPF = '52998224725'
const REF = '0b6c1f9e-2d4a-4c1b-9f3e-7a8d5e6f1a2b'

const contact = { name: 'Maria da Silva', phone: '11987654321' }
const delivery = {
  postalCode: '01310100',
  street: 'Avenida Paulista',
  number: '1000',
  district: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP' as const,
}

const pixInput: InitiateInput = {
  cartID: 12,
  secret: 'segredo-do-carrinho',
  currency: 'BRL',
  payment: { method: 'pix' },
  payer: { cpf: CPF },
  contact,
  delivery,
  shipping: { service: 'pac', seenCents: 2590, seenMaxDays: 7, seenChegaAte: '2026-11-26' },
  seenProductsCents: 15000,
  turnstileToken: 'token-turnstile',
  click: '6f1c2a9e-8b7d-4e3f-9a1b-2c3d4e5f6a7b',
}

const openPixInput: OpenPixInput = {
  cartID: 12,
  contact,
  delivery,
  shipping: { service: 'pac', seenCents: 2590, seenMaxDays: 7 },
}

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const json = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValueOnce(Response.json(body, { status }))
const offline = () => fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
/** O que o navegador faz ao abortar: rejeita o `fetch` com `AbortError`. */
const abortedFetch = () =>
  fetchMock.mockImplementationOnce((_url, init) =>
    Promise.reject(init?.signal?.reason ?? new DOMException('aborted', 'AbortError')),
  )

const sent = (call = 0) => {
  const [url, init] = fetchMock.mock.calls[call]!
  return {
    url: String(url),
    init: init ?? {},
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  }
}

describe('initiateCheckoutPayment', () => {
  test('manda POST ao initiate do plugin com o corpo inteiro, seenProductsCents incluso, e o cookie', async () => {
    json({ message: 'Pagamento iniciado.', reference: REF, status: 'pending' })
    await initiateCheckoutPayment(pixInput)
    const { url, init, body } = sent()
    expect(url).toBe('/api/payments/mercadopago/initiate')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(init.cache).toBe('no-store')
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json')
    expect(body).toEqual(pixInput)
    expect(body.seenProductsCents).toBe(15000)
  })

  test('só os campos da entrada vão no corpo (nada que venha junto no objeto)', async () => {
    json({ reference: REF, status: 'pending' })
    await initiateCheckoutPayment({
      ...pixInput,
      extra: 'não vai',
      // O e-mail do pagamento é o da conta, que o servidor lê do login.
      customerEmail: 'maria@example.com',
    } as InitiateInput)
    expect(sent().body).not.toHaveProperty('extra')
    expect(sent().body).not.toHaveProperty('customerEmail')
  })

  test('de `contact` e `delivery` só vão os campos do contrato; o CPF segue só em payer.cpf', async () => {
    json({ reference: REF, status: 'pending' })
    await initiateCheckoutPayment({
      ...pixInput,
      contact: { ...contact, cpf: CPF },
      delivery: { ...delivery, cpf: CPF },
    } as InitiateInput)
    const { init, body } = sent()
    expect(body.contact).toEqual(contact)
    expect(body.delivery).toEqual(delivery)
    expect(body.payer).toEqual({ cpf: CPF })
    expect(String(init.body).split(CPF)).toHaveLength(2)
  })

  // Os objetos inteiros da tela (o frete do estado traz o prazo; a escolha do cartão pode
  // trazer o que o Brick der): ao servidor só vai o contrato.
  test('de `payment`, `payer` e `shipping` só vão os campos do contrato', async () => {
    json({ reference: REF, status: 'pending' })
    const card = {
      method: 'card',
      token: 'token-do-cartao',
      paymentMethodID: 'master',
      installments: 3,
      holderCpf: CPF,
    } as const
    await initiateCheckoutPayment({
      ...pixInput,
      payment: { ...card, issuerID: '25', extra: 'não vai' },
      payer: { cpf: CPF, name: 'não vai' },
      shipping: {
        service: 'pac',
        seenCents: 2590,
        seenMaxDays: 7,
        seenChegaAte: '2026-11-26',
        minDays: 5,
        maxDays: 7,
        chegaAte: '2026-11-27',
      },
    } as InitiateInput)
    const { body } = sent()
    expect(body.payment).toEqual(card)
    expect(body.payer).toEqual({ cpf: CPF })
    // O prazo e a data vistos vão só para o servidor comparar (`frete_mudou` se a entrega atrasou).
    expect(body.shipping).toEqual({
      service: 'pac',
      seenCents: 2590,
      seenMaxDays: 7,
      seenChegaAte: '2026-11-26',
    })
  })

  test('Pix: o `payment` vai só com o método', async () => {
    json({ reference: REF, status: 'pending' })
    await initiateCheckoutPayment({
      ...pixInput,
      payment: { method: 'pix', token: 'não vai' },
    } as InitiateInput)
    expect(sent().body.payment).toEqual({ method: 'pix' })
  })

  test('nenhum CPF na URL', async () => {
    json({ reference: REF, status: 'pending' })
    await initiateCheckoutPayment(pixInput)
    expect(sent().url).not.toContain(CPF)
  })

  test.each([0, 81.9, '8190', undefined])(
    '200 com o valor do Pix fora do formato (%s) → sem o pix (nunca um QR sem dizer quanto cobra)',
    async (totalCents) => {
      json({
        reference: REF,
        status: 'pending',
        pix: { qrCode: '000201...', qrCodeBase64: 'iVBORw0KGgo=', expiresAt: 'x', totalCents },
      })
      expect(await initiateCheckoutPayment(pixInput)).toEqual({
        ok: true,
        reference: REF,
        status: 'pending',
      })
    },
  )

  test('200 do Pix com o prazo dele → o `days` no resultado (fora do formato, sem ele)', async () => {
    const pix = {
      qrCode: '000201...',
      qrCodeBase64: 'iVBORw0KGgo=',
      expiresAt: 'x',
      totalCents: 8190,
    }
    json({
      reference: REF,
      status: 'pending',
      pix,
      days: { prazoMin: 3, prazoMax: 5, chegaAte: '2026-12-08' },
    })
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: true,
      reference: REF,
      status: 'pending',
      pix,
      days: { minDays: 3, maxDays: 5, chegaAte: '2026-12-08' },
    })
    json({
      reference: REF,
      status: 'pending',
      pix,
      days: { prazoMin: 5, prazoMax: 3, chegaAte: '2026-12-08' },
    })
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: true,
      reference: REF,
      status: 'pending',
      pix,
    })
  })

  // P-1106: o Pix criado sem código ainda; a tela o espera pelo estado da compra.
  test('200 do Pix sendo gerado → `pixGenerating`, com o prazo e sem pix; outro valor, nada', async () => {
    const days = { prazoMin: 3, prazoMax: 5, chegaAte: '2026-12-08' }
    json({ reference: REF, status: 'in_process', pixGerando: true, days })
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: true,
      reference: REF,
      status: 'in_process',
      pixGenerating: true,
      days: { minDays: 3, maxDays: 5, chegaAte: '2026-12-08' },
    })
    json({ reference: REF, status: 'in_process', pixGerando: 'sim', days })
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: true,
      reference: REF,
      status: 'in_process',
    })
  })

  test('200 de sucesso traz reference, status e o pix (o status_detail cru não passa)', async () => {
    const pix = {
      qrCode: '000201...',
      qrCodeBase64: 'iVBORw0KGgo=',
      ticketUrl: 'https://www.mercadopago.com.br/payments/1/ticket',
      expiresAt: '2026-11-24T18:00:00.000-03:00',
      totalCents: 8190,
    }
    json({
      message: 'Pagamento iniciado.',
      reference: REF,
      status: 'pending',
      statusDetail: 'pending_waiting_transfer',
      pix,
    })
    const expected: InitiateOutcome = {
      ok: true,
      reference: REF,
      status: 'pending',
      pix,
    }
    expect(await initiateCheckoutPayment(pixInput)).toEqual(expected)
  })

  test('200 de cartão sem pix → sem pix no resultado', async () => {
    json({ reference: REF, status: 'approved' })
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: true,
      reference: REF,
      status: 'approved',
    })
  })

  test('recusado: a categoria do motivo passa; fora da lista, sai', async () => {
    json({ reference: REF, status: 'rejected', recusa: 'limite' })
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: true,
      reference: REF,
      status: 'rejected',
      recusa: 'limite',
    })
    json({ reference: REF, status: 'rejected', recusa: 'cc_rejected_high_risk' })
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: true,
      reference: REF,
      status: 'rejected',
    })
  })

  // D-0044: a recusa que atingiu o teto avisa da pausa do cartão; só `true` vale.
  test('recusa que pausou o cartão: `cardPaused`; outro valor, nada', async () => {
    json({ reference: REF, status: 'rejected', recusa: 'banco', cartaoPausado: true })
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: true,
      reference: REF,
      status: 'rejected',
      recusa: 'banco',
      cardPaused: true,
    })
    for (const cartaoPausado of ['true', 1, false, null]) {
      json({ reference: REF, status: 'rejected', recusa: 'banco', cartaoPausado })
      expect(await initiateCheckoutPayment(pixInput)).not.toHaveProperty('cardPaused')
    }
  })

  // D-0039: o banco pede a confirmação da compra (3DS); a tela abre a página do desafio, só se
  // for uma página https do Mercado Pago (a mesma regra do servidor, `challengeUrl`).
  test('desafio do 3DS: `challengeUrl` com a URL do Mercado Pago; outra coisa, nada', async () => {
    const url = 'https://www.mercadopago.com.br/auth/card/validation/pages/remedies/abc'
    json({ reference: REF, status: 'pending', desafio: { url } })
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: true,
      reference: REF,
      status: 'pending',
      challengeUrl: url,
    })
    // P-1190: o desafio sem uma página que a tela abra (o servidor o manda sem URL) é avisado
    for (const desafio of [
      {},
      { url: 'https://example.com/x' },
      { url: 'javascript:alert(1)' },
      { url: 7 },
    ]) {
      json({ reference: REF, status: 'pending', desafio })
      expect(await initiateCheckoutPayment(pixInput)).toEqual({
        ok: true,
        reference: REF,
        status: 'pending',
        challengeMissing: true,
      })
    }
    for (const desafio of [url, null, undefined]) {
      json({ reference: REF, status: 'pending', desafio })
      const outcome = await initiateCheckoutPayment(pixInput)
      expect(outcome).not.toHaveProperty('challengeUrl')
      expect(outcome).not.toHaveProperty('challengeMissing')
    }
  })

  test.each([
    ['frete_mudou', 'O valor do frete mudou para R$ 27,90. Confira e confirme de novo.', 2790],
    [
      'total_mudou',
      'O total dos produtos mudou para R$ 160,00. Confira e confirme de novo.',
      16000,
    ],
  ])('200 com error:true (%s) vira ok:false com code e details', async (code, message, cents) => {
    json({ error: true, status: 409, message, code, details: { cents } })
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: false,
      status: 409,
      message,
      code,
      details: { cents },
    })
  })

  test('413 com error:true → a mensagem do servidor', async () => {
    json({ error: true, status: 413, message: 'Dados de pagamento inválidos.' }, 413)
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: false,
      status: 413,
      message: 'Dados de pagamento inválidos.',
    })
  })

  // B3 (P-2095; texto 8 do dono): o plugin não acha o carrinho da conta (o de outra conta, que a
  // tela ainda mostra) e recusa antes do adaptador: a frase que já existe para isso.
  test('404 do plugin, sem error (o carrinho não é o da conta) → "Este carrinho não é o da sua conta…"', async () => {
    json({ message: 'Cart with ID 12 not found.' }, 404)
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: false,
      status: 404,
      message: NOT_YOURS_CART,
      code: 'conta',
    })
  })

  test.each([
    [400, 'Cart ID is required.'],
    [500, 'Error initiating payment.'],
  ])('%i do plugin, em inglês e sem error → o texto genérico em pt-BR', async (status, english) => {
    json({ message: english }, status)
    const outcome = await initiateCheckoutPayment(pixInput)
    // 4xx sem `error`: o plugin recusou antes do adaptador (nada cobrado); 5xx: não se sabe.
    expect(outcome).toEqual({
      ok: false,
      status,
      message: GENERIC,
      ...(status >= 500 ? { lost: true } : {}),
    })
    expect(JSON.stringify(outcome)).not.toContain(english)
  })

  test('erro com error:true mas sem mensagem → o texto genérico', async () => {
    json({ error: true, status: 502 })
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: false,
      status: 502,
      message: GENERIC,
    })
  })

  // Resposta perdida (G10a-2): sem a resposta do servidor não se sabe se cobrou (`lost`).
  test('corpo que não é JSON → o texto genérico, resposta perdida', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>Bad Gateway</html>', { status: 502 }))
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: false,
      status: 502,
      message: GENERIC,
      lost: true,
    })
  })

  // Revisão do G10a-2: a página de erro de um proxy ou WAF (4xx em HTML) barrou o pedido antes
  // do servidor: nada foi cobrado.
  test('4xx que não é JSON (proxy, WAF) → o texto genérico, não é resposta perdida', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>Forbidden</html>', { status: 403 }))
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: false,
      status: 403,
      message: GENERIC,
    })
  })

  test('erro do servidor com error:true (a resposta dele, mesmo 5xx) → não é resposta perdida', async () => {
    json(
      {
        error: true,
        status: 503,
        message:
          'Pagamento indisponível no momento. Nada foi cobrado. Tente de novo em alguns minutos.',
      },
      503,
    )
    expect(await initiateCheckoutPayment(pixInput)).not.toHaveProperty('lost')
  })

  test.each([
    ['sem reference', { message: 'Pagamento iniciado.', status: 'pending' }],
    ['reference vazia', { reference: '', status: 'pending' }],
    ['sem status', { reference: REF }],
  ])(
    '200 %s → erro, nunca sucesso (resposta perdida: não se sabe o que houve)',
    async (_name, body) => {
      json(body)
      expect(await initiateCheckoutPayment(pixInput)).toEqual({
        ok: false,
        status: 200,
        message: GENERIC,
        lost: true,
      })
    },
  )

  test('rede caiu → mensagem de conexão, status 0, resposta perdida', async () => {
    offline()
    expect(await initiateCheckoutPayment(pixInput)).toEqual({
      ok: false,
      status: 0,
      message: OFFLINE,
      lost: true,
    })
  })
})

// B1: a validade do código vem no relógio do servidor; a tela conta pelo do aparelho. Com o
// aparelho adiantado ou atrasado, a validade passa para o relógio dele, pela hora da resposta
// (`Date`). Menos de 1 min de diferença não muda nada (a folga do servidor é de 2 min).
describe('relógio do aparelho fora da hora (B1)', () => {
  const EXPIRES = '2026-12-30T15:00:00.000Z'
  const SERVER_NOW = Date.parse('2026-12-30T14:00:00.000Z')
  const pixOf = (expiresAt = EXPIRES) => ({
    qrCode: '000201...',
    qrCodeBase64: 'iVBORw0KGgo=',
    expiresAt,
    totalCents: 8190,
  })
  const at = (body: unknown, date?: string) =>
    fetchMock.mockResolvedValueOnce(
      Response.json(body, date ? { headers: { Date: date } } : undefined),
    )
  const serverDate = new Date(SERVER_NOW).toUTCString()

  afterEach(() => vi.useRealTimers())

  test.each([
    ['adiantado 1 h', 60, '2026-12-30T16:00:00.000Z'],
    ['atrasado 30 min', -30, '2026-12-30T14:30:00.000Z'],
    ['adiantado 40 s (menos de 1 min)', 40 / 60, EXPIRES],
  ])('aparelho %s → a validade no relógio dele', async (_case, minutes, local) => {
    vi.useFakeTimers({ toFake: ['Date'], now: SERVER_NOW + minutes * 60_000 })
    at({ reference: REF, status: 'pending', pix: pixOf() }, serverDate)
    // A hora do servidor segue junto, para o "Vale até" (horário de Brasília); sem diferença, não.
    const server = local === EXPIRES ? undefined : EXPIRES
    const created = await initiateCheckoutPayment(pixInput)
    expect(created).toMatchObject({ ok: true, pix: { expiresAt: local } })
    expect(created.ok && created.pix?.serverExpiresAt).toBe(created.ok ? server : false)

    at({ reference: REF, pix: pixOf() }, serverDate)
    const open = await fetchOpenPix(openPixInput)
    expect(open).toMatchObject({ pix: { expiresAt: local } })
    expect(open.kind === 'open' && open.pix.serverExpiresAt).toBe(server)

    at({ estado: 'aguardando', pix: pixOf() }, serverDate)
    const read = await fetchCheckoutStatus(REF)
    expect(read).toMatchObject({ status: { pix: { expiresAt: local } } })
    expect(read.ok && read.status.pix?.serverExpiresAt).toBe(server)

    // o fim da espera do desafio do cartão, na volta ao Pagamento, também
    at({ reference: REF, cartao: 'desafio', ate: EXPIRES }, serverDate)
    expect(await fetchOpenPix(openPixInput)).toEqual({
      kind: 'challenge',
      reference: REF,
      until: local,
    })
  })

  // A hora da resposta vem cortada no segundo e soma a demora da rede: perto da metade de um
  // minuto, o arredondamento não troca a validade de uma consulta para outra.
  test('aparelho adiantado 1 min e meio: a validade fica a mesma entre consultas', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: SERVER_NOW + 89_000 })
    at({ estado: 'aguardando', pix: pixOf() }, serverDate)
    const first = await fetchCheckoutStatus(REF)
    vi.setSystemTime(SERVER_NOW + 91_000)
    at({ estado: 'aguardando', pix: pixOf() }, serverDate)
    const second = await fetchCheckoutStatus(REF)
    expect(first).toMatchObject({ status: { pix: { expiresAt: '2026-12-30T15:01:00.000Z' } } })
    expect(second).toEqual(first)
  })

  test.each([
    ['sem a hora da resposta', undefined],
    ['com a hora torta', 'ontem'],
  ])('%s → a validade como veio', async (_case, date) => {
    vi.useFakeTimers({ toFake: ['Date'], now: SERVER_NOW + 60 * 60_000 })
    at({ reference: REF, pix: pixOf() }, date)
    expect(await fetchOpenPix(openPixInput)).toMatchObject({ pix: { expiresAt: EXPIRES } })
  })
})

// Provisório até o G10a-2 (o "Conferir" do cartão, decisão do dono de 06/12/2026): o
// prazo estourado vira o mesmo erro da rede caída, com o texto genérico.
describe('initiateCheckoutPayment — prazo da resposta', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  /** O `fetch` que nunca responde: só termina quando a tela o aborta. */
  const hung = () =>
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)),
        ),
    )

  test('sem resposta, espera até o prazo e só então desiste (status 0, texto genérico)', async () => {
    vi.useFakeTimers()
    hung()
    let result: InitiateOutcome | undefined
    void initiateCheckoutPayment(pixInput).then((outcome) => (result = outcome))
    await vi.advanceTimersByTimeAsync(PAYMENT_DEADLINE_MS - 1)
    expect(result).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(result).toEqual({ ok: false, status: 0, message: GENERIC, lost: true })
  })

  test('cabeçalhos antes do prazo e o corpo depois: também desiste no prazo (status 0, nunca o status dos cabeçalhos)', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementationOnce(async (_url, init) => {
      const body = new Promise<never>((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)),
      )
      return Object.assign(new Response(null, { status: 200 }), { json: () => body })
    })
    let result: InitiateOutcome | undefined
    void initiateCheckoutPayment(pixInput).then((outcome) => (result = outcome))
    await vi.advanceTimersByTimeAsync(PAYMENT_DEADLINE_MS)
    expect(result).toEqual({ ok: false, status: 0, message: GENERIC, lost: true })
  })

  // O caminho mais longo do servidor com uma tentativa anterior a conferir, em fila: o
  // anti-robô, o frete (ViaCEP e Melhor Envio juntos), a conta do MP (1º pagamento do
  // servidor na loja no ar), o Pix na tela lido, cancelado e,
  // se o cancelamento falhar, lido de novo, e a criação (até 3 chamadas do SDK). A tela
  // não pode desistir antes dele.
  test('o prazo da tela é maior que o pior caso do servidor', () => {
    const server =
      TURNSTILE_TIMEOUT_MS +
      Math.max(VIACEP_TIMEOUT_MS, MELHOR_ENVIO_TIMEOUT_MS) +
      ACCOUNT_BUDGET_MS +
      READ_BUDGET_MS +
      CANCEL_BUDGET_MS +
      READ_BUDGET_MS +
      CREATE_BUDGET_MS
    expect(PAYMENT_DEADLINE_MS).toBeGreaterThan(server)
  })

  test('a resposta que chega antes do prazo vale', async () => {
    vi.useFakeTimers()
    json({ reference: REF, status: 'pending' })
    const outcome = await initiateCheckoutPayment(pixInput)
    expect(outcome).toMatchObject({ ok: true, reference: REF })
    expect(sent().init.signal).toBeInstanceOf(AbortSignal)
  })
})

// B11 (fecha a parte do checkout da P-2439): toda consulta da tela tem prazo. Sem ele, uma
// resposta que nunca chega para a espera do pagamento até o fim da validade.
describe('as consultas da tela têm prazo (B11)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  /** O `fetch` que nunca responde: só termina quando alguém o aborta. */
  const hung = () =>
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)),
        ),
    )

  test.each([
    [
      'o estado da compra',
      CHECKOUT_READ_WAIT_MS,
      () => fetchCheckoutStatus(REF),
      { ok: false, httpStatus: 0 },
    ],
    ['o pagamento anterior', CHECKOUT_READ_WAIT_MS, () => fetchPreviousAttempt(12), null],
    [
      'a tentativa do clique (o "Conferir")',
      CHECKOUT_READ_WAIT_MS,
      () => fetchCheckoutAttempt({ cartID: 12, click: pixInput.click }),
      null,
    ],
    [
      'o Pix aberto',
      OPEN_PIX_WAIT_MS,
      () => fetchOpenPix(openPixInput),
      { kind: 'limited', message: OPEN_PIX_UNKNOWN },
    ],
  ])('%s sem resposta: no prazo, "não se sabe"', async (_name, wait, call, unknown) => {
    vi.useFakeTimers()
    hung()
    let result: unknown = 'nada ainda'
    void (call as () => Promise<unknown>)().then((answer) => (result = answer))
    await vi.advanceTimersByTimeAsync(wait - 1)
    expect(result).toBe('nada ainda')
    await vi.advanceTimersByTimeAsync(1)
    expect(result).toEqual(unknown)
  })

  test('quem chama abortou antes do prazo: lança o AbortError, como sempre', async () => {
    vi.useFakeTimers()
    hung()
    const controller = new AbortController()
    const status = fetchCheckoutStatus(REF, controller.signal)
    controller.abort()
    await expect(status).rejects.toMatchObject({ name: 'AbortError' })
  })

  test('a resposta antes do prazo vale, e o prazo não fica rodando', async () => {
    vi.useFakeTimers()
    json({ estado: 'aguardando' })
    expect(await fetchCheckoutStatus(REF)).toMatchObject({ ok: true })
    expect(vi.getTimerCount()).toBe(0)
  })

  // O caminho mais longo das rotas de leitura: o pagamento anterior lido, cancelado e lido de novo.
  test('o prazo passa do pior caso das rotas de leitura', () => {
    expect(CHECKOUT_READ_WAIT_MS).toBeGreaterThan(
      READ_BUDGET_MS + CANCEL_BUDGET_MS + READ_BUDGET_MS,
    )
  })
})

// O "Conferir" do cartão (G10a-2): a tentativa do clique, pelo carrinho da tela.
describe('fetchCheckoutAttempt', () => {
  const input = { cartID: 12, click: pixInput.click }

  test('POST à rota da loja com o carrinho e o código do clique, sem cache e com o cookie só da loja', async () => {
    json({ estado: 'nenhuma' })
    await fetchCheckoutAttempt(input)
    const { url, init, body } = sent()
    expect(url).toBe('/checkout/tentativa')
    expect(init.method).toBe('POST')
    expect(init.cache).toBe('no-store')
    expect(init.credentials).toBe('same-origin')
    expect(body).toEqual(input)
  })

  // P-1152 (passo 3.5): a rota é só da conta; o segredo do convidado nunca vai.
  test('só o carrinho e o clique vão no corpo, nunca o segredo', async () => {
    json({ estado: 'nenhuma' })
    await fetchCheckoutAttempt({ ...input, secret: 'segredo' } as typeof input)
    expect(sent().body).toEqual({ cartID: 12, click: input.click })
  })

  test.each([
    [
      { estado: 'encontrada', reference: REF },
      { estado: 'encontrada', reference: REF },
    ],
    [
      { estado: 'comprado', reference: REF },
      { estado: 'comprado', reference: REF },
    ],
    [{ estado: 'nenhuma' }, { estado: 'nenhuma' }],
    [{ estado: 'nenhuma', extra: 1 }, { estado: 'nenhuma' }],
  ])('%j → %j', async (reply, expected) => {
    json(reply)
    expect(await fetchCheckoutAttempt(input)).toEqual(expected)
  })

  test.each([
    ['encontrada sem referência', { estado: 'encontrada' }],
    ['comprado sem referência', { estado: 'comprado' }],
    ['estado desconhecido', { estado: 'paga' }],
    // D-0049: a marca de "em andamento" saiu do carrinho, e a rota não responde mais isso.
    ['"processando", que a rota não responde mais', { estado: 'processando' }],
    ['não é objeto', ['nenhuma']],
  ])('%s → null (a tela não conclui nada)', async (_, reply) => {
    json(reply)
    expect(await fetchCheckoutAttempt(input)).toBeNull()
  })

  // 429 (limite por IP, P-1716) também: o cartão sem notícia nunca ouve "tente de novo" (dono,
  // 07/12/2026), e a frase do limite diz isso. A tela segue com "Não pague de novo" e "Conferir".
  test.each([400, 404, 429, 503])('%i → null', async (code) => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: code }))
    expect(await fetchCheckoutAttempt(input)).toBeNull()
  })

  test('rede caiu → null', async () => {
    offline()
    expect(await fetchCheckoutAttempt(input)).toBeNull()
  })
})

// A conta saiu (noutra aba, ou a sessão venceu): a tela pede o login, em vez de perguntar à toa.
test('401 no "Conferir" e no pagamento anterior → `signedOut`', async () => {
  fetchMock.mockImplementation(async () => new Response(null, { status: 401 }))
  expect(await fetchCheckoutAttempt({ cartID: 12, click: pixInput.click })).toBe('signedOut')
  expect(await fetchPreviousAttempt(12)).toBe('signedOut')
})

describe('fetchPreviousAttempt', () => {
  test('POST à rota da loja só com o carrinho, sem cache e com o cookie só da loja', async () => {
    json({ estado: 'livre' })
    await fetchPreviousAttempt(12)
    const { url, init, body } = sent()
    expect(url).toBe('/checkout/anterior')
    expect(init.method).toBe('POST')
    expect(init.cache).toBe('no-store')
    expect(init.credentials).toBe('same-origin')
    expect(body).toEqual({ cartID: 12 })
  })

  test.each([
    [
      { estado: 'comprado', reference: REF },
      { estado: 'comprado', reference: REF },
    ],
    [{ estado: 'conferindo' }, { estado: 'conferindo' }],
    [{ estado: 'livre' }, { estado: 'livre' }],
    [{ estado: 'livre', extra: 1 }, { estado: 'livre' }],
  ])('%j → %j', async (reply, expected) => {
    json(reply)
    expect(await fetchPreviousAttempt(12)).toEqual(expected)
  })

  test.each([
    ['comprado sem referência', { estado: 'comprado' }],
    ['comprado com referência vazia', { estado: 'comprado', reference: '' }],
    ['estado desconhecido', { estado: 'nenhuma' }],
    ['não é objeto', ['livre']],
  ])('%s → null (a tela não conclui nada)', async (_, reply) => {
    json(reply)
    expect(await fetchPreviousAttempt(12)).toBeNull()
  })

  test.each([400, 404, 429, 503])('%i → null', async (code) => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: code }))
    expect(await fetchPreviousAttempt(12)).toBeNull()
  })

  test('rede caiu → null', async () => {
    offline()
    expect(await fetchPreviousAttempt(12)).toBeNull()
  })

  test('abortar a consulta do pagamento anterior não vira resultado: propaga o AbortError, que a tela ignora', async () => {
    const controller = new AbortController()
    controller.abort()
    abortedFetch()
    await expect(fetchPreviousAttempt(12, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
    // o `fetch` leva o prazo da consulta (B11), que segue o abortar de quem chama
    expect(sent().init.signal?.aborted).toBe(true)
  })
})

describe('fetchCheckoutStatus', () => {
  const status: CheckoutStatus = { estado: 'aguardando' }

  test('200 → ok com o estado, sem cache', async () => {
    json(status)
    expect(await fetchCheckoutStatus(REF)).toEqual({ ok: true, status })
    expect(sent().init.cache).toBe('no-store')
  })

  // A rota do estado lê o login (D-0093): o cookie vai junto, e só à própria loja.
  test('o cookie vai só à própria loja (`credentials` explícito)', async () => {
    json(status)
    await fetchCheckoutStatus(REF)
    expect(sent().init.credentials).toBe('same-origin')
  })

  test('a referência vai codificada na URL', async () => {
    json(status)
    await fetchCheckoutStatus('a b&ref=x')
    expect(sent().url).toBe('/checkout/estado?ref=a%20b%26ref%3Dx')
  })

  test.each([400, 404, 503])('%i → o mesmo httpStatus', async (code) => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: code }))
    expect(await fetchCheckoutStatus(REF)).toEqual({ ok: false, httpStatus: code })
  })

  // A5: a compra da própria conta que pagou o carrinho do Pix encerrado.
  test.each(['cancelado', 'expirado'])(
    '`%s` com a compra → ok, com a referência dela',
    async (estado) => {
      json({ estado, compra: 'ref-compra' })
      expect(await fetchCheckoutStatus(REF)).toEqual({
        ok: true,
        status: { estado, compra: 'ref-compra' },
      })
    },
  )

  test.each([
    ['em outro estado', { estado: 'recusado', compra: 'ref-compra' }],
    ['vazia', { estado: 'cancelado', compra: '' }],
    ['torta', { estado: 'cancelado', compra: 12 }],
  ])('a compra %s sai do resultado', async (_case, body) => {
    json(body)
    expect(await fetchCheckoutStatus(REF)).toEqual({ ok: true, status: { estado: body.estado } })
  })

  // B2 do item 5 da revisão da etapa 11: a recusa tardia que pausou o cartão.
  test('cartão recusado com o cartão pausado → ok, com `cartaoPausado`', async () => {
    json({ estado: 'recusado', recusa: 'limite', forma: 'card', cartaoPausado: true })
    expect(await fetchCheckoutStatus(REF)).toEqual({
      ok: true,
      status: { estado: 'recusado', recusa: 'limite', forma: 'card', cartaoPausado: true },
    })
  })

  test.each([
    ['que não é `true`', { estado: 'recusado', forma: 'card', cartaoPausado: 'sim' }],
    ['no Pix', { estado: 'recusado', forma: 'pix', cartaoPausado: true }],
    ['sem a forma', { estado: 'recusado', cartaoPausado: true }],
    ['fora do recusado', { estado: 'aguardando', forma: 'card', cartaoPausado: true }],
  ])('a pausa %s sai do resultado', async (_case, body) => {
    json(body)
    const read = await fetchCheckoutStatus(REF)
    expect(read.ok && read.status).not.toHaveProperty('cartaoPausado')
  })

  test('200 com `devolvido` e o código do pedido → ok, com o código', async () => {
    json({ estado: 'devolvido', pedido: 'K7P-2Q9M' })
    expect(await fetchCheckoutStatus(REF)).toEqual({
      ok: true,
      status: { estado: 'devolvido', pedido: 'K7P-2Q9M' },
    })
  })

  test.each(['sem_cobranca', 'devolvido'])('200 com `%s` → ok, com o estado', async (estado) => {
    json({ estado })
    expect(await fetchCheckoutStatus(REF)).toEqual({
      ok: true,
      status: { estado },
    })
  })

  // P-1106: o Pix sendo gerado e a compra em conferência entram como estados da compra.
  test.each(['gerando', 'conferindo'] as const)(
    '200 com `%s` → ok, com o estado',
    async (estado) => {
      json({ estado })
      expect(await fetchCheckoutStatus(REF)).toEqual({ ok: true, status: { estado } })
    },
  )

  // B15: o estado que a tela não conhece cai no caso mais seguro, nunca em "venceu" nem em sucesso;
  // nada do resto do corpo passa com ele.
  test('200 com estado desconhecido → `conferindo`, só ele', async () => {
    json({ estado: 'qualquer', pedido: 'P-1', compra: 'ref-outra', pix: { qrCode: 'x' } })
    expect(await fetchCheckoutStatus(REF)).toEqual({ ok: true, status: { estado: 'conferindo' } })
  })

  test.each([[{ estado: 7 }], [{ estado: '' }], [{}]])(
    '200 com o estado fora do formato (%j) → não é ok',
    async (body) => {
      json(body)
      expect(await fetchCheckoutStatus(REF)).toEqual({ ok: false, httpStatus: 200 })
    },
  )

  test('rede caiu → httpStatus 0', async () => {
    offline()
    expect(await fetchCheckoutStatus(REF)).toEqual({ ok: false, httpStatus: 0 })
  })

  const pix = {
    qrCode: '000201...',
    qrCodeBase64: 'iVBORw0KGgo=',
    expiresAt: '2026-11-24T18:00:00.000-03:00',
    totalCents: 8190,
    primeiroNome: 'Maria',
    cidade: 'Rio de Janeiro',
    uf: 'RJ',
  }
  const resumo: NonNullable<CheckoutStatus['resumo']> = {
    itens: [{ title: 'Vela de 7 dias', quantity: 2, unitCents: 3000 }],
    subtotalCents: 6000,
    freteCents: 2490,
    descontoCents: 300,
    jurosCents: 0,
    totalCents: 8190,
    forma: 'pix',
    primeiroNome: 'Maria',
    cidade: 'Rio de Janeiro',
    uf: 'RJ',
    prazoMin: 5,
    prazoMax: 7,
    chegaAte: '2026-12-10',
  }

  test('corpo do contrato passa inteiro; campo a mais sai', async () => {
    json({ estado: 'pago', pedido: 'K7P-2Q9M', statusDetail: 'accredited', pix, resumo, cpf: 'x' })
    expect(await fetchCheckoutStatus(REF)).toEqual({
      ok: true,
      status: { estado: 'pago', pedido: 'K7P-2Q9M', pix, resumo },
    })
  })

  test('o item com a variação gravada passa com ela; variação torta sai sozinha (o item fica)', async () => {
    const item = { title: 'Vela de 7 dias', quantity: 2, unitCents: 3000 }
    json({
      estado: 'pago',
      resumo: {
        ...resumo,
        itens: [
          { ...item, variante: 'Cor: Branca' },
          { ...item, variante: 7 },
          { ...item, variante: '' },
        ],
      },
    })
    expect(await fetchCheckoutStatus(REF)).toEqual({
      ok: true,
      status: {
        estado: 'pago',
        resumo: { ...resumo, itens: [{ ...item, variante: 'Cor: Branca' }, item, item] },
      },
    })
  })

  test('o pago com problema: a situação, as parcelas, o serviço, a foto e o desenho passam', async () => {
    const item = { title: 'Vela de 7 dias', quantity: 2, unitCents: 3000 }
    const full = {
      ...resumo,
      forma: 'card' as const,
      descontoCents: 0,
      parcelas: 3,
      servico: 'pac' as const,
      itens: [{ ...item, foto: { publicId: 'loja/vela', alt: 'Vela' }, icone: 'candle' as const }],
    }
    json({ estado: 'pago', pedido: 'K7P-2Q9M', situacao: 'em_analise', resumo: full })
    expect(await fetchCheckoutStatus(REF)).toEqual({
      ok: true,
      status: { estado: 'pago', pedido: 'K7P-2Q9M', situacao: 'em_analise', resumo: full },
    })
  })

  // A situação que a tela não conhece (o servidor mais novo que ela) cai no caso mais seguro: a
  // loja confere o pedido, sem a promessa da chegada; nunca o pedido normal.
  test('situação fora do pago sai; fora da lista, vira "em análise"; parcelas, serviço, foto e desenho tortos saem sozinhos', async () => {
    const item = { title: 'Vela de 7 dias', quantity: 2, unitCents: 3000 }
    json({ estado: 'conferindo', situacao: 'em_analise' })
    expect(await fetchCheckoutStatus(REF)).toEqual({ ok: true, status: { estado: 'conferindo' } })
    for (const situacao of ['', 7, false]) {
      json({ estado: 'pago', situacao })
      expect(await fetchCheckoutStatus(REF)).toEqual({
        ok: true,
        status: { estado: 'pago', situacao: 'em_analise' },
      })
    }
    json({
      estado: 'pago',
      situacao: 'estornado',
      resumo: {
        ...resumo,
        parcelas: 3, // no Pix, nunca
        servico: 'jadlog',
        itens: [
          { ...item, foto: { publicId: '', alt: 'Vela' }, icone: 'foguete' },
          { ...item, foto: { src: 'https://outro.site/x.png', alt: 'x' }, icone: 7 },
        ],
      },
    })
    expect(await fetchCheckoutStatus(REF)).toEqual({
      ok: true,
      status: {
        estado: 'pago',
        situacao: 'em_analise',
        resumo: { ...resumo, itens: [item, item] },
      },
    })
    json({ estado: 'pago', resumo: { ...resumo, forma: 'card', parcelas: 1 } })
    expect(await fetchCheckoutStatus(REF)).toEqual({
      ok: true,
      status: { estado: 'pago', resumo: { ...resumo, forma: 'card' } },
    })
  })

  // Decisão B do dono (07/12/2026): o QR da Confirmação nunca aparece sem o valor.
  test.each([
    ['sem o valor', { totalCents: undefined }],
    ['valor 0', { totalCents: 0 }],
    ['valor quebrado', { totalCents: 81.9 }],
    ['valor em texto', { totalCents: '8190' }],
  ])('pix %s → o pix sai inteiro (nunca um QR sem dizer quanto cobra)', async (_, change) => {
    json({ estado: 'aguardando', pix: { ...pix, ...change } })
    expect(await fetchCheckoutStatus(REF)).toEqual({ ok: true, status: { estado: 'aguardando' } })
  })

  test.each([
    ['sem a cidade', { cidade: undefined }],
    ['nome vazio', { primeiroNome: '' }],
    ['UF em número', { uf: 35 }],
  ])(
    'pix com a entrega torta (%s) → o QR e o valor ficam, sem nome, cidade nem UF',
    async (_, change) => {
      json({ estado: 'aguardando', pix: { ...pix, ...change } })
      const { qrCode, qrCodeBase64, expiresAt, totalCents } = pix
      expect(await fetchCheckoutStatus(REF)).toEqual({
        ok: true,
        status: { estado: 'aguardando', pix: { qrCode, qrCodeBase64, expiresAt, totalCents } },
      })
    },
  )

  test.each(['pix', 'card'] as const)('a forma da tentativa recusada (%s) passa', async (forma) => {
    json({ estado: 'recusado', recusa: 'banco', forma })
    expect(await fetchCheckoutStatus(REF)).toEqual({
      ok: true,
      status: { estado: 'recusado', recusa: 'banco', forma },
    })
  })

  test.each(['boleto', 1, null, { a: 1 }])('forma fora do contrato (%j) sai', async (forma) => {
    json({ estado: 'recusado', forma })
    expect(await fetchCheckoutStatus(REF)).toEqual({ ok: true, status: { estado: 'recusado' } })
  })

  test('pix vazio, pedido em número (o id do banco) e resumo torto saem; o estado e o resto ficam', async () => {
    json({
      estado: 'pago',
      pedido: 12,
      statusDetail: 'accredited',
      pix: { qrCode: '', qrCodeBase64: '', expiresAt: '' },
      resumo: { ...resumo, itens: [{ title: 'Vela', quantity: '2', unitCents: 3000 }] },
    })
    expect(await fetchCheckoutStatus(REF)).toEqual({
      ok: true,
      status: { estado: 'pago' },
    })
  })

  test.each([
    ['pedido vazio', { pedido: '' }],
    ['pedido que não é texto', { pedido: { code: 'K7P-2Q9M' } }],
    ['resumo sem a UF', { resumo: { ...resumo, uf: undefined } }],
    ['resumo com forma fora do contrato', { resumo: { ...resumo, forma: 'boleto' } }],
    ['resumo com itens fora de lista', { resumo: { ...resumo, itens: {} } }],
    [
      'resumo com quantidade 0',
      { resumo: { ...resumo, itens: [{ ...resumo.itens[0], quantity: 0 }] } },
    ],
    ['resumo com total negativo', { resumo: { ...resumo, totalCents: -1 } }],
    ['resumo sem o subtotal', { resumo: { ...resumo, subtotalCents: undefined } }],
    ['resumo com subtotal negativo', { resumo: { ...resumo, subtotalCents: -1 } }],
    ['resumo sem o frete', { resumo: { ...resumo, freteCents: undefined } }],
    ['resumo com frete negativo', { resumo: { ...resumo, freteCents: -1 } }],
    ['resumo sem o desconto', { resumo: { ...resumo, descontoCents: undefined } }],
    ['resumo com desconto negativo', { resumo: { ...resumo, descontoCents: -1 } }],
    ['resumo com desconto quebrado', { resumo: { ...resumo, descontoCents: 1.5 } }],
    ['resumo sem os juros', { resumo: { ...resumo, jurosCents: undefined } }],
    ['resumo com juros negativos', { resumo: { ...resumo, jurosCents: -1 } }],
    ['resumo com juros quebrados', { resumo: { ...resumo, jurosCents: 14.4 } }],
    ['resumo com prazo em texto', { resumo: { ...resumo, prazoMax: '7' } }],
    ['resumo sem o "chega até"', { resumo: { ...resumo, chegaAte: undefined } }],
    ['resumo com "chega até" fora do formato', { resumo: { ...resumo, chegaAte: '10/12/2026' } }],
    ['pix sem a validade', { pix: { ...pix, expiresAt: undefined } }],
    ['status_detail cru (fora do contrato)', { statusDetail: 'accredited' }],
    ['recusa fora da lista', { recusa: 'cc_rejected_high_risk' }],
    ['recusa que não é texto', { recusa: 7 }],
  ])('%s → o campo sai, ok mantido', async (_name, extra) => {
    json({ estado: 'aguardando', ...extra })
    expect(await fetchCheckoutStatus(REF)).toEqual({ ok: true, status: { estado: 'aguardando' } })
  })

  test('abortar a consulta do estado não vira resultado: propaga o AbortError, que a tela ignora', async () => {
    const controller = new AbortController()
    controller.abort()
    abortedFetch()
    await expect(fetchCheckoutStatus(REF, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
    // o `fetch` leva o prazo da consulta (B11), que segue o abortar de quem chama
    expect(sent().init.signal?.aborted).toBe(true)
  })
})

describe('fetchOpenPix', () => {
  const NONE = { kind: 'none' }
  const pix = {
    qrCode: '000201...',
    qrCodeBase64: 'iVBORw0KGgo=',
    expiresAt: '2026-11-24T18:00:00.000-03:00',
    totalCents: 8190,
  }

  // Nunca um QR sem dizer quanto cobra (como a regra B da Confirmação): sem o valor, não reabre.
  test.each([0, -1, 81.9, '8190', null, undefined])(
    'valor do Pix fora do formato (%s) → nenhum Pix a reabrir',
    async (totalCents) => {
      json({ reference: REF, pix: { ...pix, totalCents } })
      expect(await fetchOpenPix(openPixInput)).toEqual(NONE)
    },
  )

  test('Pix aberto com o prazo dele → { kind: open, reference, pix, days }', async () => {
    json({ reference: REF, pix, days: { prazoMin: 8, prazoMax: 11, chegaAte: '2026-12-16' } })
    expect(await fetchOpenPix(openPixInput)).toEqual({
      kind: 'open',
      reference: REF,
      pix,
      days: { minDays: 8, maxDays: 11, chegaAte: '2026-12-16' },
    })
  })

  // P-1213: o servidor diz que já venceu (na folga); só `true` conta.
  test.each([
    [true, { overdue: true }],
    ['sim', {}],
    [1, {}],
  ] as const)('`vencido: %s` → o Pix reaberto %o', async (vencido, mark) => {
    json({ reference: REF, pix: { ...pix, vencido } })
    expect(await fetchOpenPix(openPixInput)).toEqual({ kind: 'open', reference: REF, pix, ...mark })
  })

  test('prazo fora do formato → o Pix reabre sem ele (a tela segue com o prazo que tinha)', async () => {
    json({ reference: REF, pix, days: { prazoMin: 11, prazoMax: 8, chegaAte: '2026-12-16' } })
    expect(await fetchOpenPix(openPixInput)).toEqual({ kind: 'open', reference: REF, pix })
  })

  test('Pix aberto → { kind: open, reference, pix }; POST à rota da loja sem cache', async () => {
    json({ reference: REF, pix })
    expect(await fetchOpenPix(openPixInput)).toEqual({ kind: 'open', reference: REF, pix })
    const { url, init, body } = sent()
    expect(url).toBe('/checkout/pix-aberto')
    expect(init.method).toBe('POST')
    expect(init.cache).toBe('no-store')
    expect(body).toEqual(openPixInput)
  })

  test('o corpo não leva CPF, nem o que vier junto no objeto', async () => {
    json({ reference: null })
    await fetchOpenPix({ ...openPixInput, cpf: CPF, payer: { cpf: CPF } } as OpenPixInput)
    const { url, init } = sent()
    expect(String(init.body)).not.toContain(CPF)
    expect(url).not.toContain(CPF)
  })

  // O estado do checkout guarda `contact` e `delivery` em memória como recebe:
  // um CPF de carona dentro deles não pode sair do navegador.
  test('CPF de carona dentro de `contact` e `delivery` não vai no corpo', async () => {
    json({ reference: null })
    await fetchOpenPix({
      ...openPixInput,
      contact: { ...contact, cpf: CPF },
      delivery: { ...delivery, cpf: CPF },
    } as OpenPixInput)
    const { init, body } = sent()
    expect(String(init.body)).not.toContain(CPF)
    expect(body.contact).toEqual(contact)
    expect(body.delivery).toEqual(delivery)
  })

  // O estado do checkout guarda o frete com o prazo e a data: à rota vão só o serviço, o
  // valor visto e o prazo máximo visto (ela não reabre um Pix que cobra outro frete nem um
  // que promete um prazo menor que o da tela).
  test('o frete do corpo leva o serviço, o valor e o prazo máximo vistos, só esses 3 campos', async () => {
    json({ reference: null })
    await fetchOpenPix({
      ...openPixInput,
      shipping: {
        service: 'pac',
        seenCents: 2590,
        seenMaxDays: 7,
        minDays: 5,
        maxDays: 7,
        chegaAte: '2026-11-26',
      },
    } as OpenPixInput)
    expect(sent().body.shipping).toEqual({ service: 'pac', seenCents: 2590, seenMaxDays: 7 })
  })

  // P-1152 (passo 3.5): a rota é só da conta; o segredo do convidado nunca vai.
  test('o segredo do carrinho de convidado nunca vai no corpo', async () => {
    json({ reference: null })
    await fetchOpenPix({ ...openPixInput, secret: 'segredo' } as OpenPixInput)
    expect(sent().body).not.toHaveProperty('secret')
  })

  test('{ reference: null } → nenhum', async () => {
    json({ reference: null })
    expect(await fetchOpenPix(openPixInput)).toEqual(NONE)
  })

  test('pix sem reference → nenhum (sem referência não há o que reabrir)', async () => {
    json({ reference: null, pix })
    expect(await fetchOpenPix(openPixInput)).toEqual(NONE)
  })

  test.each([400, 401, 403, 404])('%i → nenhum', async (code) => {
    json({ reference: null }, code)
    expect(await fetchOpenPix(openPixInput)).toEqual(NONE)
  })

  // A2: o 503 "não sei" (banco ou MP que falhou, o teto da rota) e o erro do servidor não dizem se
  // há Pix aberto. "Nenhum" deixaria gerar um Pix novo, que cancela o QR aberto no banco.
  test.each([500, 502, 503, 504])('%i → não se sabe, com a frase do Pix aberto', async (code) => {
    json({ reference: null }, code)
    expect(await fetchOpenPix(openPixInput)).toEqual({
      kind: 'limited',
      message: OPEN_PIX_UNKNOWN,
    })
  })

  // P-1128: o Pix desta tentativa pago ou em análise: a tela acompanha na Confirmação.
  test('{ reference, acompanhar: true } → acompanhar a referência', async () => {
    json({ reference: REF, acompanhar: true })
    expect(await fetchOpenPix(openPixInput)).toEqual({ kind: 'follow', reference: REF })
  })

  test.each([
    ['acompanhar sem referência', { reference: null, acompanhar: true }],
    ['acompanhar que não é `true`', { reference: REF, acompanhar: 'sim' }],
  ])('%s → nenhum', async (_case, body) => {
    json(body)
    expect(await fetchOpenPix(openPixInput)).toEqual(NONE)
  })

  // A2 do item 5 da revisão da etapa 11: a volta ao Pagamento também vê o cartão desta compra.
  test('o desafio do banco ainda aberto → desafio, com a referência e o fim da espera', async () => {
    const ate = '2026-12-30T15:00:00.000Z'
    json({ reference: REF, cartao: 'desafio', ate })
    expect(await fetchOpenPix(openPixInput)).toEqual({
      kind: 'challenge',
      reference: REF,
      until: ate,
    })
  })

  // Sem o fim da espera, a tela não sabe até quando conferir: acompanha na Confirmação, que
  // nunca diz "pague de novo" (o cartão pode cobrar).
  test.each([
    ['sem o fim da espera', { reference: REF, cartao: 'desafio' }],
    ['com o fim torto', { reference: REF, cartao: 'desafio', ate: 'amanhã' }],
    ['com outro tipo de cartão', { reference: REF, cartao: 'outro', ate: '2026-12-30T15:00:00Z' }],
  ])('desafio %s → acompanhar a referência', async (_case, body) => {
    json(body)
    expect(await fetchOpenPix(openPixInput)).toEqual({ kind: 'follow', reference: REF })
  })

  test('o cartão liberado depois de 48 h em análise → liberado (a tela segue para um pagamento novo, com o aviso)', async () => {
    json({ reference: null, cartaoLiberado: true })
    expect(await fetchOpenPix(openPixInput)).toEqual({ kind: 'released' })
  })

  test('liberado que não é `true` → nenhum', async () => {
    json({ reference: null, cartaoLiberado: 'sim' })
    expect(await fetchOpenPix(openPixInput)).toEqual(NONE)
  })

  test('acompanhar com erro HTTP → não se sabe', async () => {
    json({ reference: REF, acompanhar: true }, 503)
    expect(await fetchOpenPix(openPixInput)).toEqual({
      kind: 'limited',
      message: OPEN_PIX_UNKNOWN,
    })
  })

  // P-1716: o 429 não diz se há Pix aberto; "nenhum" deixaria a tela gerar um Pix novo, que
  // cancela o QR que a cliente pode ter aberto no banco.
  test.each([
    ['com a frase do limite', Response.json({ error: 'Muitas tentativas.' }, { status: 429 })],
    ['sem corpo JSON (barrado antes da rota)', new Response('Too Many', { status: 429 })],
  ])('429 %s → limite, nunca nenhum', async (_case, response) => {
    fetchMock.mockResolvedValueOnce(response)
    expect(await fetchOpenPix(openPixInput)).toEqual({
      kind: 'limited',
      message: TOO_MANY_REQUESTS,
    })
  })

  // P-1136: a loja no ar recusa o pedido sem o IP do cliente (503). Como no 429, não se sabe se
  // há Pix aberto: com o cabeçalho faltando só às vezes, o pagamento seguinte passaria e o Pix
  // novo cancelaria o QR aberto.
  test('503 do pedido sem IP → limite, com a frase dele', async () => {
    json({ error: NO_CLIENT_IP }, 503)
    expect(await fetchOpenPix(openPixInput)).toEqual({ kind: 'limited', message: NO_CLIENT_IP })
  })

  test.each([
    ['outro corpo', Response.json({ error: 'Outra coisa.' }, { status: 503 })],
    ['sem corpo JSON', new Response('Service Unavailable', { status: 503 })],
  ])('outro 503 (%s) → não se sabe', async (_case, response) => {
    fetchMock.mockResolvedValueOnce(response)
    expect(await fetchOpenPix(openPixInput)).toEqual({
      kind: 'limited',
      message: OPEN_PIX_UNKNOWN,
    })
  })

  test('pix incompleto → nenhum', async () => {
    json({ reference: REF, pix: { qrCode: '000201...' } })
    expect(await fetchOpenPix(openPixInput)).toEqual(NONE)
  })

  // A2: corpo que não se leu (conexão caída depois dos cabeçalhos, proxy com HTML) não diz que
  // não há Pix aberto.
  test.each([
    ['HTML', '<html>ok</html>'],
    ['cortado', '{"reference":"ref-'],
    ['vazio', ''],
    ['lista', '[]'],
  ])('200 com corpo %s → não se sabe', async (_name, text) => {
    fetchMock.mockResolvedValueOnce(new Response(text, { status: 200 }))
    expect(await fetchOpenPix(openPixInput)).toEqual({
      kind: 'limited',
      message: OPEN_PIX_UNKNOWN,
    })
  })

  test('cabeçalhos antes do prazo e o corpo depois → não se sabe, no prazo', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementationOnce(async (_url, init) => {
      const body = new Promise<never>((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)),
      )
      return Object.assign(new Response(null, { status: 200 }), { json: () => body })
    })
    let result: unknown
    void fetchOpenPix(openPixInput).then((outcome) => (result = outcome))
    await vi.advanceTimersByTimeAsync(OPEN_PIX_WAIT_MS)
    expect(result).toEqual({ kind: 'limited', message: OPEN_PIX_UNKNOWN })
  })

  test('rede caiu → não se sabe', async () => {
    offline()
    expect(await fetchOpenPix(openPixInput)).toEqual({
      kind: 'limited',
      message: OPEN_PIX_UNKNOWN,
    })
  })

  test('abortar a busca do Pix aberto não vira resultado: propaga o AbortError, que a tela ignora', async () => {
    const controller = new AbortController()
    controller.abort()
    abortedFetch()
    await expect(fetchOpenPix(openPixInput, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
    // o `fetch` leva o prazo da consulta (B11), que segue o abortar de quem chama
    expect(sent().init.signal?.aborted).toBe(true)
  })
})

describe('tipos', () => {
  test('a entrada do cliente cabe na entrada do servidor (inputSchema do initiate)', () => {
    expectTypeOf<InitiateInput>().toExtend<InitiatePaymentInput>()
  })

  // A prova é do `tsc`: com `any`, o `toEqualTypeOf` não compila.
  test('knownFields devolve o tipo do objeto, só com as chaves do schema (nunca `any`)', () => {
    const withCpf = { ...contact, cpf: CPF }
    expectTypeOf(knownFields(contactSchema, withCpf)).toEqualTypeOf<{
      name: string
      phone: string
    }>()
    const maybe = null as CheckoutContact | null
    expectTypeOf(knownFields(contactSchema, maybe)).toEqualTypeOf<CheckoutContact | null>()
  })
})
