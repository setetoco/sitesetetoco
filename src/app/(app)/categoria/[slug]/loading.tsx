import React from 'react'

import { CatalogPageSkeleton } from '@/components/catalog/CatalogPageSkeleton'

/** Categoria carregando; reserva a linha da frase (some quando ela não tem frase). */
export default function Loading() {
  return <CatalogPageSkeleton description />
}
