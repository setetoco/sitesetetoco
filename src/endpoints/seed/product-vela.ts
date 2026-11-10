import type { Category, Material, Media, Orixa, Purpose } from '@/payload-types'
import { RequiredDataFromCollectionSlug } from 'payload'

import { paragraph } from './richText'

type ProductArgs = {
  galleryImage: Media
  metaImage: Media
  categories: Category[]
  orixas: Orixa[]
  purposes: Purpose[]
  materials: Material[]
}

const description =
  'Vela branca de 7 dias, de parafina, para firmezas e orações. Queima contínua e chama estável.'

export const productVelaData: (args: ProductArgs) => RequiredDataFromCollectionSlug<'products'> = ({
  galleryImage,
  metaImage,
  categories,
  orixas,
  purposes,
  materials,
}) => ({
  meta: {
    title: 'Vela de 7 dias branca',
    image: metaImage,
    description,
  },
  _status: 'published',
  categories,
  orixas,
  purposes,
  materials,
  description: paragraph(description),
  gallery: [{ image: galleryImage }],
  title: 'Vela de 7 dias branca',
  slug: 'vela-7-dias-branca',
  sku: 'VEL-7D-BRA',
  origin: 'Brasil',
  safetyNotice:
    'Produto inflamável. Nunca deixe a vela acesa sem supervisão; mantenha longe de crianças, animais e materiais combustíveis. Use suporte adequado.',
  weight: 350,
  height: 15,
  width: 6,
  length: 6,
  enableVariants: false,
  inventory: 50,
  priceInBRLEnabled: true,
  priceInBRL: 1990,
})
