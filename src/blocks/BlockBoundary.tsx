'use client'

import { catchError, type ErrorInfo } from 'next/error'
import { useEffect } from 'react'

/**
 * Isola o erro de um bloco: ele some da página e os demais continuam.
 * Feito sobre o `catchError` do Next, que relança os erros do roteador
 * (`notFound()`, `redirect()`) em vez de escondê-los.
 */
// Para robô (user agent de bot), o `catchError` não usa este fallback (degradação do
// Next): o erro do bloco sobe até a fronteira raiz em vez de só sumir o bloco.
function Hidden({ name }: { name: string }, { error }: ErrorInfo) {
  useEffect(() => {
    console.error(`Bloco "${name}" falhou ao renderizar`, error)
  }, [name, error])
  return null
}

export const BlockBoundary = catchError(Hidden)
