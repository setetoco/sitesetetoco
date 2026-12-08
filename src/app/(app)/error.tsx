'use client'

import Link from 'next/link'
import React, { useEffect } from 'react'

import { EmptyState } from '@/components/store/EmptyState'
import { Button } from '@/components/ui/button'

/**
 * Erro inesperado numa página da loja. `retry` (Next 16.3+) busca os dados de
 * novo e refaz a página; `reset` só redesenharia sem buscar. Além de tentar de
 * novo, há a saída para a página inicial (docs/04-frontend/imagens.md, Estados 1).
 */
export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string }
  retry: () => void
  reset: () => void
}) {
  useEffect(() => {
    // Deixa o rastro do erro do cliente (padrão das docs do Next).
    console.error(error)
  }, [error])

  return (
    <div className="container py-secao">
      <EmptyState
        as="h1"
        icon="alert"
        title="Algo deu errado"
        action={
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button variant="primary" size="md" onClick={() => retry()}>
              Tentar de novo
            </Button>
            <Button asChild variant="link" size="md">
              <Link href="/">Voltar para a página inicial</Link>
            </Button>
          </div>
        }
      >
        Não conseguimos carregar esta página agora. Tente de novo em alguns instantes.
      </EmptyState>
    </div>
  )
}
