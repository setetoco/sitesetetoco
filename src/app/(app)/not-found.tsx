import Link from 'next/link'
import React from 'react'

import { EmptyState } from '@/components/store/EmptyState'
import { Button } from '@/components/ui/button'

export default function NotFound() {
  return (
    <div className="container py-secao">
      <EmptyState
        as="h1"
        icon="search"
        title="Página não encontrada"
        action={
          <Button asChild variant="primary" size="md">
            <Link href="/">Voltar para a página inicial</Link>
          </Button>
        }
      >
        Este endereço não existe ou mudou de lugar. Pela página inicial você chega às categorias e
        aos produtos da loja.
      </EmptyState>
    </div>
  )
}
