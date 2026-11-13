import type { ArrayField, Field, GlobalAfterChangeHook, Payload } from 'payload'
import { getPayload, ValidationError } from 'payload'
import { revalidateTag } from 'next/cache'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { adminOnly } from '@/access/adminOnly'
import { Catalog } from '@/globals/Catalog'
import { getCatalogSettings } from '@/lib/catalog/getCatalogSettings'
import {
  DEFAULT_PRICE_LIMITS,
  normalizeTerm,
  priceRanges,
  validatePriceLimits,
  validateSynonymGroups,
} from '@/lib/catalog/settings'
import { formatBRLWhole } from '@/lib/locale'
import type { Catalog as CatalogDoc } from '@/payload-types'
import config from '@/payload.config'

/**
 * Etapa 7, tarefa 3: o global "Catálogo" guarda os limites das faixas de preço
 * (reais inteiros, crescentes) e os grupos de sinônimos da busca. Os rótulos
 * das faixas saem do Intl pt-BR, não são digitados.
 */

/** O Intl pt-BR põe espaço não separável (U+00A0) depois de "R$". */
const nbspToSpace = (text: string) => text.replace(/ /g, ' ')
const plainLabels = <T extends { label: string }>(ranges: T[]) =>
  ranges.map((range) => ({ ...range, label: nbspToSpace(range.label) }))

const DEFAULT_RANGES = [
  { id: 'ate-50', label: 'Até R$ 50', minCents: 0, maxCents: 5000 },
  { id: '50-100', label: 'R$ 50 a R$ 100', minCents: 5000, maxCents: 10000 },
  { id: '100-200', label: 'R$ 100 a R$ 200', minCents: 10000, maxCents: 20000 },
  { id: '200-mais', label: 'Acima de R$ 200', minCents: 20000, maxCents: null },
]

describe('formatBRLWhole', () => {
  test('reais inteiros, sem centavos', () => {
    expect(nbspToSpace(formatBRLWhole(50))).toBe('R$ 50')
    expect(nbspToSpace(formatBRLWhole(1000))).toBe('R$ 1.000')
  })
})

describe('priceRanges', () => {
  test('50, 100, 200 viram as 4 faixas do protótipo (máximo incluído, mínimo excluído)', () => {
    expect(DEFAULT_PRICE_LIMITS).toEqual([50, 100, 200])
    expect(plainLabels(priceRanges([50, 100, 200]))).toEqual(DEFAULT_RANGES)
  })

  test('um limite só: duas faixas', () => {
    expect(plainLabels(priceRanges([80]))).toEqual([
      { id: 'ate-80', label: 'Até R$ 80', minCents: 0, maxCents: 8000 },
      { id: '80-mais', label: 'Acima de R$ 80', minCents: 8000, maxCents: null },
    ])
  })
})

describe('validatePriceLimits', () => {
  const COUNT = 'Informe de 1 a 5 limites.'
  const INTEGER = 'Cada limite deve ser um valor inteiro em reais, maior que zero.'
  const ORDER = 'Os limites devem estar em ordem crescente, sem repetir.'

  test.each([
    ['fora de ordem', [100, 50], ORDER],
    ['repetido', [50, 50], ORDER],
    ['zero', [0], INTEGER],
    ['negativo', [-10], INTEGER],
    ['com centavos', [1.5], INTEGER],
    ['vazio', [], COUNT],
    ['mais de 5', [1, 2, 3, 4, 5, 6], COUNT],
    ['não é lista', undefined, COUNT],
    ['texto', ['50'], INTEGER],
  ])('%s: a mensagem em pt-BR do motivo', (_, limits, message) => {
    expect(validatePriceLimits(limits)).toBe(message)
  })

  test.each([[[50]], [[50, 100, 200]], [[1, 2, 3, 4, 5]]])('%j: válido', (limits) => {
    expect(validatePriceLimits(limits)).toBe(true)
  })
})

describe('normalizeTerm', () => {
  test('minúsculas, sem acento, espaços colapsados', () => {
    expect(normalizeTerm('  Iemanjá   do  MAR ')).toBe('iemanja do mar')
    expect(normalizeTerm('Oxóssi')).toBe('oxossi')
  })
})

