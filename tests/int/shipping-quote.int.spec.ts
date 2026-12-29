// @vitest-environment node
import { inspect } from 'node:util'

import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { saoPauloDayKey } from '@/lib/locale'
import { LIMITS, resetRateLimiters } from '@/lib/rateLimit'
import { addBusinessDays } from '@/lib/shipping/deliveryDate'
import { quoteCart, type QuoteItem } from '@/lib/shipping/quote'
import type { Product, Shipping as ShippingDoc, Variant } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { clearPaymentJobs, queuedOwnerAlerts } from '../helpers/paymentQueue'
import { shippingData } from '../helpers/shippingData'

/**
 * Etapa 10, tarefa 8: a regra da cotação (`quoteCart`). Preço, peso e medidas
 * vêm do banco de teste; o pedido traz só ids, variação e quantidade. ViaCEP e
 * Melhor Envio são clientes falsos (sem rede); "agora" é fixo.
 */

let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
const context = { disableRevalidate: true }
let photo: number
let before: ShippingDoc

/** CEP do cliente: nenhum log pode trazê-lo. */
const CEP = '01310930'
/** Sexta, 13/11/2026, meio da tarde em São Paulo (20/11 é feriado nacional). */
const NOW = new Date('2026-11-13T18:00:00Z')
const VIACEP = 'http://viacep.teste'
const ME = 'http://melhorenvio.teste'
const melhorEnvio = { token: 'tok-falso', baseUrl: ME, contactEmail: 'contato@exemplo.com.br' }

const ids = {} as Record<
  | 'published'
  | 'draft'
  | 'trashed'
  | 'noPrice'
  | 'noSize'
  | 'withVariants'
  | 'variant'
  | 'draftVariant'
  | 'trashedVariant',
  number
>

const product = async (name: string, data: Partial<Product> = {}) =>
  (
    await payload.create({
      collection: 'products',
      data: {
        title: `Vela ${name} frete ${stamp}`,
        slug: `${name}-frete-${stamp}`,
        gallery: [{ image: photo }],
        priceInBRLEnabled: true,
        priceInBRL: 2990,
        inventory: 4,
        _status: 'published',
        ...shippingData(),
        ...data,
      },
      context,
    })
  ).id

const variant = async (option: number, data: Partial<Variant> = {}) =>
  (
    await payload.create({
      collection: 'variants',
      data: {
        product: ids.withVariants,
        options: [option],
        inventory: 2,
        priceInBRLEnabled: true,
        priceInBRL: 990,
        _status: 'published',
        ...shippingData(),
        weight: 200,
        height: 4,
        width: 12,
        length: 17,
        ...data,
      },
      context,
    })
  ).id

const trash = (collection: 'products' | 'variants', id: number) =>
  payload.update({ collection, id, data: { deletedAt: new Date().toISOString() }, context })

const settings = { originCep: '09010000', handlingDays: 2, services: ['pac', 'sedex'] as const }
const saveSettings = (data: Partial<Omit<ShippingDoc, 'id'>> = {}) =>
  payload.updateGlobal({
    slug: 'shipping',
    data: { ...settings, services: [...settings.services], ...data },
  })

/** Global nunca salvo = nenhuma linha na tabela (CEP de origem vazio). */
const deleteShippingRow = () => {
  const adapter = payload.db as unknown as PostgresAdapter
  return adapter.drizzle.delete(adapter.tables.shipping!)
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** Serviço como o sandbox devolve (13/11/2026). */
const service = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  name: id === 1 ? 'PAC' : 'SEDEX',
  price: id === 1 ? '18.27' : '9.94',
  delivery_range: { min: id === 1 ? 5 : 1, max: id === 1 ? 7 : 2 },
  ...extra,
})
const bothServices = () => json([service(1), service(2)])
const santoAndre = () => json({ cep: '01310-930', localidade: 'São Paulo', uf: 'SP' })

type Handler = (init?: RequestInit) => Response | Promise<Response>

