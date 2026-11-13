import { slugifyPt } from '@/fields/slug'
import type {
  Category,
  Material,
  Media,
  Orixa,
  Product,
  Purpose,
  VariantOption,
  VariantType,
} from '@/payload-types'
import { RequiredDataFromCollectionSlug } from 'payload'

import { paragraph } from './richText'

/**
 * Produtos provisórios do seed completo, para encher as categorias e os filtros
 * do catálogo (mais de 12 em Guias: paginação). Como a vela e a guia do seed,
 * reusam as fotos provisórias já subidas (alt marcado como provisório) e são
 * trocados pelos produtos reais na etapa 22. Não são exemplo do protótipo: sem
 * selo, sem avaliação, venda ou escassez.
 */

export const purposes = ['Proteção', 'Congá', 'Iniciantes']

export const materials = ['Parafina', 'Miçanga', 'Pedra natural']

type ImageKey = 'vela' | 'guiaPreta' | 'guiaBranca'

type CatalogVariant = { option: string; sku: string; priceInBRL: number; inventory: number }

export type CatalogProduct = {
  title: string
  sku: string
  category: 'Guias' | 'Velas'
  orixas: string[]
  purpose: string
  material: string
  description: string
  priceInBRL: number
  inventory: number
  image: ImageKey
  /** Com variações: uma por opção de cor; o produto fica com estoque 0 (vale o da variação). */
  variants?: CatalogVariant[]
}

const micanga = (orixa: string) =>
  `Guia de miçangas nas cores de ${orixa}, com fio resistente e fecho firme.`
const pedra = (orixa: string) =>
  `Guia de pedra natural para ${orixa}, com fio resistente e fecho firme.`
const vela = (cor: string) =>
  `Vela de 7 dias ${cor}, de parafina, para firmezas e orações. Queima contínua e chama estável.`

type GuiaArgs = Pick<CatalogProduct, 'sku' | 'priceInBRL'> &
  Partial<Pick<CatalogProduct, 'purpose' | 'inventory' | 'image' | 'variants'>>

const guiaMicanga = (orixa: string, args: GuiaArgs): CatalogProduct => ({
  title: `Guia de ${orixa} em miçanga`,
  category: 'Guias',
  orixas: [orixa],
  purpose: 'Proteção',
  material: 'Miçanga',
  description: micanga(orixa),
  inventory: 20,
  image: 'guiaPreta',
  ...args,
})

const guiaPedra = (orixa: string, args: GuiaArgs): CatalogProduct => ({
  ...guiaMicanga(orixa, args),
  title: `Guia de ${orixa} em pedra natural`,
  purpose: args.purpose ?? 'Congá',
  material: 'Pedra natural',
  description: pedra(orixa),
  inventory: args.inventory ?? 8,
  image: args.image ?? 'guiaBranca',
})

const velaCor = (
  cor: string,
  orixa: string,
  args: Pick<CatalogProduct, 'sku' | 'priceInBRL'> & Partial<Pick<CatalogProduct, 'inventory'>>,
): CatalogProduct => ({
  title: `Vela de 7 dias ${cor}`,
  category: 'Velas',
  orixas: [orixa],
  purpose: 'Congá',
  material: 'Parafina',
  description: vela(cor),
  inventory: 40,
  image: 'vela',
  ...args,
})

