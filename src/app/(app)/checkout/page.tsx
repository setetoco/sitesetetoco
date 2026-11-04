import type { Metadata } from 'next'
import Link from 'next/link'

import { EmptyState } from '@/components/store/EmptyState'
import { Button } from '@/components/ui/button'

/**
 * Provisória até a etapa 11 (checkout com Payment Brick e Status Screen Brick).
 * O pagamento já existe no servidor (src/payments/mercadopago/), sem tela.
 */
export default function Checkout() {
  return (
    <div className="container flex min-h-[60vh] flex-col justify-center gap-6 py-10">
      <h1 className="sr-only">Finalizar compra</h1>
      <EmptyState
        title="A finalização da compra ainda está em construção"
        action={
          <Button asChild variant="primary" size="md">
            <Link href="/shop">Voltar para a loja</Link>
          </Button>
        }
      >
        Em breve você vai poder pagar com Pix ou cartão por aqui. Os itens do seu carrinho continuam
        guardados.
      </EmptyState>
    </div>
  )
}

export const metadata: Metadata = {
  title: 'Finalizar compra',
  robots: { index: false, follow: false },
}
