// @vitest-environment node
import type { PostgresAdapter } from '@payloadcms/db-postgres'
import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { addressMatchesCep, cepMismatch } from '@/lib/checkout/address'
import { shippingForCharge } from '@/lib/checkout/shippingCharge'
import type { QuoteItem } from '@/lib/shipping/quote'
import type { Shipping as ShippingDoc } from '@/payload-types'
import config from '@/payload.config'
import { PaymentError } from '@/payments/mercadopago/amount'

import { checkoutData } from '../helpers/checkoutData'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Etapa 11, tarefa 5: o frete que o pagamento cobra (`shippingForCharge`) é o
 * recotado no servidor com o CEP do endereço e os itens do banco, e o endereço
 * confere com o CEP (`addressMatchesCep`). ViaCEP e Melhor Envio falsos, sem rede.
 */

let payload: Payload
let req: PayloadRequest
const startedAt = new Date()
const stamp = startedAt.getTime()
const context = { disableRevalidate: true }
let before: ShippingDoc
let published: number
let draft: number

const VIACEP = 'http://viacep.teste'
const ME = 'http://melhorenvio.teste'
const NOW = new Date('2026-11-13T18:00:00Z')
const { delivery } = checkoutData()

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** PAC R$ 18,27 e SEDEX R$ 23,50 (o frete visto das fixtures). */
const service = (id: number, price = id === 1 ? '18.27' : '23.50') => ({
  id,
  name: id === 1 ? 'PAC' : 'SEDEX',
  price,
  delivery_range: { min: id === 1 ? 5 : 1, max: id === 1 ? 7 : 2 },
})
const paulista = () =>
  json({ cep: '01310-100', localidade: 'São Paulo', uf: 'SP', logradouro: 'Avenida Paulista' })

type Handler = () => Response
function fakeFetch({
  viaCep = paulista,
  me = () => json([service(1), service(2)]),
}: { viaCep?: Handler; me?: Handler } = {}) {
  return vi.fn<typeof fetch>(async (url) => {
    const href = String(url)
    if (href.startsWith(VIACEP)) return viaCep()
    if (href.startsWith(ME)) return me()
    throw new Error(`URL inesperada no teste: ${href}`)
  })
}

const quoteDeps = (fetch = fakeFetch()) => ({
  fetch,
  melhorEnvio: { token: 'tok-falso', baseUrl: ME, contactEmail: 'contato@exemplo.com.br' },
  viaCepBaseUrl: VIACEP,
  now: NOW,
})

const items = (): QuoteItem[] => [{ produto: published, quantidade: 2 }]

const charge = (
  {
    seenCents = 2350,
    seenMaxDays,
    seenChegaAte,
    service: chosen = 'sedex' as const,
    itens = items(),
    address = delivery,
  }: {
    seenCents?: number
    seenMaxDays?: number
    seenChegaAte?: string
    service?: 'pac' | 'sedex'
    itens?: QuoteItem[]
    address?: typeof delivery
  } = {},
  fetch = fakeFetch(),
) =>
  shippingForCharge(
    req,
    {
      delivery: address,
      shipping: { service: chosen, seenCents, seenMaxDays, seenChegaAte },
      items: itens,
    },
    quoteDeps(fetch),
  )

/** O PaymentError que a cobrança do frete lançou (falha o teste se não lançou). */
async function refusal(promise: Promise<unknown>): Promise<PaymentError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(PaymentError)
  return error as PaymentError
}

const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {})

beforeAll(async () => {
  payload = await getPayload({ config })
  req = await createLocalReq({}, payload)
  before = await payload.findGlobal({ slug: 'shipping', depth: 0, overrideAccess: true })
  const photo = await fakeMedia(payload, 'Foto do frete do pagamento')
  const product = async (name: string, _status: 'published' | 'draft') =>
    (
      await payload.create({
        collection: 'products',
        data: {
          title: `Vela ${name} pagamento ${stamp}`,
          slug: `${name}-pagamento-${stamp}`,
          gallery: [{ image: photo }],
          priceInBRLEnabled: true,
          priceInBRL: 5000,
          inventory: 3,
          _status,
          ...shippingData(),
        },
        context,
      })
    ).id
  published = await product('publicada', 'published')
  draft = await product('rascunho', 'draft')
})

