import type { Metadata } from 'next'
import Link from 'next/link'

import { CheckoutSteps } from '@/components/Checkout/CheckoutSteps'
import { EmptyState } from '@/components/store/EmptyState'
import { Button } from '@/components/ui/button'

/**
 * Provisória até a tarefa 13 da etapa 11 (a tela de Entrega de verdade): só a
 * moldura com as etapas. O pagamento já existe no servidor (src/payments/mercadopago/).
 */
export default function Entrega() {
  return (
    <>
      <CheckoutSteps current="entrega" />
      <div className="mx-auto flex min-h-[50vh] max-w-estreito flex-col justify-center gap-6 px-3.5 py-10 sm:px-5">
        <h1 className="sr-only">Entrega</h1>
        <EmptyState
          title="A finalização da compra ainda está em construção"
          action={
            <Button asChild variant="primary" size="md">
              <Link href="/shop">Voltar para a loja</Link>
            </Button>
          }
        >
          Em breve você vai poder pagar com Pix ou cartão por aqui. Os itens do seu carrinho
          continuam guardados.
        </EmptyState>
      </div>
    </>
  )
}

export const metadata: Metadata = {
  title: 'Entrega — Finalizar compra',
}
