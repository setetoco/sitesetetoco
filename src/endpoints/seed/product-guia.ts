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

type ProductArgs = {
  galleryImages: NonNullable<Product['gallery']>
  metaImage: Media
  variantTypes: VariantType[]
  categories: Category[]
  orixas: Orixa[]
  purposes: Purpose[]
  materials: Material[]
}

/** Pacote de uma guia já embalada: o de cada variação (publicar exige, src/fields/shippingData.ts). */
const shipping = { weight: 40, height: 3, width: 10, length: 15 }

const description =
  'Guia de miçangas feita à mão, com fio resistente e fecho firme. Escolha a cor do seu orixá.'

export const productGuiaData: (args: ProductArgs) => RequiredDataFromCollectionSlug<'products'> = ({
  galleryImages,
  metaImage,
  variantTypes,
  categories,
  orixas,
  purposes,
  materials,
}) => ({
  enableVariants: true,
  variantTypes,
  inventory: 0,
  meta: {
    title: 'Guia de miçangas',
    image: metaImage,
    description,
  },
  _status: 'published',
  categories,
  orixas,
  purposes,
  materials,
  description: paragraph(description),
  gallery: galleryImages,
  title: 'Guia de miçangas',
  slug: 'guia-micangas',
  sku: 'GUI-MIC',
  origin: 'Brasil',
  usageCare: paragraph(
    'Guarde em local seco, longe do sol. Para limpar, use um pano macio e seco.',
  ),
  ...shipping,
  priceInBRLEnabled: true,
  priceInBRL: 3490,
})

type ProductVariantArgs = {
  product: Product
  variantOptions: VariantOption[]
  sku: string
  inventory?: number
  priceInBRL?: number
}

export const productGuiaVariant: (
  args: ProductVariantArgs,
) => RequiredDataFromCollectionSlug<'variants'> = ({
  product,
  variantOptions,
  sku,
  inventory = 20,
  priceInBRL = 3490,
}) => ({
  product,
  options: variantOptions,
  sku,
  ...shipping,
  inventory,
  priceInBRLEnabled: true,
  priceInBRL,
  _status: 'published',
})
