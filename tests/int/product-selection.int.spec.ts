import { describe, expect, test } from 'vitest'

import {
  defaultVariant,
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

  describe('3 grupos, sem a combinação exata', () => {
    const MATERIAL: VariantGroup = {
      typeId: 3,
      label: 'Material',
      options: [
        { id: 30, label: 'Parafina', slug: 'parafina' },
        { id: 31, label: 'Cera', slug: 'cera' },
      ],
    }
    const [PARAFINA, CERA] = [30, 31]
    const three = [COR, TAMANHO, MATERIAL]
    const selected = variant(1, { optionIds: [VERDE, PEQUENO, PARAFINA] })

    test('a que guarda mais escolhas atuais ganha da mais barata', () => {
      const cheapButFar = variant(2, { optionIds: [AZUL, GRANDE, CERA], cents: 990 })
      const closer = variant(3, { optionIds: [AZUL, PEQUENO, CERA], cents: 5000 })
      const data = { groups: three, variants: [selected, cheapButFar, closer] }
      expect(variantForChoice(data, selected, AZUL)).toBe(closer)
    })

    test('empate nas escolhas guardadas → a mais barata; empate no preço → ordem do cadastro', () => {
      const keepsSize = variant(2, { optionIds: [AZUL, PEQUENO, CERA], cents: 5000 })
      const keepsMaterial = variant(3, { optionIds: [AZUL, GRANDE, PARAFINA], cents: 4000 })
      const samePrice = variant(4, { optionIds: [AZUL, PEQUENO, CERA], cents: 4000 })
      expect(
        variantForChoice(
          { groups: three, variants: [selected, keepsSize, keepsMaterial] },
          selected,
          AZUL,
        ),
      ).toBe(keepsMaterial)
      expect(
        variantForChoice(
          { groups: three, variants: [selected, keepsMaterial, samePrice] },
          selected,
          AZUL,
        ),
      ).toBe(keepsMaterial)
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