beforeEach(async () => {
  await payload.updateGlobal({
    slug: 'shipping',
    data: { originCep: '09010000', handlingDays: 2, services: ['pac', 'sedex'] },
  })
})

afterEach(() => vi.restoreAllMocks())

// o global é um só no banco de teste: devolve o que estava lá (nunca salvo: sem linha)
afterAll(async () => {
  if (!before.createdAt) {
    const adapter = payload.db as unknown as PostgresAdapter
    await adapter.drizzle.delete(adapter.tables.shipping!)
  } else {
    const { originCep, handlingDays, services } = before
    await payload.db.updateGlobal({ slug: 'shipping', data: { originCep, handlingDays, services } })
  }
  await deleteDocsCreatedSince(startedAt)
})

describe('addressMatchesCep', () => {
  const sp = { city: 'São Paulo', state: 'SP' as const }

  test('ViaCEP fora ou CEP que ele não conhece (null) → aceita o que o cliente digitou', () => {
    expect(addressMatchesCep(null, sp)).toBe(true)
  })

  test('mesma cidade e UF sem acento, caixa nem espaços extras → bate', () => {
    expect(addressMatchesCep({ cidade: 'São Paulo', uf: 'SP' }, sp)).toBe(true)
    expect(
      addressMatchesCep({ cidade: 'São Paulo', uf: 'SP' }, { ...sp, city: '  sao   PAULO ' }),
    ).toBe(true)
    expect(
      addressMatchesCep(
        { cidade: "Santa Bárbara d'Oeste", uf: 'SP' },
        {
          city: "SANTA BARBARA D'OESTE",
          state: 'SP',
        },
      ),
    ).toBe(true)
  })

  test.each([
    ["Santa Bárbara d'Oeste", 'Santa Bárbara d’Oeste'],
    ['Embu-Guaçu', 'Embu Guaçu'],
    ['Mogi das Cruzes.', 'Mogi das Cruzes'],
  ])('pontuação diferente (%s × %s) → bate', (typed, cidade) => {
    expect(addressMatchesCep({ cidade, uf: 'SP' }, { city: typed, state: 'SP' })).toBe(true)
  })

  test('só pontuação não vira cidade igual a outra: nomes diferentes → não bate', () => {
    expect(addressMatchesCep({ cidade: 'São Paulo', uf: 'SP' }, { city: '---', state: 'SP' })).toBe(
      false,
    )
  })

  test('cidade que fica vazia sem a pontuação, dos dois lados → não bate', () => {
    expect(addressMatchesCep({ cidade: '-', uf: 'SP' }, { city: '...', state: 'SP' })).toBe(false)
  })

  test('UF diferente → não bate', () => {
    expect(addressMatchesCep({ cidade: 'São Paulo', uf: 'SP' }, { ...sp, state: 'RJ' })).toBe(false)
  })

  test('cidade diferente → não bate', () => {
    expect(
      addressMatchesCep({ cidade: 'São Paulo', uf: 'SP' }, { ...sp, city: 'Santo André' }),
    ).toBe(false)
  })
})

/**
 * O que não bate com o CEP, o campo a corrigir e a frase (`cepMismatch`): a mesma conferência
 * na Entrega e no Pagamento. Com a cidade do ViaCEP, a cidade e a UF; sem ela, só a UF, pela
 * faixa do CEP.
 */