export const catalogProducts: CatalogProduct[] = [
  guiaMicanga('Oxalá', {
    sku: 'GUI-OXA-MIC',
    priceInBRL: 3290,
    purpose: 'Iniciantes',
    image: 'guiaBranca',
  }),
  guiaMicanga('Logunan', { sku: 'GUI-LOG-MIC', priceInBRL: 3490 }),
  guiaMicanga('Ogum', { sku: 'GUI-OGU-MIC', priceInBRL: 3490 }),
  guiaMicanga('Oxóssi', { sku: 'GUI-OXO-MIC', priceInBRL: 3690 }),
  guiaMicanga('Xangô', { sku: 'GUI-XAN-MIC', priceInBRL: 3890 }),
  guiaMicanga('Iansã', { sku: 'GUI-IAN-MIC', priceInBRL: 3490 }),
  guiaMicanga('Oxum', { sku: 'GUI-OXU-MIC', priceInBRL: 3690, image: 'guiaBranca' }),
  guiaMicanga('Oxumaré', { sku: 'GUI-OXM-MIC', priceInBRL: 5490 }),
  guiaMicanga('Obá', { sku: 'GUI-OBA-MIC', priceInBRL: 3490 }),
  guiaMicanga('Obaluaiê', {
    sku: 'GUI-OBL-MIC',
    priceInBRL: 5990,
    inventory: 0,
    variants: [
      { option: 'preta', sku: 'GUI-OBL-MIC-PRE', priceInBRL: 5990, inventory: 12 },
      { option: 'branca', sku: 'GUI-OBL-MIC-BRA', priceInBRL: 6490, inventory: 0 },
    ],
  }),
  guiaMicanga('Nanã', { sku: 'GUI-NAN-MIC', priceInBRL: 4490, inventory: 0 }),
  guiaMicanga('Iemanjá', {
    sku: 'GUI-IEM-MIC',
    priceInBRL: 6490,
    purpose: 'Iniciantes',
    image: 'guiaBranca',
  }),
  guiaPedra('Oxóssi', { sku: 'GUI-OXO-PED', priceInBRL: 9890 }),
  guiaPedra('Ogum', { sku: 'GUI-OGU-PED', priceInBRL: 12900, purpose: 'Proteção' }),
  guiaPedra('Xangô', { sku: 'GUI-XAN-PED', priceInBRL: 15900 }),
  guiaPedra('Iemanjá', { sku: 'GUI-IEM-PED', priceInBRL: 24900 }),
  velaCor('vermelha', 'Ogum', { sku: 'VEL-7D-VER', priceInBRL: 1990 }),
  velaCor('verde', 'Oxóssi', { sku: 'VEL-7D-VRD', priceInBRL: 1990, inventory: 0 }),
  velaCor('amarela', 'Oxum', { sku: 'VEL-7D-AMA', priceInBRL: 2190 }),
  velaCor('azul', 'Iemanjá', { sku: 'VEL-7D-AZU', priceInBRL: 2190 }),
  velaCor('marrom', 'Xangô', { sku: 'VEL-7D-MAR', priceInBRL: 2290 }),
  velaCor('lilás', 'Nanã', { sku: 'VEL-7D-LIL', priceInBRL: 2490 }),
]

/** Docs que o seed já achou ou criou e as fotos provisórias já subidas. */
export type CatalogRefs = {
  categories: Category[]
  orixas: Orixa[]
  purposes: Purpose[]
  materials: Material[]
  images: Record<ImageKey, Media>
  variantType: VariantType
  variantOptions: VariantOption[]
}

/** Doc pelo título; falta um, o seed para (sem produto com relação vazia). */
export const byTitle = <T extends { title: string }>(docs: T[], title: string): T => {
  const doc = docs.find((item) => item.title === title)
  if (!doc) throw new Error(`Seed: falta ${title}`)
  return doc
}

const optionByValue = (refs: CatalogRefs, value: string): VariantOption => {
  const option = refs.variantOptions.find((item) => item.value === value)
  if (!option) throw new Error(`Seed: falta a opção de variação ${value}`)
  return option
}

/** Envio igual ao da vela e da guia do seed; o produto com variações usa o das variações. */
const shipping = {
  Guias: { weight: 40, height: 3, width: 10, length: 15 },
  Velas: { weight: 350, height: 15, width: 6, length: 6 },
} as const

/** Foto da opção: a preta com a foto preta, a branca com a branca. */
const optionImage: Record<string, ImageKey> = { preta: 'guiaPreta', branca: 'guiaBranca' }

export const catalogProductData = (
  item: CatalogProduct,
  refs: CatalogRefs,
): RequiredDataFromCollectionSlug<'products'> => {
  const image = refs.images[item.image]
  return {
    meta: { title: item.title, image, description: item.description },
    _status: 'published',
    categories: [byTitle(refs.categories, item.category)],
    orixas: item.orixas.map((title) => byTitle(refs.orixas, title)),
    purposes: [byTitle(refs.purposes, item.purpose)],
    materials: [byTitle(refs.materials, item.material)],
    description: paragraph(item.description),
    gallery: item.variants
      ? item.variants.map((variant) => ({
          image: refs.images[optionImage[variant.option] ?? item.image],
          variantOption: optionByValue(refs, variant.option),
        }))
      : [{ image }],
    title: item.title,
    slug: slugifyPt(item.title),
    sku: item.sku,
    ...shipping[item.category],
    enableVariants: Boolean(item.variants),
    ...(item.variants ? { variantTypes: [refs.variantType] } : {}),
    inventory: item.variants ? 0 : item.inventory,
    priceInBRLEnabled: true,
    priceInBRL: item.priceInBRL,
  }
}

export const catalogVariantsData = (
  item: CatalogProduct,
  product: Product,
  refs: CatalogRefs,
): RequiredDataFromCollectionSlug<'variants'>[] =>
  (item.variants ?? []).map((variant) => ({
    product,
    options: [optionByValue(refs, variant.option)],
    sku: variant.sku,
    ...shipping[item.category],
    inventory: variant.inventory,
    priceInBRLEnabled: true,
    priceInBRL: variant.priceInBRL,
    _status: 'published',
  }))
