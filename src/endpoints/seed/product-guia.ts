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
  relatedProducts: Product[]
}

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
  relatedProducts,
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
  layout: [],
  categories,
  orixas,
  purposes,
  materials,
  description: paragraph(description),
  gallery: galleryImages,
  title: 'Guia de miçangas',
  slug: 'guia-micangas',
  sku: 'GUI-MIC',
  weight: 60,
  height: 3,
  width: 12,
  length: 12,
  priceInBRLEnabled: true,
  priceInBRL: 3490,
  relatedProducts,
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
  inventory,
  priceInBRLEnabled: true,
  priceInBRL,
  _status: 'published',
})
