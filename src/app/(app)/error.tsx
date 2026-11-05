'use client'

import React from 'react'

import { EmptyState } from '@/components/store/EmptyState'
import { Button } from '@/components/ui/button'

/**
 * Erro inesperado numa página da loja. `retry` (Next 16.3+) busca os dados de
 * novo e refaz a página; `reset` só redesenharia sem buscar.
 */
export default function ErrorPage({
  retry,
}: {
  error: Error & { digest?: string }
  retry: () => void
  reset: () => void
}) {
  return (
    <div className="container py-secao">
      <EmptyState
        as="h1"
        title="Algo deu errado"
        action={
          <Button variant="primary" size="md" onClick={() => retry()}>
            Tentar de novo
          </Button>
        }
      >
        Não conseguimos carregar esta página agora. Tente de novo em alguns instantes.
      </EmptyState>
    </div>
  )
}