describe('validateSynonymGroups', () => {
  const group = (...terms: string[]) => ({ terms: terms.map((term) => ({ term })) })

  test('grupos válidos', () => {
    expect(validateSynonymGroups([])).toBe(true)
    expect(validateSynonymGroups([group('Iemanjá', 'Janaína'), group('Ogum', 'São Jorge')])).toBe(
      true,
    )
  })

  test('mesmo termo no grupo, sem acento e maiúsculas: mensagem com o termo repetido', () => {
    expect(validateSynonymGroups([group('Iemanjá', 'iemanja')])).toBe(
      'O termo "iemanja" aparece mais de uma vez nos sinônimos.',
    )
  })

  test('grupo com 1 termo só: mensagem', () => {
    expect(validateSynonymGroups([group('Ogum')])).toBe(
      'Cada grupo de sinônimos precisa de pelo menos 2 termos.',
    )
  })

  test('termo vazio: mensagem', () => {
    expect(validateSynonymGroups([group('Ogum', '   ')])).toBe(
      'Os termos dos sinônimos não podem ficar vazios.',
    )
  })

  test('termo repetido em dois grupos: mensagem (o termo como foi digitado, sem espaços nas pontas)', () => {
    expect(
      validateSynonymGroups([group('Ogum', 'São Jorge'), group('Oxóssi', ' sao jorge ')]),
    ).toBe('O termo "sao jorge" aparece mais de uma vez nos sinônimos.')
  })

  test('repetido como a busca vê (pontuação vira espaço): "Pomba-gira" = "Pomba Gira" = "pomba.gira"', () => {
    expect(
      validateSynonymGroups([group('Pomba-gira', 'Exu'), group('Pomba Gira', 'Bombogira')]),
    ).toBe('O termo "Pomba Gira" aparece mais de uma vez nos sinônimos.')
    expect(validateSynonymGroups([group('Pomba-gira', 'pomba.gira')])).toBe(
      'O termo "pomba.gira" aparece mais de uma vez nos sinônimos.',
    )
    // "Pombagira" (junto) é outra palavra para a busca: pode ficar no grupo
    expect(validateSynonymGroups([group('Pomba-gira', 'Pombagira')])).toBe(true)
  })
})

describe('global catalog: configuração', () => {
  const named = (fields: Field[], name: string) => {
    const found = fields.find((f) => 'name' in f && f.name === name)
    if (!found) throw new Error(`campo "${name}" não existe`)
    return found
  }

  test('rótulo e grupo "Catálogo", só o admin edita, leitura pública', () => {
    expect(Catalog).toMatchObject({
      slug: 'catalog',
      label: 'Catálogo',
      admin: { group: 'Catálogo' },
    })
    expect(Catalog.access?.update).toBe(adminOnly)
    expect(Catalog.access?.read?.({} as never)).toBe(true)
  })

  test('limites das faixas e sinônimos', () => {
    const limits = named(Catalog.fields, 'priceLimits') as ArrayField
    expect(limits).toMatchObject({ type: 'array', label: 'Limites das faixas de preço (R$)' })
    expect(named(limits.fields, 'value').type).toBe('number')
    const synonyms = named(Catalog.fields, 'synonyms') as ArrayField
    expect(synonyms).toMatchObject({ type: 'array', label: 'Sinônimos da busca' })
    const terms = named(synonyms.fields, 'terms') as ArrayField
    expect(named(terms.fields, 'term').type).toBe('text')
  })

  test('salvar limpa a tag "catalog" na hora, menos com disableRevalidate', () => {
    const hooks = Catalog.hooks?.afterChange ?? []
    expect(hooks).toHaveLength(1)
    const run = (context: Record<string, unknown>) =>
      hooks[0]!({
        doc: { id: 1 },
        previousDoc: {},
        req: { context },
      } as unknown as Parameters<GlobalAfterChangeHook>[0])
    try {
      run({})
      expect(revalidateTag).toHaveBeenCalledExactlyOnceWith('catalog', { expire: 0 })
      vi.mocked(revalidateTag).mockClear()
      run({ disableRevalidate: true })
      expect(revalidateTag).not.toHaveBeenCalled()
    } finally {
      vi.mocked(revalidateTag).mockClear()
    }
  })
})

