import { describe, expect, test } from 'vitest'

import {
  defaultVariant,
  isAvailable,
  isBuyable,
  LEGACY_VARIANT_PARAM,
  VARIANT_PARAM,
  variantFromLegacyId,
  variantForChoice,
  variantFromParam,
  variantValue,
} from '@/lib/product/selection'
import type { PageVariant, ProductPageData, VariantGroup } from '@/lib/product/types'

/**
 * Escolha da variação na página de produto: `?variacao=<slug>_<slug>` (um slug
 * por grupo, na ordem dos grupos), o antigo `?variant=<id>` e a escolha padrão
 * (mais barata com estoque). Valor desconhecido nunca é erro: vira `null` e a
 * página abre na escolha padrão. E para onde vai o clique numa opção do seletor
 * (`variantForChoice`): toda variação comprável é alcançável.
 */

const COR: VariantGroup = {
  typeId: 1,
  label: 'Cor',
  options: [
    { id: 10, label: 'Verde', slug: 'verde' },
    { id: 11, label: 'Azul', slug: 'azul' },
  ],
}
const TAMANHO: VariantGroup = {
  typeId: 2,
  label: 'Tamanho',
  options: [
    { id: 20, label: 'Pequeno', slug: 'pequeno' },
    { id: 21, label: 'Grande', slug: 'grande' },
  ],
}

const variant = (id: number, overrides: Partial<PageVariant> = {}): PageVariant => ({
  id,
  optionIds: [10],
  cents: 2490,
  inventory: 3,
  sku: null,
  weightGrams: null,
  dimensionsCm: null,
  ...overrides,
})

const product = (overrides: Partial<ProductPageData> = {}): ProductPageData => ({
  id: 1,
  slug: 'vela-7-dias',
  title: 'Vela de 7 dias',
  isDraft: false,
  cents: 2490,
  hasVariants: true,
  inventory: 0,
  sku: null,
  groups: [COR],
  variants: [],
  gallery: [],
  category: null,
  materials: [],
  weightGrams: null,
  dimensionsCm: null,
  origin: null,
  safetyNotice: null,
  description: null,
  usageCare: null,
  meta: { title: null, description: null, image: null },
  ...overrides,
})

/** Cor × Tamanho: 4 variações, ids 1–4. */
const twoGroups = () =>
  product({
    groups: [COR, TAMANHO],
    variants: [
      variant(1, { optionIds: [10, 20] }),
      variant(2, { optionIds: [21, 10] }),
      variant(3, { optionIds: [11, 20] }),
      variant(4, { optionIds: [11, 21] }),
    ],
  })

describe('nomes dos parâmetros', () => {
  test('novo ?variacao e antigo ?variant', () => {
    expect(VARIANT_PARAM).toBe('variacao')
    expect(LEGACY_VARIANT_PARAM).toBe('variant')
  })
})

describe('isBuyable', () => {
  test('com preço e estoque: comprável', () => {
    expect(isBuyable(variant(1, { cents: 2490, inventory: 1 }))).toBe(true)
  })
  test('sem estoque ou sem preço: não comprável', () => {
    expect(isBuyable(variant(1, { inventory: 0 }))).toBe(false)
    expect(isBuyable(variant(1, { cents: null, inventory: 5 }))).toBe(false)
  })
})

/** A regra do selo, do botão de compra e do "em estoque" que o Google lê (JSON-LD). */
describe('isAvailable', () => {
  test('sem variação: quem decide é o estoque do produto', () => {
    expect(isAvailable(product({ hasVariants: false, inventory: 2 }), null)).toBe(true)
    expect(isAvailable(product({ hasVariants: false, inventory: 0 }), null)).toBe(false)
  })

  test('sem variação: uma variação antiga do cadastro não conta', () => {
    const old = variant(1, { cents: 2490, inventory: 5 })
    expect(isAvailable(product({ hasVariants: false, inventory: 0 }), old)).toBe(false)
  })

  test('com variação: quem decide é a variação (comprável), nunca o estoque do produto', () => {
    const withStock = product({ inventory: 9 })
    expect(isAvailable(product({ inventory: 0 }), variant(1, { inventory: 1 }))).toBe(true)
    expect(isAvailable(withStock, variant(1, { inventory: 0 }))).toBe(false)
    expect(isAvailable(withStock, variant(1, { cents: null, inventory: 5 }))).toBe(false)
  })

  test('com variação e nenhuma para mostrar (null): indisponível', () => {
    expect(isAvailable(product({ inventory: 9 }), null)).toBe(false)
  })
})