describe('cepMismatch', () => {
  const paulistaCep = { postalCode: '01310100', city: 'São Paulo', state: 'SP' as const }
  const viaCep = { cidade: 'São Paulo', uf: 'SP' }
  const PLACE = 'Este CEP é de São Paulo — SP. Corrija a cidade e o estado, ou troque o CEP.'

  test('com a cidade do ViaCEP: tudo igual → nada a corrigir', () => {
    expect(cepMismatch(viaCep, paulistaCep)).toBeNull()
    expect(cepMismatch(viaCep, { ...paulistaCep, city: ' sao paulo ' })).toBeNull()
  })

  test('com a cidade do ViaCEP: cidade diferente → o campo Cidade, com a cidade e a UF do CEP', () => {
    expect(cepMismatch(viaCep, { ...paulistaCep, city: 'Osasco' })).toEqual({
      field: 'city',
      message: PLACE,
    })
    // As duas diferentes: quem corrige a cidade vê as duas na frase.
    expect(cepMismatch(viaCep, { ...paulistaCep, city: 'Manaus', state: 'AM' })).toEqual({
      field: 'city',
      message: PLACE,
    })
  })

  test('com a cidade do ViaCEP: só a UF diferente → o campo UF, com a mesma frase', () => {
    expect(cepMismatch(viaCep, { ...paulistaCep, state: 'RJ' })).toEqual({
      field: 'state',
      message: PLACE,
    })
  })

  test('sem a cidade do ViaCEP: a UF da faixa do CEP → nada a corrigir, com qualquer cidade', () => {
    expect(cepMismatch(null, { ...paulistaCep, city: 'Qualquer' })).toBeNull()
  })

  test.each([
    ['01310100', 'AM', 'Este CEP é do estado de São Paulo (SP). Corrija o estado ou troque o CEP.'],
    [
      '20040002',
      'SP',
      'Este CEP é do estado do Rio de Janeiro (RJ). Corrija o estado ou troque o CEP.',
    ],
    ['40020000', 'SP', 'Este CEP é do estado da Bahia (BA). Corrija o estado ou troque o CEP.'],
    ['70040010', 'GO', 'Este CEP é do Distrito Federal (DF). Corrija o estado ou troque o CEP.'],
  ] as const)(
    'sem a cidade do ViaCEP: CEP %s com a UF %s → o campo UF, com o estado do CEP',
    (postalCode, state, message) => {
      expect(cepMismatch(null, { postalCode, city: 'Qualquer', state })).toEqual({
        field: 'state',
        message,
      })
    },
  )

  test('sem a cidade do ViaCEP e CEP fora da tabela das faixas → aceita', () => {
    expect(cepMismatch(null, { postalCode: '78950000', city: 'Qualquer', state: 'AC' })).toBeNull()
  })

  // Texto para a cliente: a frase de cada uma das 27, com a preposição do estado.
  test.each([
    ['69900000', 'do estado do Acre (AC)'],
    ['57000000', 'do estado de Alagoas (AL)'],
    ['68900000', 'do estado do Amapá (AP)'],
    ['69000000', 'do estado do Amazonas (AM)'],
    ['40000000', 'do estado da Bahia (BA)'],
    ['60000000', 'do estado do Ceará (CE)'],
    ['70000000', 'do Distrito Federal (DF)'],
    ['29000000', 'do estado do Espírito Santo (ES)'],
    ['74000000', 'do estado de Goiás (GO)'],
    ['65000000', 'do estado do Maranhão (MA)'],
    ['78000000', 'do estado de Mato Grosso (MT)'],
    ['79000000', 'do estado de Mato Grosso do Sul (MS)'],
    ['30000000', 'do estado de Minas Gerais (MG)'],
    ['66000000', 'do estado do Pará (PA)'],
    ['58000000', 'do estado da Paraíba (PB)'],
    ['80000000', 'do estado do Paraná (PR)'],
    ['50000000', 'do estado de Pernambuco (PE)'],
    ['64000000', 'do estado do Piauí (PI)'],
    ['20000000', 'do estado do Rio de Janeiro (RJ)'],
    ['59000000', 'do estado do Rio Grande do Norte (RN)'],
    ['90000000', 'do estado do Rio Grande do Sul (RS)'],
    ['76800000', 'do estado de Rondônia (RO)'],
    ['69300000', 'do estado de Roraima (RR)'],
    ['88000000', 'do estado de Santa Catarina (SC)'],
    ['01000000', 'do estado de São Paulo (SP)'],
    ['49000000', 'do estado de Sergipe (SE)'],
    ['77000000', 'do estado do Tocantins (TO)'],
  ])('a frase da UF do CEP %s: "Este CEP é %s."', (postalCode, place) => {
    const state = place.endsWith('(SP)') ? 'RJ' : 'SP'
    expect(cepMismatch(null, { postalCode, city: 'x', state })?.message).toBe(
      `Este CEP é ${place}. Corrija o estado ou troque o CEP.`,
    )
  })
})

