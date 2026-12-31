'use client'

import { Button } from '@/components/ui/button'

import { ORDERS_COPY } from './copy'

/**
 * Abre a impressão do navegador (imprimir ou salvar em PDF), que no celular quase ninguém acha
 * no menu. Fica fora do papel.
 */
export function PrintButton() {
  return (
    <Button
      type="button"
      variant="secondary"
      size="md"
      className="self-start print:hidden"
      onClick={() => window.print()}
    >
      {ORDERS_COPY.detail.print}
    </Button>
  )
}