describe('defaultVariant', () => {
  test('a mais barata com estoque; esgotada mais barata fica de fora; empate → ordem do cadastro', () => {
    const data = product({
      groups: [COR],
      variants: [
        variant(1, { cents: 3000, inventory: 2 }),
        variant(2, { cents: 2000, inventory: 0 }),
        variant(3, { cents: 2500, inventory: 1 }),
        variant(4, { cents: 2500, inventory: 5 }),
      ],
    })
    expect(defaultVariant(data)?.id).toBe(3)
  })

  test('todas esgotadas → a mais barata com preço (página mostra "Esgotado")', () => {
    const data = product({
      variants: [
        variant(1, { cents: 3000, inventory: 0 }),
        variant(2, { cents: 2000, inventory: 0 }),
        variant(3, { cents: null, inventory: 5 }),
      ],
    })
    expect(defaultVariant(data)?.id).toBe(2)
  })

  test('nenhuma com preço → null', () => {
    const data = product({ variants: [variant(1, { cents: null }), variant(2, { cents: null })] })
    expect(defaultVariant(data)).toBeNull()
  })

  test('variações ligadas mas nenhuma publicada → null (Review Focus 1)', () => {
    expect(defaultVariant(product({ hasVariants: true, groups: [], variants: [] }))).toBeNull()
  })

  test('produto com variações desligadas → null, mesmo com variação nos dados', () => {
    const data = product({ hasVariants: false, variants: [variant(1)] })
    expect(defaultVariant(data)).toBeNull()
    expect(variantFromParam(data, 'verde')).toBeNull()
    expect(variantFromLegacyId(data, '1')).toBeNull()
  })

  test('variação com opção fora dos grupos (opção apagada) nunca é a escolha', () => {
    const data = product({
      variants: [variant(1, { optionIds: [99], cents: 1000 }), variant(2, { cents: 3000 })],
    })
    expect(defaultVariant(data)?.id).toBe(2)
  })

  test('produto sem nenhum grupo: variação sem opção nunca é a escolha (não há o que rotular)', () => {
    const data = product({ groups: [], variants: [variant(1, { optionIds: [] })] })
    expect(defaultVariant(data)).toBeNull()
    expect(variantFromLegacyId(data, '1')).toBeNull()
  })
})

describe('variantValue', () => {
  test('1 grupo: o slug da opção', () => {
    expect(variantValue([COR], variant(1, { optionIds: [11] }))).toBe('azul')
  })
  test('2 grupos: slugs na ordem dos grupos, unidos por _', () => {
    expect(variantValue([COR, TAMANHO], variant(1, { optionIds: [21, 10] }))).toBe('verde_grande')
  })
})