describe('shippingForCharge', () => {
  test('preço igual ao visto → o frete cotado no servidor, com o prazo', async () => {
    const fetch = fakeFetch()
    expect(await charge({}, fetch)).toEqual({
      service: 'sedex',
      cents: 2350,
      minDays: 3,
      maxDays: 4,
    })
    // CEP do endereço e itens do banco na cotação.
    const meCall = fetch.mock.calls.find(([url]) => String(url).startsWith(ME))
    const body = JSON.parse(String(meCall?.[1]?.body)) as {
      to: { postal_code: string }
      products: { quantity: number; insurance_value: number }[]
    }
    expect(body.to).toEqual({ postal_code: delivery.postalCode })
    expect(body.products).toEqual([expect.objectContaining({ quantity: 2, insurance_value: 50 })])
  })

  test('outro serviço da cotação → cobra o dele', async () => {
    expect(await charge({ service: 'pac', seenCents: 1827 })).toEqual({
      service: 'pac',
      cents: 1827,
      minDays: 7,
      maxDays: 9,
    })
  })

  test('serviço sumiu → 409 frete_indisponivel', async () => {
    const error = await refusal(charge({}, fakeFetch({ me: () => json([service(1)]) })))
    expect(error).toMatchObject({
      status: 409,
      code: 'frete_indisponivel',
      message: 'Esta forma de envio não está mais disponível para o seu CEP. Escolha outra.',
    })
  })

  const UNCONFIRMED = {
    status: 409,
    code: 'frete_nao_confirmado',
    message:
      'Não conseguimos confirmar esta forma de envio agora. Confira as opções e escolha de novo.',
  }
  const GONE = {
    status: 409,
    code: 'frete_indisponivel',
    message: 'Esta forma de envio não está mais disponível para o seu CEP. Escolha outra.',
  }

  // O aviso do Melhor Envio não diz se é o trecho ou uma falha dele: a loja não culpa o CEP.
  test.each([
    ['veio com aviso do Melhor Envio', { ...service(2), error: 'Serviço indisponível 01310-100' }],
    ['veio com o preço fora do formato', { ...service(2), price: 23.5 }],
    ['veio com preço zero', service(2, '0.00')],
    ['veio com o prazo invertido', { ...service(2), delivery_range: { min: 9, max: 2 } }],
  ])(
    'serviço escolhido %s e o outro cotou → 409 frete_nao_confirmado, e a causa no registro sem números',
    async (_, sedex) => {
      const log = quiet()
      const error = await refusal(charge({}, fakeFetch({ me: () => json([service(1), sedex]) })))
      expect(error).toMatchObject(UNCONFIRMED)
      expect(log).toHaveBeenCalledOnce()
      expect(String(log.mock.calls[0]![0])).toMatch(/^Melhor Envio: serviço 2 /)
      expect(JSON.stringify(log.mock.calls)).not.toContain('01310')
    },
  )

  test('escolhido que não veio e uma linha que a loja não entendeu → 409 frete_nao_confirmado', async () => {
    quiet()
    const me = () => json([service(1), { ...service(2), id: '2' }])
    expect(await refusal(charge({}, fakeFetch({ me })))).toMatchObject(UNCONFIRMED)
  })

  // Nada válido na resposta e algo fora do formato: a loja não sabe nem o que existe.
  test('escolhido com aviso e o outro fora do formato → 503 frete_fora ("tente de novo")', async () => {
    quiet()
    const me = () =>
      json([
        { ...service(1), price: 18.27 },
        { ...service(2), error: 'x' },
      ])
    expect(await refusal(charge({}, fakeFetch({ me })))).toMatchObject({
      status: 503,
      code: 'frete_fora',
    })
  })

  test.each([
    ['limite de chamadas da conta', 429],
    ['dado recusado', 422],
  ])('Melhor Envio com %s (%d) → 503 frete_fora', async (_, status) => {
    quiet()
    const me = () => json({ message: 'x' }, status)
    expect(await refusal(charge({}, fakeFetch({ me })))).toMatchObject({
      status: 503,
      code: 'frete_fora',
    })
  })

  test('o outro serviço veio com aviso, o escolhido cotou → cobra o escolhido', async () => {
    quiet()
    const me = () => json([{ ...service(1), error: 'x' }, service(2)])
    expect(await charge({}, fakeFetch({ me }))).toMatchObject({ service: 'sedex', cents: 2350 })
  })

  test('CEP que o ViaCEP não acha e os serviços vieram com aviso → 409 frete_nao_confirmado', async () => {
    quiet()
    const error = await refusal(
      charge(
        {},
        fakeFetch({
          viaCep: () => json({ erro: 'true' }),
          me: () =>
            json([
              { ...service(1), error: 'x' },
              { ...service(2), error: 'x' },
            ]),
        }),
      ),
    )
    expect(error).toMatchObject(UNCONFIRMED)
  })

  describe('serviço que o dono desligou no painel depois da escolha', () => {
    beforeEach(async () => {
      await payload.updateGlobal({ slug: 'shipping', data: { services: ['pac'] } })
    })

    test('→ 409 frete_indisponivel, com a frase de "não está mais disponível"', async () => {
      const fetch = fakeFetch({ me: () => json(service(1)) })
      expect(await refusal(charge({}, fetch))).toMatchObject(GONE)
      // Só o PAC foi pedido ao Melhor Envio.
      const me = fetch.mock.calls.find(([url]) => String(url).startsWith(ME))!
      expect(JSON.parse(String(me[1]?.body)).services).toBe('1')
    })

    test('mesmo se o Melhor Envio devolver o desligado com aviso → 409 frete_indisponivel', async () => {
      quiet()
      const me = () => json([service(1), { ...service(2), error: 'x' }])
      expect(await refusal(charge({}, fakeFetch({ me })))).toMatchObject(GONE)
    })

    test('e o CEP que o ViaCEP não acha, sem serviço que atenda → 409 frete_indisponivel', async () => {
      quiet()
      const fetch = fakeFetch({
        viaCep: () => json({ erro: 'true' }),
        me: () => json({ ...service(1), error: 'x' }),
      })
      expect(await refusal(charge({}, fetch))).toMatchObject(GONE)
    })
  })

  test('endereço conferido antes do serviço: UF diferente e serviço que sumiu → 400 endereco_cep', async () => {
    const error = await refusal(
      charge(
        { address: { ...delivery, state: 'RJ' } },
        fakeFetch({ me: () => json([service(1)]) }),
      ),
    )
    expect(error).toMatchObject({ status: 400, code: 'endereco_cep' })
  })

  test('CEP que o ViaCEP não acha e o Melhor Envio fora → 503 frete_fora ("agora não")', async () => {
    quiet()
    const error = await refusal(
      charge(
        {},
        fakeFetch({ viaCep: () => json({ erro: 'true' }), me: () => json({ message: 'x' }, 500) }),
      ),
    )
    expect(error).toMatchObject({ status: 503, code: 'frete_fora' })
  })

  test('preço mudou → 409 frete_mudou com o preço e o prazo da cotação nova (só números e o dia)', async () => {
    const error = await refusal(charge({ seenCents: 2000 }))
    expect(error).toMatchObject({
      status: 409,
      code: 'frete_mudou',
      message: 'O frete mudou para R$ 23,50. Confira o novo total e confirme.',
    })
    expect(error.details).toEqual({
      cents: 2350,
      prazoMin: expect.any(Number),
      prazoMax: expect.any(Number),
      chegaAte: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    })
    // o prazo do SEDEX da cotação (1 a 2 dias) mais os 2 dias para postar
    expect(error.details).toMatchObject({ prazoMin: 3, prazoMax: 4 })
  })

  // Decisão do dono (07/12/2026): o mesmo preço com prazo maior também avisa antes de cobrar.
  // O prazo visto só serve para comparar: o servidor cobra e devolve sempre o prazo dele.
  // Textos do dono (07/12/2026), com a data do "chega até" da cotação nova.
  test('mesmo preço e prazo maior que o visto → 409 frete_mudou com a data nova', async () => {
    const error = await refusal(charge({ seenMaxDays: 3 }))
    expect(error.details).toMatchObject({ cents: 2350, prazoMin: 3, prazoMax: 4 })
    // Frase inteira, escrita à mão: o mês abreviado já traz o ponto ("nov."), sem outro.
    expect(error).toMatchObject({
      status: 409,
      code: 'frete_mudou',
      message: 'O prazo de entrega mudou: chega até qui., 19 de nov. Confira e confirme.',
    })
  })

  test('prazo igual ou menor que o visto → cobra, com o prazo do servidor (nunca o visto)', async () => {
    const charged = { service: 'sedex', cents: 2350, minDays: 3, maxDays: 4 }
    expect(await charge({ seenMaxDays: 4 })).toEqual(charged)
    expect(await charge({ seenMaxDays: 99 })).toEqual(charged)
  })

  // D-0103: a data que a tela mostrou também é conferida. Quem cota na
  // sexta e paga na segunda tem os mesmos dias úteis, contados de outro dia: a data anda.
  // O SEDEX desta cotação chega até 19/11 (4 dias úteis depois de 13/11).
  test('mesmos dias e a data nova mais tarde que a vista → 409 frete_mudou com a data nova', async () => {
    const error = await refusal(charge({ seenMaxDays: 4, seenChegaAte: '2026-11-18' }))
    expect(error).toMatchObject({
      status: 409,
      code: 'frete_mudou',
      message: 'O prazo de entrega mudou: chega até qui., 19 de nov. Confira e confirme.',
    })
    expect(error.details).toEqual({ cents: 2350, prazoMin: 3, prazoMax: 4, chegaAte: '2026-11-19' })
  })

  test('data nova igual à vista ou mais cedo → cobra; aba antiga, sem a data, segue como antes', async () => {
    const charged = { service: 'sedex', cents: 2350, minDays: 3, maxDays: 4 }
    expect(await charge({ seenMaxDays: 4, seenChegaAte: '2026-11-19' })).toEqual(charged)
    expect(await charge({ seenMaxDays: 4, seenChegaAte: '2026-11-25' })).toEqual(charged)
    expect(await charge({ seenMaxDays: 4 })).toEqual(charged)
    expect(await charge({ seenChegaAte: '2026-11-19' })).toEqual(charged)
  })

  test.each([
    ['menos dias que os vistos (viu 5, agora 4)', { seenMaxDays: 5 }],
    ['sem os dias vistos (a data vale sozinha)', {}],
  ])('data nova mais tarde, com %s → 409 frete_mudou', async (_, seen) => {
    const error = await refusal(charge({ ...seen, seenChegaAte: '2026-11-18' }))
    expect(error).toMatchObject({
      status: 409,
      code: 'frete_mudou',
      message: 'O prazo de entrega mudou: chega até qui., 19 de nov. Confira e confirme.',
    })
  })

  test('preço mudou e a data anda, com os mesmos dias → uma frase só com os dois', async () => {
    const error = await refusal(
      charge({ seenCents: 2000, seenMaxDays: 4, seenChegaAte: '2026-11-18' }),
    )
    expect(error).toMatchObject({
      status: 409,
      code: 'frete_mudou',
      message:
        'O frete mudou para R$ 23,50 e agora chega até qui., 19 de nov. Confira o novo total e confirme.',
    })
  })

  test('preço e prazo mudaram → uma frase só com os dois', async () => {
    const error = await refusal(charge({ seenCents: 2000, seenMaxDays: 3 }))
    expect(error.details).toMatchObject({ cents: 2350, prazoMax: 4 })
    expect(error).toMatchObject({
      status: 409,
      code: 'frete_mudou',
      message:
        'O frete mudou para R$ 23,50 e agora chega até qui., 19 de nov. Confira o novo total e confirme.',
    })
  })

  test('preço mudou e prazo igual ao visto → a frase do preço', async () => {
    const error = await refusal(charge({ seenCents: 2000, seenMaxDays: 4 }))
    expect(error).toMatchObject({
      status: 409,
      code: 'frete_mudou',
      message: 'O frete mudou para R$ 23,50. Confira o novo total e confirme.',
    })
  })

  // A frase leva a cidade e a UF do CEP (do ViaCEP), nunca o que a cliente digitou.
  test('UF do ViaCEP diferente → 400 endereco_cep no campo UF, com a cidade do CEP na frase', async () => {
    const error = await refusal(charge({ address: { ...delivery, state: 'RJ' } }))
    expect(error).toMatchObject({
      status: 400,
      code: 'endereco_cep',
      message: 'Este CEP é de São Paulo — SP. Corrija a cidade e o estado, ou troque o CEP.',
    })
    expect(error.details).toEqual({ campo: 'state' })
    expect(error.message).not.toContain('RJ')
    expect(error.message).not.toContain(delivery.street)
  })

  test('cidade do ViaCEP diferente → 400 endereco_cep no campo Cidade', async () => {
    const error = await refusal(charge({ address: { ...delivery, city: 'Santo André' } }))
    expect(error).toMatchObject({ status: 400, code: 'endereco_cep' })
    expect(error.details).toEqual({ campo: 'city' })
    expect(error.message).not.toContain('Santo André')
  })

  test.each<[string, Handler]>([
    ['fora do ar', () => json({}, 500)],
    ['sem conhecer o CEP', () => json({ erro: 'true' })],
  ])(
    'ViaCEP %s e UF de outro estado → 400 endereco_cep no campo UF, pelo estado da faixa do CEP',
    async (_, viaCep) => {
      quiet()
      const error = await refusal(
        charge({ address: { ...delivery, city: 'Manaus', state: 'AM' } }, fakeFetch({ viaCep })),
      )
      expect(error).toMatchObject({
        status: 400,
        code: 'endereco_cep',
        message: 'Este CEP é do estado de São Paulo (SP). Corrija o estado ou troque o CEP.',
      })
      expect(error.details).toEqual({ campo: 'state' })
    },
  )

  test('ViaCEP fora e a UF do CEP → aceita a cidade digitada', async () => {
    quiet()
    const result = await charge(
      { address: { ...delivery, city: 'Qualquer' } },
      fakeFetch({ viaCep: () => json({}, 500) }),
    )
    expect(result).toMatchObject({ service: 'sedex', cents: 2350 })
  })

  test('linha que o servidor não vende → 409 itens, sem chamar ninguém', async () => {
    const fetch = fakeFetch()
    const error = await refusal(
      charge({ itens: [...items(), { produto: draft, quantidade: 1 }] }, fetch),
    )
    expect(error).toMatchObject({
      status: 409,
      code: 'itens',
      message: 'Algum item do carrinho mudou. Volte ao carrinho para conferir.',
    })
    expect(fetch).not.toHaveBeenCalled()
  })

  test('Melhor Envio fora → 503 frete_fora com a mensagem do frete', async () => {
    quiet()
    const error = await refusal(charge({}, fakeFetch({ me: () => json({ message: 'x' }, 500) })))
    expect(error).toMatchObject({
      status: 503,
      code: 'frete_fora',
      message: 'Não foi possível calcular o frete agora. Tente de novo em instantes.',
    })
  })

  test('frete cotado fora de um inteiro seguro de centavos → 503 frete_fora, nunca cobrado, e o registro diz qual serviço', async () => {
    const log = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    const huge = '99999999999999999999'
    const error = await refusal(
      charge(
        { seenCents: Number(huge) * 100 },
        fakeFetch({ me: () => json([service(1), service(2, huge)]) }),
      ),
    )
    expect(error).toMatchObject({ status: 503, code: 'frete_fora' })
    expect(log.mock.calls).toEqual([
      [{ msg: 'Frete: valor cotado fora do formato', service: 'sedex' }],
    ])
  })

  test.each([
    ['itens', () => charge({ itens: [{ produto: draft, quantidade: 1 }] })],
    ['frete_fora', () => charge({}, fakeFetch({ me: () => json({ message: 'x' }, 500) }))],
    ['endereco_cep', () => charge({ address: { ...delivery, city: 'Santos' } })],
    ['frete_indisponivel', () => charge({}, fakeFetch({ me: () => json([service(1)]) }))],
    [
      'frete_nao_confirmado',
      () => charge({}, fakeFetch({ me: () => json([service(1), { ...service(2), error: 'x' }]) })),
    ],
    ['frete_mudou', () => charge({ seenCents: 1000 })],
  ])(
    'recusa %s: o código fica no registro, sem o CEP nem a cidade da cliente',
    async (code, run) => {
      quiet()
      const log = vi.spyOn(payload.logger, 'info').mockImplementation(() => undefined)
      expect(await refusal(run())).toMatchObject({ code })
      expect(log.mock.calls).toEqual([[{ msg: 'Pagamento: frete recusado', code }]])
    },
  )

  test('frete cobrado: nenhuma linha de recusa no registro', async () => {
    const log = vi.spyOn(payload.logger, 'info').mockImplementation(() => undefined)
    await charge()
    expect(log).not.toHaveBeenCalled()
  })
})