/** Um `fetch` falso que responde o ViaCEP e o Melhor Envio pela base da URL. */
function fakeFetch({
  viaCep = santoAndre,
  me = bothServices,
}: { viaCep?: Handler; me?: Handler } = {}) {
  return vi.fn<typeof fetch>(async (url, init) => {
    const href = String(url)
    if (href.startsWith(VIACEP)) return viaCep(init)
    if (href.startsWith(ME)) return me(init)
    throw new Error(`URL inesperada no teste: ${href}`)
  })
}

/** O corpo que a cotação mandou ao Melhor Envio. */
function melhorEnvioBody(fetch: ReturnType<typeof fakeFetch>) {
  const call = fetch.mock.calls.find(([url]) => String(url).startsWith(ME))
  return JSON.parse(String(call?.[1]?.body)) as {
    from: { postal_code: string }
    to: { postal_code: string }
    products: Record<string, unknown>[]
    services: string
  }
}

const quote = (itens: QuoteItem[], fetch = fakeFetch(), cep = CEP, opts?: { strict?: boolean }) =>
  quoteCart(payload, { cep, itens }, { fetch, melhorEnvio, viaCepBaseUrl: VIACEP, now: NOW }, opts)
/** Cotação do pagamento: toda linha precisa ser cotável. */
const strictQuote = (itens: QuoteItem[], fetch = fakeFetch()) =>
  quote(itens, fetch, CEP, { strict: true })

const errorLog = () => vi.spyOn(console, 'error').mockImplementation(() => {})
/**
 * Tudo o que foi ao registro, por dentro: o `JSON.stringify` não vê a mensagem de um `Error`
 * nem o que não é enumerável, e o CEP ou a chave passariam escondidos ali.
 */
const logged = (spy: ReturnType<typeof errorLog>) =>
  inspect(spy.mock.calls, { depth: 12, breakLength: Infinity, showHidden: true })

beforeAll(async () => {
  payload = await getPayload({ config })
  before = await payload.findGlobal({ slug: 'shipping', depth: 0, overrideAccess: true })
  photo = await fakeMedia(payload, 'Foto do frete de teste')

  ids.published = await product('publicada')
  ids.draft = await product('rascunho', { _status: 'draft' })
  ids.trashed = await product('lixeira')
  await trash('products', ids.trashed)
  // Publicados sem preço ou sem peso: a validação de publicar recusa, só o banco direto aceita.
  ids.noPrice = await product('sem-preco')
  await payload.db.updateOne({
    collection: 'products',
    id: ids.noPrice,
    data: { priceInBRLEnabled: false },
  })
  ids.noSize = await product('sem-medidas')
  await payload.db.updateOne({ collection: 'products', id: ids.noSize, data: { weight: null } })

  const type = await payload.create({
    collection: 'variantTypes',
    data: { name: `tamanho-frete-${stamp}`, label: 'Tamanho' },
    context,
  })
  const option = async (value: string) =>
    (
      await payload.create({
        collection: 'variantOptions',
        data: { variantType: type.id, label: value.toUpperCase(), value },
        context,
      })
    ).id
  const [small, medium, large] = [await option('p'), await option('m'), await option('g')]
  ids.withVariants = await product('com-variacao', {
    enableVariants: true,
    variantTypes: [type.id],
    inventory: 0,
  })
  ids.variant = await variant(small)
  ids.draftVariant = await variant(medium, { _status: 'draft' })
  ids.trashedVariant = await variant(large)
  await trash('variants', ids.trashedVariant)
})

beforeEach(async () => {
  await saveSettings()
})

afterEach(() => {
  vi.restoreAllMocks()
})

// o global é um só no banco de teste: devolve o que estava lá (nunca salvo: sem linha)
afterAll(async () => {
  if (!before.createdAt) await deleteShippingRow()
  else {
    const { originCep, handlingDays, services } = before
    await payload.db.updateGlobal({ slug: 'shipping', data: { originCep, handlingDays, services } })
  }
  await deleteDocsCreatedSince(startedAt)
})