describe('global catalog no banco de teste', () => {
  const context = { disableRevalidate: true }
  let payload: Payload
  let before: CatalogDoc

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    before = await payload.findGlobal({ slug: 'catalog', depth: 0 })
  })
  afterEach(() => vi.restoreAllMocks())
  // o global é um só no banco de teste: devolve o que estava lá. Sem limites
  // (global nunca salvo), a validação recusaria a lista vazia: grava direto no banco.
  afterAll(async () => {
    const data = { priceLimits: before.priceLimits ?? [], synonyms: before.synonyms ?? [] }
    if (data.priceLimits.length > 0) await payload.updateGlobal({ slug: 'catalog', data, context })
    else await payload.db.updateGlobal({ slug: 'catalog', data })
  })

  const limits = (...values: number[]) => values.map((value) => ({ value }))
  const errorOf = (promise: Promise<unknown>) =>
    promise.then(
      () => null,
      (e: unknown) => e,
    )

  test('limites fora de ordem: erro em pt-BR em priceLimits', async () => {
    const error = await errorOf(
      payload.updateGlobal({ slug: 'catalog', data: { priceLimits: limits(100, 50) }, context }),
    )
    expect(error).toBeInstanceOf(ValidationError)
    expect((error as ValidationError).data.errors).toEqual([
      expect.objectContaining({ path: 'priceLimits', message: validatePriceLimits([100, 50]) }),
    ])
  })

  test('sinônimo repetido: erro em pt-BR em synonyms', async () => {
    const error = await errorOf(
      payload.updateGlobal({
        slug: 'catalog',
        data: {
          priceLimits: limits(50),
          synonyms: [{ terms: [{ term: 'Iemanjá' }, { term: 'iemanja' }] }],
        },
        context,
      }),
    )
    expect(error).toBeInstanceOf(ValidationError)
    expect((error as ValidationError).data.errors).toEqual([
      expect.objectContaining({
        path: 'synonyms',
        message: 'O termo "iemanja" aparece mais de uma vez nos sinônimos.',
      }),
    ])
  })

  test('válido: getCatalogSettings devolve as faixas e os sinônimos', async () => {
    await payload.updateGlobal({
      slug: 'catalog',
      data: {
        priceLimits: limits(30, 90),
        synonyms: [{ terms: [{ term: 'Iemanjá' }, { term: 'Janaína' }] }],
      },
      context,
    })
    const settings = await getCatalogSettings()
    expect(plainLabels(settings.ranges)).toEqual([
      { id: 'ate-30', label: 'Até R$ 30', minCents: 0, maxCents: 3000 },
      { id: '30-90', label: 'R$ 30 a R$ 90', minCents: 3000, maxCents: 9000 },
      { id: '90-mais', label: 'Acima de R$ 90', minCents: 9000, maxCents: null },
    ])
    expect(settings.synonyms).toEqual([['Iemanjá', 'Janaína']])
  })

  test('global vazio: faixas padrão e nenhum sinônimo', async () => {
    await payload.db.updateGlobal({ slug: 'catalog', data: { priceLimits: [], synonyms: [] } })
    const settings = await getCatalogSettings()
    expect(plainLabels(settings.ranges)).toEqual(DEFAULT_RANGES)
    expect(settings.synonyms).toEqual([])
  })

  test('global ilegível: faixas padrão, nenhum sinônimo e console.error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(payload, 'findGlobal').mockRejectedValueOnce(new Error('banco fora do ar'))
    const settings = await getCatalogSettings()
    expect(plainLabels(settings.ranges)).toEqual(DEFAULT_RANGES)
    expect(settings.synonyms).toEqual([])
    expect(error).toHaveBeenCalled()
  })

  test('limites gravados inválidos (sem passar pela validação): faixas padrão e console.error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    // gravação direta no banco precisa do id de cada linha (a Local API o cria)
    const rows = limits(100, 50).map((row, i) => ({ ...row, id: `invalido-${i}` }))
    await payload.db.updateGlobal({ slug: 'catalog', data: { priceLimits: rows } })
    const settings = await getCatalogSettings()
    expect(plainLabels(settings.ranges)).toEqual(DEFAULT_RANGES)
    expect(error).toHaveBeenCalled()
  })
})
