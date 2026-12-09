'use client'

import Link from 'next/link'
import { useEffect } from 'react'

import { brand } from '@/lib/brand'

/**
 * Erro na própria layout da loja (cabeçalho ou rodapé sem banco, por exemplo), que o
 * `(app)/error.tsx` não cobre. Sem este arquivo, o Next mostra a página 500 dele, em inglês.
 * Troca a layout inteira: traz o próprio <html>. Sem CSS nem componentes da loja de propósito,
 * como o `not-found.tsx` desta pasta: o que entra aqui entra no bundle de todas as rotas,
 * inclusive o painel. Mesmo texto do `(app)/error.tsx`.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    // Deixa o rastro do erro do cliente (padrão das docs do Next).
    console.error(error)
  }, [error])

  return (
    <html lang="pt-BR">
      <body>
        <title>{`Algo deu errado | ${brand.name}`}</title>
        <main id="conteudo">
          <h1>Algo deu errado</h1>
          <p>Não conseguimos carregar esta página agora. Tente de novo em alguns instantes.</p>
          <button type="button" onClick={() => retry()}>
            Tentar de novo
          </button>{' '}
          <Link href="/">Voltar para a página inicial</Link>
        </main>
      </body>
    </html>
  )
}