describe('quoteCart: o que vai ao Melhor Envio', () => {
  test('preço e peso vêm do banco, não do pedido (campos extras ignorados)', async () => {
    const fetch = fakeFetch()
    const extras = { precoCentavos: 1, peso: 1, altura: 1 } as unknown as QuoteItem
    await quote(
      [
        { ...extras, produto: ids.published, quantidade: 2 },
        { ...extras, produto: ids.withVariants, variacao: ids.variant, quantidade: 1 },
      ],
      fetch,
    )
    const body = melhorEnvioBody(fetch)
    expect(body.from).toEqual({ postal_code: '09010000' })
    expect(body.to).toEqual({ postal_code: CEP })
    expect(body.products).toEqual([
      expect.objectContaining({
        weight: 0.35,
        height: 15,
        width: 6,
        length: 6,
        insurance_value: 29.9,
        quantity: 2,
      }),
      expect.objectContaining({
        weight: 0.2,
        height: 4,
        width: 12,
        length: 17,
        insurance_value: 9.9,
        quantity: 1,
      }),
    ])
  })

  test('rascunho e lixeira fora (produto e variação)', async () => {
    const fetch = fakeFetch()
    await quote(
      [
        { produto: ids.published, quantidade: 1 },
        { produto: ids.draft, quantidade: 1 },
        { produto: ids.trashed, quantidade: 1 },
        { produto: ids.withVariants, variacao: ids.draftVariant, quantidade: 1 },
        { produto: ids.withVariants, variacao: ids.trashedVariant, quantidade: 1 },
      ],
      fetch,
    )
    expect(melhorEnvioBody(fetch).products).toEqual([
      expect.objectContaining({ insurance_value: 29.9, quantity: 1 }),
    ])
  })

  test('não vendável fica fora: sem preço, acima do estoque, variação faltando ou de outro produto', async () => {
    const fetch = fakeFetch()
    await quote(
      [
        { produto: ids.withVariants, variacao: ids.variant, quantidade: 1 },
        { produto: ids.noPrice, quantidade: 1 },
        { produto: ids.published, quantidade: 5 },
        { produto: ids.withVariants, quantidade: 1 },
        { produto: ids.published, variacao: ids.variant, quantidade: 1 },
      ],
      fetch,
    )
    expect(melhorEnvioBody(fetch).products).toEqual([
      expect.objectContaining({ insurance_value: 9.9, quantity: 1 }),
    ])
  })

  test('itens repetidos somam a quantidade', async () => {
    const fetch = fakeFetch()
    await quote(
      [
        { produto: ids.published, quantidade: 1 },
        { produto: ids.published, quantidade: 2 },
      ],
      fetch,
    )
    expect(melhorEnvioBody(fetch).products).toEqual([
      expect.objectContaining({ insurance_value: 29.9, quantity: 3 }),
    ])
  })

  test('itens repetidos acima do estoque somados ficam fora (sem vendável: erro itens)', async () => {
    const fetch = fakeFetch()
    const result = await quote(
      [
        { produto: ids.published, quantidade: 3 },
        { produto: ids.published, quantidade: 2 },
      ],
      fetch,
    )
    expect(result).toEqual({ ok: false, erro: 'itens' })
    expect(fetch).not.toHaveBeenCalled()
  })

  test('sem item vendável: erro itens, sem chamar ViaCEP nem Melhor Envio', async () => {
    const fetch = fakeFetch()
    const result = await quote(
      [
        { produto: ids.draft, quantidade: 1 },
        { produto: ids.trashed, quantidade: 1 },
        { produto: 999_999_999, quantidade: 1 },
      ],
      fetch,
    )
    expect(result).toEqual({ ok: false, erro: 'itens' })
    expect(fetch).not.toHaveBeenCalled()
  })

  test('serviço desligado no painel não vai ao Melhor Envio', async () => {
    await saveSettings({ services: ['sedex'] })
    const fetch = fakeFetch({ me: () => json([service(2)]) })
    const result = await quote([{ produto: ids.published, quantidade: 1 }], fetch)
    expect(melhorEnvioBody(fetch).services).toBe('2')
    expect(result.ok && result.body.opcoes.map((o) => o.servico)).toEqual(['sedex'])
  })
})