describe('variantFromParam', () => {
  test('acha a variação pelo valor (1 e 2 grupos)', () => {
    const one = product({
      variants: [variant(1, { optionIds: [10] }), variant(2, { optionIds: [11] })],
    })
    expect(variantFromParam(one, 'azul')?.id).toBe(2)
    expect(variantFromParam(twoGroups(), 'verde_grande')?.id).toBe(2)
    expect(variantFromParam(twoGroups(), 'azul_pequeno')?.id).toBe(3)
  })

  test('normaliza cada parte com o slug pt-BR (Verde, maiúscula e espaço)', () => {
    const one = product({ variants: [variant(1, { optionIds: [10] })] })
    expect(variantFromParam(one, 'Verde')?.id).toBe(1)
    expect(variantFromParam(twoGroups(), 'Verde_ Grande ')?.id).toBe(2)
  })

  test('repetido (array), ausente ou vazio → null (Review Focus 2)', () => {
    const data = twoGroups()
    expect(variantFromParam(data, ['verde_grande', 'azul_pequeno'])).toBeNull()
    expect(variantFromParam(data, undefined)).toBeNull()
    expect(variantFromParam(data, '')).toBeNull()
  })

  test('valor gigante → null, mesmo que normalizado coincidisse (Review Focus 2)', () => {
    const one = product({ variants: [variant(1, { optionIds: [10] })] })
    expect(variantFromParam(one, 'a'.repeat(500))).toBeNull()
    expect(variantFromParam(one, `verde${' '.repeat(300)}`)).toBeNull()
  })

  test('valor de opção renomeada (antigo) → null (Review Focus 3)', () => {
    const renamed: VariantGroup = {
      ...COR,
      options: [{ id: 10, label: 'Verde musgo', slug: 'verde-musgo' }],
    }
    const data = product({ groups: [renamed], variants: [variant(1, { optionIds: [10] })] })
    expect(variantFromParam(data, 'verde')).toBeNull()
    expect(variantFromParam(data, 'verde-musgo')?.id).toBe(1)
  })

  test('combinação inexistente ou partes demais/de menos → null', () => {
    const data = product({
      groups: [COR, TAMANHO],
      variants: [variant(1, { optionIds: [10, 20] })],
    })
    expect(variantFromParam(data, 'verde_grande')).toBeNull()
    expect(variantFromParam(data, 'verde')).toBeNull()
    expect(variantFromParam(data, 'verde_pequeno_azul')).toBeNull()
    expect(variantFromParam(data, 'verde__pequeno')).toBeNull()
  })

  test('variação com opção fora dos grupos (opção apagada) → null', () => {
    const data = product({ variants: [variant(1, { optionIds: [10, 99] })] })
    expect(variantFromParam(data, 'verde')).toBeNull()
  })
})

describe('variantFromLegacyId', () => {
  const data = product({
    variants: [variant(7, { optionIds: [10] }), variant(8, { optionIds: [99] })],
  })

  test("'7' acha pelo id", () => {
    expect(variantFromLegacyId(data, '7')?.id).toBe(7)
  })

  test("'abc', vazio, array, ausente ou id desconhecido → null", () => {
    expect(variantFromLegacyId(data, 'abc')).toBeNull()
    expect(variantFromLegacyId(data, '')).toBeNull()
    expect(variantFromLegacyId(data, ['7'])).toBeNull()
    expect(variantFromLegacyId(data, undefined)).toBeNull()
    expect(variantFromLegacyId(data, '70')).toBeNull()
    expect(variantFromLegacyId(data, '7.0')).toBeNull()
  })

  test('variação com opção fora dos grupos (opção apagada) → null', () => {
    expect(variantFromLegacyId(data, '8')).toBeNull()
  })
})

