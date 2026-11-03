import { catalogList } from '@/collections/catalogList'

export const Orixas = catalogList({
  slug: 'orixas',
  singular: 'Orixá',
  plural: 'Orixás',
  extraFields: [{ name: 'sense', type: 'text', label: 'Sentido' }],
})