describe('quoteCart: mesmo item em várias linhas', () => {
  test('mesmo item em duas linhas soma por stockKeyOf (variação: um pacote só)', async () => {
    const fetch = fakeFetch()
    const variantLine = { produto: ids.withVariants, variacao: ids.variant, quantidade: 1 }
    await quote([variantLine, variantLine], fetch)
    expect(melhorEnvioBody(fetch).products).toEqual([
      expect.objectContaining({ insurance_value: 9.9, quantity: 2 }),
    ])
  })

  test('mesmo item em duas linhas acima do estoque somado: as duas ficam fora', async () => {
    const fetch = fakeFetch()
    const result = await quote(
      [
        { produto: ids.published, quantidade: 1 },
        { produto: ids.withVariants, variacao: ids.variant, quantidade: 1 },
        { produto: ids.withVariants, variacao: ids.variant, quantidade: 2 },
      ],
      fetch,
    )
    expect(result.ok).toBe(true)
    expect(melhorEnvioBody(fetch).products).toEqual([
      expect.objectContaining({ insurance_value: 29.9, quantity: 1 }),
    ])
  })
})

describe('quoteCart strict (pagamento): toda linha cotada', () => {
  test('strict com tudo vendável: cota todas as linhas', async () => {
    const fetch = fakeFetch()
    const result = await strictQuote(
      [
        { produto: ids.published, quantidade: 2 },
        { produto: ids.withVariants, variacao: ids.variant, quantidade: 1 },
      ],
      fetch,
    )
    expect(result.ok).toBe(true)
    expect(melhorEnvioBody(fetch).products).toHaveLength(2)
  })

  test.each<[string, () => QuoteItem]>([
    ['linha em rascunho', () => ({ produto: ids.draft, quantidade: 1 })],
    ['produto na lixeira', () => ({ produto: ids.trashed, quantidade: 1 })],
    ['produto que não existe', () => ({ produto: 999_999_999, quantidade: 1 })],
    ['sem preço', () => ({ produto: ids.noPrice, quantidade: 1 })],
    [
      'acima do estoque',
      () => ({ produto: ids.withVariants, variacao: ids.variant, quantidade: 3 }),
    ],
    [
      'variação em rascunho',
      () => ({ produto: ids.withVariants, variacao: ids.draftVariant, quantidade: 1 }),
    ],
    ['variação faltando', () => ({ produto: ids.withVariants, quantidade: 1 })],
    [
      'variação de outro produto',
      () => ({ produto: ids.published, variacao: ids.variant, quantidade: 1 }),
    ],
  ])('strict: %s → itens, sem chamar ViaCEP nem Melhor Envio', async (_, bad) => {
    const fetch = fakeFetch()
    const result = await strictQuote([{ produto: ids.published, quantidade: 1 }, bad()], fetch)
    expect(result).toEqual({ ok: false, erro: 'itens' })
    expect(fetch).not.toHaveBeenCalled()
  })

  test('strict: mesmo item em duas linhas acima do estoque somado → itens', async () => {
    const fetch = fakeFetch()
    const variantLine = { produto: ids.withVariants, variacao: ids.variant, quantidade: 2 }
    const result = await strictQuote(
      [{ produto: ids.published, quantidade: 1 }, variantLine, { ...variantLine, quantidade: 1 }],
      fetch,
    )
    expect(result).toEqual({ ok: false, erro: 'itens' })
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('quoteCart: a resposta', () => {
  test('cidade do ViaCEP, dias para postar e opções por preço, com prazo e "chega até"', async () => {
    const result = await quote([{ produto: ids.published, quantidade: 1 }])
    expect(result).toEqual({
      ok: true,
      unconfirmed: [],
      body: {
        local: { cidade: 'São Paulo', uf: 'SP' },
        diasPostagem: 2,
        opcoes: [
          {
            servico: 'sedex',
            transportadora: 'Correios',
            nome: 'SEDEX',
            precoCentavos: 994,
            prazoMin: 3,
            prazoMax: 4,
            chegaAte: '2026-11-19',
          },
          {
            servico: 'pac',
            transportadora: 'Correios',
            nome: 'PAC',
            precoCentavos: 1827,
            prazoMin: 7,
            prazoMax: 9,
            // 20/11 (feriado) e o fim de semana pulados
            chegaAte: '2026-11-27',
          },
        ],
      },
    })
  })

  test('local traz rua e bairro do ViaCEP quando ele os tem (a Entrega preenche)', async () => {
    const result = await quote(
      [{ produto: ids.published, quantidade: 1 }],
      fakeFetch({
        viaCep: () =>
          json({
            cep: '01310-930',
            logradouro: 'Avenida Paulista',
            bairro: 'Bela Vista',
            localidade: 'São Paulo',
            uf: 'SP',
          }),
      }),
    )
    expect(result.ok && result.body.local).toEqual({
      cidade: 'São Paulo',
      uf: 'SP',
      rua: 'Avenida Paulista',
      bairro: 'Bela Vista',
    })
  })

  test('prazo soma handlingDays e chegaAte = addBusinessDays(hoje, prazoMax)', async () => {
    await saveSettings({ handlingDays: 0 })
    const result = await quote([{ produto: ids.published, quantidade: 1 }])
    if (!result.ok) throw new Error('cotação falhou')
    expect(result.body.diasPostagem).toBe(0)
    for (const option of result.body.opcoes) {
      expect(option.chegaAte).toBe(saoPauloDayKey(addBusinessDays(NOW, option.prazoMax)))
    }
    expect(result.body.opcoes.map((o) => [o.prazoMin, o.prazoMax])).toEqual([
      [1, 2],
      [5, 7],
    ])
  })

  test('ViaCEP e Melhor Envio em paralelo', async () => {
    let meStarted: () => void = () => {}
    const started = new Promise<void>((resolve) => (meStarted = resolve))
    const fetch = fakeFetch({
      // O ViaCEP só responde depois que o Melhor Envio já foi chamado.
      viaCep: async () => {
        await Promise.race([
          started,
          new Promise((_, reject) => setTimeout(() => reject(new Error('em série')), 1000)),
        ])
        return santoAndre()
      },
      me: () => {
        meStarted()
        return bothServices()
      },
    })
    errorLog()
    const result = await quote([{ produto: ids.published, quantidade: 1 }], fetch)
    expect(result.ok && result.body.local).toEqual({ cidade: 'São Paulo', uf: 'SP' })
  })

  test('ViaCEP fora: local null e a cotação segue', async () => {
    const spy = errorLog()
    const result = await quote(
      [{ produto: ids.published, quantidade: 1 }],
      fakeFetch({ viaCep: () => json({}, 500) }),
    )
    expect(result.ok && result.body.local).toBeNull()
    expect(result.ok && result.body.opcoes).toHaveLength(2)
    expect(logged(spy)).not.toContain(CEP)
    expect(logged(spy)).not.toContain(melhorEnvio.token)
  })

  // CEP novo ainda fora da base do ViaCEP: se o Melhor Envio entrega, a venda segue.
  test('CEP que o ViaCEP não acha, mas o Melhor Envio entrega: local null e as opções', async () => {
    const result = await quote(
      [{ produto: ids.published, quantidade: 1 }],
      fakeFetch({ viaCep: () => json({ erro: 'true' }) }),
    )
    expect(result.ok && result.body.local).toBeNull()
    expect(result.ok && result.body.opcoes.map(({ servico }) => servico)).toEqual(['sedex', 'pac'])
  })

  test('CEP que o ViaCEP não acha e nenhum serviço atende: naoEncontrado', async () => {
    const spy = errorLog()
    const result = await quote(
      [{ produto: ids.published, quantidade: 1 }],
      fakeFetch({
        viaCep: () => json({ erro: 'true' }),
        me: () => json([service(1, { error: 'x' }), service(2, { error: 'x' })]),
      }),
    )
    expect(result).toEqual({ ok: false, erro: 'naoEncontrado', unconfirmed: ['pac', 'sedex'] })
    expect(logged(spy)).not.toContain(CEP)
    expect(logged(spy)).not.toContain(melhorEnvio.token)
  })

  // Decisão do dono (03/12/2026): sem a resposta do Melhor Envio não dá para dizer que o CEP
  // não existe (pode ser um CEP novo, fora da base do ViaCEP): "tente de novo", não "confira".
  test('CEP que o ViaCEP não acha e o Melhor Envio está fora: indisponivel ("agora não"), sem o CEP no log', async () => {
    const spy = errorLog()
    const result = await quote(
      [{ produto: ids.published, quantidade: 1 }],
      fakeFetch({ viaCep: () => json({ erro: 'true' }), me: () => json({ message: 'x' }, 500) }),
    )
    expect(result).toEqual({ ok: false, erro: 'indisponivel' })
    expect(logged(spy)).not.toContain(CEP)
    expect(logged(spy)).not.toContain(melhorEnvio.token)
  })

  test('strict (pagamento): CEP que o ViaCEP não acha e o Melhor Envio fora → indisponivel ("agora não")', async () => {
    errorLog()
    const result = await strictQuote(
      [{ produto: ids.published, quantidade: 1 }],
      fakeFetch({ viaCep: () => json({ erro: 'true' }), me: () => json({ message: 'x' }, 500) }),
    )
    expect(result).toEqual({ ok: false, erro: 'indisponivel' })
  })

  // O ViaCEP fora não muda o que o Melhor Envio diz: sem cidade, com a resposta dele.
  test('ViaCEP fora e nenhum serviço atende: opcoes vazia ("não entregamos"), sem cidade', async () => {
    errorLog()
    const result = await quote(
      [{ produto: ids.published, quantidade: 1 }],
      fakeFetch({
        viaCep: () => json({}, 500),
        me: () => json([service(1, { error: 'x' }), service(2, { error: 'x' })]),
      }),
    )
    expect(result).toMatchObject({ ok: true, body: { local: null, opcoes: [] } })
  })

  test('ViaCEP fora e o Melhor Envio fora: indisponivel ("agora não")', async () => {
    errorLog()
    const result = await quote(
      [{ produto: ids.published, quantidade: 1 }],
      fakeFetch({ viaCep: () => json({}, 500), me: () => json({ message: 'x' }, 500) }),
    )
    expect(result).toEqual({ ok: false, erro: 'indisponivel' })
  })

  test('strict (pagamento): CEP que o ViaCEP não acha e nenhum serviço atende → naoEncontrado', async () => {
    errorLog()
    const result = await strictQuote(
      [{ produto: ids.published, quantidade: 1 }],
      fakeFetch({
        viaCep: () => json({ erro: 'true' }),
        me: () => json([service(1, { error: 'x' }), service(2, { error: 'x' })]),
      }),
    )
    expect(result).toEqual({ ok: false, erro: 'naoEncontrado', unconfirmed: ['pac', 'sedex'] })
  })

  test('nenhum serviço atende o trecho: opcoes vazia ("não entregamos"), sem o CEP no log', async () => {
    const spy = errorLog()
    const result = await quote(
      [{ produto: ids.published, quantidade: 1 }],
      fakeFetch({
        me: () => json([service(1, { error: 'Trecho não atendido' }), service(2, { error: 'x' })]),
      }),
    )
    // `unconfirmed` fica fora do `body`: o pagamento o lê, a rota não o manda ao navegador.
    expect(result).toEqual({
      ok: true,
      unconfirmed: ['pac', 'sedex'],
      body: { local: { cidade: 'São Paulo', uf: 'SP' }, diasPostagem: 2, opcoes: [] },
    })
    expect(logged(spy)).not.toContain(CEP)
    expect(logged(spy)).not.toContain(melhorEnvio.token)
  })

  test.each([
    ['chave recusada', 401],
    ['fora do ar', 500],
    ['com o limite de chamadas da conta atingido', 429],
    ['recusando o dado', 422],
  ])('Melhor Envio %s: indisponivel', async (_, status) => {
    const spy = errorLog()
    const result = await quote(
      [{ produto: ids.published, quantidade: 1 }],
      fakeFetch({ me: () => json({ message: 'x' }, status) }),
    )
    expect(result).toEqual({ ok: false, erro: 'indisponivel' })
    expect(logged(spy)).not.toContain(CEP)
    expect(logged(spy)).not.toContain(melhorEnvio.token)
  })
})

describe('quoteCart: painel e cadastro incompletos', () => {
  test('CEP de origem vazio (global nunca salvo): indisponivel, com log, sem chamar ninguém', async () => {
    await deleteShippingRow()
    const spy = errorLog()
    const fetch = fakeFetch()
    const result = await quote([{ produto: ids.published, quantidade: 1 }], fetch)
    expect(result).toEqual({ ok: false, erro: 'indisponivel' })
    expect(fetch).not.toHaveBeenCalled()
    expect(spy).toHaveBeenCalledWith('Frete: CEP de origem não configurado no painel')
    expect(logged(spy)).not.toContain(CEP)
    expect(logged(spy)).not.toContain(melhorEnvio.token)
  })

  test('item vendável sem peso ou medidas: indisponivel, com o id no log, sem chamar ninguém', async () => {
    const spy = errorLog()
    const fetch = fakeFetch()
    const result = await quote(
      [
        { produto: ids.published, quantidade: 1 },
        { produto: ids.noSize, quantidade: 1 },
      ],
      fetch,
    )
    expect(result).toEqual({ ok: false, erro: 'indisponivel' })
    expect(fetch).not.toHaveBeenCalled()
    expect(logged(spy)).toContain(`produto ${ids.noSize}`)
    expect(logged(spy)).not.toContain(CEP)
    expect(logged(spy)).not.toContain(melhorEnvio.token)
  })

  // Vazio e zero, nos 4 campos, no produto e na variação: qualquer um faltando para a cotação.
  describe.each([
    [
      'produto',
      'products',
      () => ids.published,
      () => ({ produto: ids.published }),
      { weight: 350, height: 15, width: 6, length: 6 },
    ],
    [
      'variação',
      'variants',
      () => ids.variant,
      () => ({ produto: ids.withVariants, variacao: ids.variant }),
      { weight: 200, height: 4, width: 12, length: 17 },
    ],
  ] as const)('%s sem peso ou medidas', (label, collection, id, line, sizes) => {
    // A validação de publicar recusa: só o banco direto grava.
    const write = (data: Partial<Record<keyof typeof sizes, number | null>>) =>
      payload.db.updateOne({ collection, id: id(), data })
    // As medidas de volta: os outros testes do arquivo cotam com elas.
    afterEach(() => write(sizes))

    test.each(
      (['weight', 'height', 'width', 'length'] as const).flatMap((field) => [
        [field, null] as const,
        [field, 0] as const,
      ]),
    )('%s = %s → indisponivel, com o id no log, sem chamar ninguém', async (field, value) => {
      await write({ [field]: value })
      const spy = errorLog()
      const fetch = fakeFetch()
      const result = await quote([{ ...line(), quantidade: 1 }], fetch)
      expect(result).toEqual({ ok: false, erro: 'indisponivel' })
      expect(fetch).not.toHaveBeenCalled()
      expect(spy).toHaveBeenCalledExactlyOnceWith(`Frete: ${label} ${id()} sem peso ou medidas`)
    })
  })
})

/**
 * O frete parado por causa que não passa sozinha avisa o dono por e-mail, pela fila: 1 vez por
 * dia por causa (e por produto), só na loja no ar. Queda passageira não avisa.
 */
describe('quoteCart: aviso ao dono quando o frete para', () => {
  const one = () => [{ produto: ids.published, quantidade: 1 }]
  const refusing = (status: number) => fakeFetch({ me: () => json({ message: 'x' }, status) })
  const cleanup = async () => {
    resetRateLimiters()
    await (payload.db as unknown as PostgresAdapter).drizzle.execute(
      sql`delete from rate_limits where key like 'shippingAlarm:%'`,
    )
    await clearPaymentJobs(payload)
  }
  const live = () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://www.setetoco.com.br')
  }
  beforeEach(async () => {
    await cleanup()
    errorLog()
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await cleanup()
  })

  test('token recusado: 1 aviso na fila, e o segundo no mesmo dia não põe outro', async () => {
    live()
    expect(await quote(one(), refusing(401))).toEqual({ ok: false, erro: 'indisponivel' })
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'frete-token' }])
    await quote(one(), refusing(403))
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'frete-token' }])
  })

  test('limite de chamadas da conta (429): 1 aviso', async () => {
    live()
    await quote(one(), refusing(429))
    await quote(one(), refusing(429))
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'frete-limite' }])
  })

  test('CEP de origem vazio: 1 aviso', async () => {
    live()
    await deleteShippingRow()
    await quote(one())
    await quote(one())
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'frete-sem-origem' }])
  })

  test('produtos e variação sem medidas: um aviso para cada, com o número, e nenhum repetido', async () => {
    live()
    const weigh = (collection: 'products' | 'variants', id: number, weight: number | null) =>
      payload.db.updateOne({ collection, id, data: { weight } })
    await weigh('variants', ids.variant, null)
    await weigh('products', ids.published, null)
    try {
      const lines = [
        { produto: ids.noSize, quantidade: 1 },
        { produto: ids.withVariants, variacao: ids.variant, quantidade: 1 },
        { produto: ids.published, quantidade: 1 },
      ]
      for (const line of [...lines, ...lines]) await quote([line])
    } finally {
      await weigh('variants', ids.variant, 200)
      await weigh('products', ids.published, 350)
    }
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'produto-sem-medidas', product: ids.noSize },
      { kind: 'variacao-sem-medidas', product: ids.withVariants, variant: ids.variant },
      { kind: 'produto-sem-medidas', product: ids.published },
    ])
  })

  test('dois produtos sem medidas no mesmo carrinho: os dois avisam, não só o 1º', async () => {
    live()
    await payload.db.updateOne({
      collection: 'products',
      id: ids.published,
      data: { weight: null },
    })
    try {
      expect(
        await quote([
          { produto: ids.noSize, quantidade: 1 },
          { produto: ids.published, quantidade: 1 },
        ]),
      ).toEqual({ ok: false, erro: 'indisponivel' })
    } finally {
      await payload.db.updateOne({
        collection: 'products',
        id: ids.published,
        data: { weight: 350 },
      })
    }
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'produto-sem-medidas', product: ids.noSize },
      { kind: 'produto-sem-medidas', product: ids.published },
    ])
  })

  // Com a causa de pé, toda cotação da loja passa pelo aviso: quem já avisou hoje fica sabendo
  // pela memória do servidor, sem uma ida ao banco por cotação. Sem a marca no banco, a 2ª só
  // não avisa de novo se nem foi olhar.
  test('depois do 1º aviso, o servidor não volta ao banco para saber que já avisou', async () => {
    live()
    await quote(one(), refusing(401))
    await (payload.db as unknown as PostgresAdapter).drizzle.execute(
      sql`delete from rate_limits where key like 'shippingAlarm:%'`,
    )
    await quote(one(), refusing(401))
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'frete-token' }])
  })

  // 1 vez por dia, e não por hora como os outros alarmes: o número fica escrito aqui.
  test('a janela de cada aviso do frete é de 24 horas', () => {
    expect(LIMITS.shippingAlarm).toEqual({ points: 1, duration: 86_400 })
  })

  test('uma causa não cala a outra', async () => {
    live()
    await quote(one(), refusing(401))
    await quote(one(), refusing(429))
    await quote([{ produto: ids.noSize, quantidade: 1 }])
    expect((await queuedOwnerAlerts(payload)).map(({ kind }) => kind)).toEqual([
      'frete-token',
      'frete-limite',
      'produto-sem-medidas',
    ])
  })

  test.each([
    ['Melhor Envio fora do ar (500)', () => refusing(500)],
    ['dado recusado (422)', () => refusing(422)],
    ['rede fora', () => fakeFetch({ me: () => Promise.reject(new TypeError('fetch failed')) })],
    [
      'nenhum serviço atende',
      () => fakeFetch({ me: () => json([service(1, { error: 'x' }), service(2, { error: 'x' })]) }),
    ],
    ['cotação que deu certo', () => fakeFetch()],
  ])('%s: nenhum aviso', async (_, make) => {
    live()
    await quote(one(), make())
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  test('fora da loja no ar (desenvolvimento, testes): nenhum aviso', async () => {
    await quote(one(), refusing(401))
    await quote([{ produto: ids.noSize, quantidade: 1 }])
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  test('o aviso que não entra na fila não muda a resposta da cotação', async () => {
    live()
    vi.spyOn(payload.jobs, 'queue').mockRejectedValue(new Error('fila fora'))
    expect(await quote(one(), refusing(401))).toEqual({ ok: false, erro: 'indisponivel' })
  })
})