describe('variantForChoice', () => {
  const [VERDE, AZUL] = [10, 11]
  const [PEQUENO, GRANDE] = [20, 21]
  const verdePequeno = variant(1, { optionIds: [VERDE, PEQUENO] })
  const verdeGrande = variant(2, { optionIds: [GRANDE, VERDE] })
  const azulPequeno = variant(3, { optionIds: [AZUL, PEQUENO] })
  const azulGrande = variant(4, { optionIds: [AZUL, GRANDE] })
  const groups = [COR, TAMANHO]
  const soldOut = (item: PageVariant): PageVariant => ({ ...item, inventory: 0 })

  test('a combinação exata (opção + escolhas dos outros grupos) comprável ganha, mesmo de uma mais barata', () => {
    const cheaper = { ...azulGrande, cents: 990 }
    const data = { groups, variants: [verdePequeno, verdeGrande, cheaper, azulPequeno] }
    expect(variantForChoice(data, verdePequeno, AZUL)).toBe(azulPequeno)
    expect(variantForChoice(data, verdePequeno, GRANDE)).toBe(verdeGrande)
    // a opção já escolhida leva à própria variação
    expect(variantForChoice(data, verdePequeno, VERDE)).toBe(verdePequeno)
  })

  test('só Verde/Pequeno e Azul/Grande: "Azul" e "Grande" levam a Azul/Grande (troca o outro grupo)', () => {
    const data = { groups, variants: [verdePequeno, azulGrande] }
    expect(variantForChoice(data, verdePequeno, AZUL)).toBe(azulGrande)
    expect(variantForChoice(data, verdePequeno, GRANDE)).toBe(azulGrande)
    expect(variantForChoice(data, azulGrande, VERDE)).toBe(verdePequeno)
  })

  test('meio sem estoque (Azul/Pequeno e Verde/Grande): Azul/Grande segue alcançável', () => {
    const data = {
      groups,
      variants: [verdePequeno, soldOut(azulPequeno), soldOut(verdeGrande), azulGrande],
    }
    expect(variantForChoice(data, verdePequeno, AZUL)).toBe(azulGrande)
    expect(variantForChoice(data, verdePequeno, GRANDE)).toBe(azulGrande)
  })

  /** Clica as opções do alvo na ordem dos grupos, como o cliente faria; devolve onde parou. */
  const clickInGroupOrder = (
    data: { groups: VariantGroup[]; variants: PageVariant[] },
    start: PageVariant,
    target: PageVariant,
  ): PageVariant =>
    data.groups.reduce((current, group) => {
      const choice = group.options.find((option) => target.optionIds.includes(option.id))
      const next = choice ? variantForChoice(data, current, choice.id) : null
      // só a comprável é escolhida; qualquer outra coisa deixa a escolha onde está
      return next && isBuyable(next) ? next : current
    }, start)

  describe('3 grupos, sem a combinação exata', () => {
    const MATERIAL: VariantGroup = {
      typeId: 3,
      label: 'Material',
      options: [
        { id: 30, label: 'Parafina', slug: 'parafina' },
        { id: 31, label: 'Cera', slug: 'cera' },
        { id: 32, label: 'Soja', slug: 'soja' },
      ],
    }
    const [PARAFINA, CERA, SOJA] = [30, 31, 32]
    const three = [COR, TAMANHO, MATERIAL]
    const selected = variant(1, { optionIds: [VERDE, PEQUENO, PARAFINA] })

    test('guarda a escolha do grupo que vem antes, mesmo com outra mais barata', () => {
      const keepsNothing = variant(2, { optionIds: [AZUL, GRANDE, CERA], cents: 990 })
      const keepsMaterial = variant(3, { optionIds: [AZUL, GRANDE, PARAFINA], cents: 4000 })
      const keepsSize = variant(4, { optionIds: [AZUL, PEQUENO, CERA], cents: 5000 })
      const data = { groups: three, variants: [selected, keepsNothing, keepsMaterial, keepsSize] }
      // "Azul": Tamanho (2º grupo) pesa antes de Material (3º): fica o Pequeno
      expect(variantForChoice(data, selected, AZUL)).toBe(keepsSize)
      // sem a que guarda o Tamanho, vale a que guarda o Material
      const withoutSize = { groups: three, variants: [selected, keepsNothing, keepsMaterial] }
      expect(variantForChoice(withoutSize, selected, AZUL)).toBe(keepsMaterial)
    })

    test('a ordem é a dos grupos, não a das opções na variação nem a do cadastro', () => {
      const keepsSize = variant(2, { optionIds: [CERA, PEQUENO, AZUL], cents: 5000 })
      const keepsColor = variant(3, { optionIds: [CERA, GRANDE, VERDE], cents: 6000 })
      const data = { groups: three, variants: [selected, keepsSize, keepsColor] }
      // "Cera": Cor (1º grupo) pesa antes de Tamanho (2º): fica a Verde
      expect(variantForChoice(data, selected, CERA)).toBe(keepsColor)
    })

    test('empate nas escolhas guardadas → a mais barata; empate no preço → ordem do cadastro', () => {
      const cera = variant(2, { optionIds: [AZUL, PEQUENO, CERA], cents: 5000 })
      const soja = variant(3, { optionIds: [AZUL, PEQUENO, SOJA], cents: 4000 })
      const cheapCera = { ...cera, id: 4, cents: 4000 }
      expect(
        variantForChoice({ groups: three, variants: [selected, cera, soja] }, selected, AZUL),
      ).toBe(soja)
      expect(
        variantForChoice({ groups: three, variants: [selected, soja, cheapCera] }, selected, AZUL),
      ).toBe(soja)
    })

    test('V mais cara e X, Y, Z mais baratas (cada par só tem 1 escolha em comum): V é alcançável de todas', () => {
      const v = variant(1, { optionIds: [VERDE, PEQUENO, PARAFINA], cents: 9000 })
      const x = variant(2, { optionIds: [VERDE, GRANDE, CERA], cents: 2000 })
      const y = variant(3, { optionIds: [AZUL, PEQUENO, CERA], cents: 2000 })
      const z = variant(4, { optionIds: [AZUL, GRANDE, PARAFINA], cents: 2000 })
      const data = { groups: three, variants: [v, x, y, z] }
      for (const start of [x, y, z]) {
        expect(clickInGroupOrder(data, start, v)).toBe(v)
      }
    })
  })

  /**
   * Catálogos pequenos sorteados (semente fixa: o teste é sempre o mesmo). De
   * qualquer variação que a página pode abrir (a padrão entre elas), clicar as
   * opções de uma comprável na ordem dos grupos chega nela.
   */
  describe('toda variação comprável é alcançável (catálogos sorteados)', () => {
    /** Gerador de Lehmer (Park–Miller): números em [0, 1), sempre a mesma sequência. */
    const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647

    const catalog = (random: () => number, groupCount: number) => {
      const generated: VariantGroup[] = Array.from({ length: groupCount }, (_, g) => ({
        typeId: g + 1,
        label: `Grupo ${g + 1}`,
        options: Array.from({ length: 2 + Math.floor(random() * 2) }, (_, o) => ({
          id: (g + 1) * 10 + o,
          label: `Opção ${g + 1}.${o + 1}`,
          slug: `opcao-${g + 1}-${o + 1}`,
        })),
      }))
      const combinations = generated.reduce<number[][]>(
        (combos, group) => combos.flatMap((combo) => group.options.map((o) => [...combo, o.id])),
        [[]],
      )
      const variants = combinations
        .filter(() => random() < 0.45)
        .map((optionIds, index) =>
          variant(index + 1, {
            optionIds,
            cents: random() < 0.9 ? 1000 + Math.floor(random() * 5) * 500 : null,
            inventory: random() < 0.75 ? 3 : 0,
          }),
        )
      return product({ groups: generated, variants })
    }

    test.each([2, 3])('%i grupos, 300 catálogos', (groupCount) => {
      const random = seeded(groupCount)
      const unreachable: string[] = []
      let checked = 0
      for (let round = 0; round < 300; round++) {
        const data = catalog(random, groupCount)
        const fallback = defaultVariant(data)
        for (const target of data.variants.filter(isBuyable)) {
          // a padrão primeiro; depois toda outra que um link pode abrir
          for (const start of [fallback!, ...data.variants]) {
            checked++
            if (clickInGroupOrder(data, start, target) !== target) {
              unreachable.push(`catálogo ${round}: de ${start.id} não chega em ${target.id}`)
            }
          }
        }
      }
      expect(unreachable).toEqual([])
      // o sorteio gerou o que testar (não um laço vazio)
      expect(checked).toBeGreaterThan(1000)
    })
  })

  test('nenhuma comprável com a opção: nunca devolve uma comprável (estado "sem estoque")', () => {
    // a combinação exata existe, sem estoque: é ela (para o anúncio), não a primeira
    const [first, exact] = [soldOut(azulGrande), soldOut(azulPequeno)]
    const withExact = { groups, variants: [verdePequeno, first, exact] }
    expect(variantForChoice(withExact, verdePequeno, AZUL)).toBe(exact)
    // sem a exata: a primeira com a opção, sem preço ou sem estoque
    const unpriced = { ...azulGrande, cents: null }
    const other = { groups, variants: [verdePequeno, unpriced] }
    const result = variantForChoice(other, verdePequeno, AZUL)
    expect(result).toBe(unpriced)
    expect(result && isBuyable(result)).toBe(false)
  })

  test('opção que nenhuma variação usa → null (estado "indisponível")', () => {
    const data = { groups, variants: [verdePequeno, verdeGrande] }
    expect(variantForChoice(data, verdePequeno, AZUL)).toBeNull()
  })

  test('variação com opção fora dos grupos (opção apagada) não conta → null', () => {
    const orphan = variant(5, { optionIds: [AZUL, 99] })
    const data = { groups, variants: [verdePequeno, orphan] }
    expect(variantForChoice(data, verdePequeno, AZUL)).toBeNull()
  })
})
