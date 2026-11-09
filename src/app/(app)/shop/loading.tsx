import React from 'react'

import { CatalogPageSkeleton } from '@/components/catalog/CatalogPageSkeleton'

/** Todos os produtos carregando: como a categoria, sem a linha da frase. */
export default function Loading() {
  return <CatalogPageSkeleton description={false} />
}
