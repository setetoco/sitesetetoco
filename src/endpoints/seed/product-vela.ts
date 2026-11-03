import type { Category, Media, Orixa, Purpose } from '@/payload-types'
import { RequiredDataFromCollectionSlug } from 'payload'

import { paragraph } from './richText'

type ProductArgs = {
  galleryImage: Media
  metaImage: Media
  categories: Category[]
  orixas: Orixa[]
  purposes: Purpose[]
}

const description =
  'Vela branca de 7 dias, de parafina, para firmezas e orações. Queima contínua e chama estável.'

export const productVelaData: (args: ProductArgs) => RequiredDataFromCollectionSlug<'products'> = ({
  galleryImage,
  metaImage,
  categories,
  orixas,
  purposes,
}) => ({
  meta: {
    title: 'Vela de 7 dias branca',
    image: metaImage,
    description,
  },
  _status: 'published',
  layout: [],
  categories,
  orixas,
  purposes,
  description: paragraph(description),
  gallery: [{ image: galleryImage }],
  title: 'Vela de 7 dias branca',
  slug: 'vela-7-dias-branca',
  sku: 'VEL-7D-BRA',
  weight: 350,
  height: 15,
  width: 6,
  length: 6,
  enableVariants: false,
  inventory: 50,
  priceInBRLEnabled: true,
  priceInBRL: 1990,
  relatedProducts: [],
})
