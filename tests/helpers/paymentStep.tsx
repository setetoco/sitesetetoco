import { useEffect } from 'react'

import { useCheckoutState } from '@/components/Checkout/CheckoutState'
import type { CartLineData } from '@/lib/cart/lines'
import type { CheckoutContact } from '@/lib/checkout/contract'

/**
 * O que os testes de int dos painéis do Pagamento (o do Cartão e o do Pix) têm em comum: a
 * linha do carrinho, a compradora, o texto do anti-robô e o estado do checkout de verdade,
 * lido pelo `Probe`.
 */
export const VELA: CartLineData = {
  id: 'linha-1',
  status: 'ok',
  productId: 7,
  variantId: 21,
  title: 'Vela de 7 dias',
  category: 'Velas',
  categoryIcon: null,
  variantLabel: 'Cor: Branca',
  href: '/produto/vela-de-7-dias?variacao=branca',
  photo: null,
  unitCents: 3000,
  quantity: 2,
  max: 5,
  itemStock: 5,
  lineCents: 6000,
}

export const EMAIL = 'maria@exemplo.com'
export const CPF = '52998224725'
export const CONTACT: CheckoutContact = { name: 'Maria da Silva', phone: '11987654321' }
export const ROBOT = 'Não conseguimos confirmar que você não é um robô. Tente de novo.'

export let checkout: ReturnType<typeof useCheckoutState>
export function Probe() {
  const state = useCheckoutState()
  useEffect(() => {
    checkout = state
  })
  return null
}
