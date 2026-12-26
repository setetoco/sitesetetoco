import type { Metadata } from 'next'

import { signedInOrLogin } from '@/components/Account/pageSetup'
import { confirmationPath } from '@/components/Checkout/openConfirmation'
import { ConfirmationView } from '@/components/Checkout/ConfirmationView'

type Args = {
  params: Promise<{ ref: string }>
}

/**
 * `/checkout/confirmacao/<referência>` (spec "Telas" 11 e 17; "Escolhas" 3): o estado
 * da compra só existe pela consulta do navegador (`GET /checkout/estado`), então a tela
 * inteira é a `ConfirmationView`. A referência é o UUID da tentativa: a rota do estado a
 * confere (fora do formato, desconhecida ou de outra conta → a tela diz que não achou o pedido).
 * Só com login (D-0093): sem ele, "Entrar", que volta a esta mesma compra.
 */
export default async function Confirmacao({ params }: Args) {
  const { ref } = await params
  await signedInOrLogin(confirmationPath(ref))
  return <ConfirmationView reference={ref} />
}

export const metadata: Metadata = {
  title: 'Pedido — Finalizar compra',
}
