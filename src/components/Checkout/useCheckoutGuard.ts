'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { z } from 'zod'

import { useCartActions } from '@/components/Cart/useCartActions'
import { cartSummary, toCartLines, type CartLineData } from '@/lib/cart/lines'
import { contactSchema, deliverySchema } from '@/lib/checkout/contract'
import type { Cart } from '@/payload-types'

import { useCheckoutState, type CheckoutData } from './CheckoutState'

const emailSchema = z.email()

/**
 * A Entrega está completa? E-mail válido, contato e endereço pelas regras da
 * tela e do servidor (`src/lib/checkout/contract.ts`) e um frete escolhido.
 */
const hasCompleteDelivery = ({ email, contact, delivery, shipping }: CheckoutData) =>
  emailSchema.safeParse(email).success &&
  contactSchema.safeParse(contact).success &&
  deliverySchema.safeParse(delivery).success &&
  shipping !== null

/**
 * Quem pode estar nesta tela do checkout (spec, "Telas" 11 e 14). Nada se decide
 * antes de o carrinho e o estado do checkout serem conhecidos (`checking`): o
 * carrinho salvo carregando ou o `sessionStorage` ainda não lido (um F5 no
 * Pagamento mandaria à Entrega com os dados guardados). O carrinho que não chegou
 * no prazo dá `error` (a tela mostra o `CartLoadError`). Depois, nesta ordem, com
 * `router.replace` (o "voltar" do navegador não prende o cliente; `checking`
 * enquanto isso):
 * 1. carrinho vazio (sem linhas, `canCheckout` falso), comprado (`purchasedAt`)
 *    ou com linha que não pode ser paga → `/carrinho` (que mostra o motivo);
 * 2. no Pagamento, Entrega incompleta → `/checkout/entrega`;
 * 3. no Pagamento, sem o CPF em memória (some no F5), vale o Pix reabrível
 *    (`pixReopen`): `'none'` (o padrão) → `/checkout/entrega`, que foca o CPF
 *    (`takeFocusRequest`); `'checking'` → `checking`, sem redirecionar;
 *    `'available'` → abre (o código volta sem pedir nada).
 *
 * `pixReopen: 'checking'` só segura a regra 3; as regras 1 e 2 valem com
 * qualquer valor. Por isso chame a rota do Pix sem esperar `ready` (sem o CPF, o
 * `status` fica `checking` até ela responder); erro da rota vira `'none'`.
 *
 * `lines` são as linhas do carrinho (as da `/carrinho`): o resumo e o pagamento
 * usam estas, sem montar de novo.
 */
export function useCheckoutGuard(
  step: 'entrega' | 'pagamento',
  { pixReopen = 'none' }: { pixReopen?: 'checking' | 'available' | 'none' } = {},
): { status: 'checking' | 'ready' | 'error'; lines: CartLineData[] } {
  const cart = useCart().cart as Cart | undefined
  // Um `useCartActions` por tela: o mesmo estado e estoque da `/carrinho`.
  const { stock, state: cartState } = useCartActions()
  const checkout = useCheckoutState()
  const { requestFocus } = checkout
  const router = useRouter()
  const lines = toCartLines(cart, stock)

  let status: 'checking' | 'ready' | 'error' = 'ready'
  let redirect: '/carrinho' | '/checkout/entrega' | null = null
  let focusCpf = false
  const payment = step === 'pagamento'

  if (!checkout.hydrated || cartState === 'loading') {
    status = 'checking'
  } else if (cartState === 'error') {
    status = 'error'
  } else if (cart?.purchasedAt || !cartSummary(lines).canCheckout) {
    redirect = '/carrinho'
  } else if (payment && !hasCompleteDelivery(checkout)) {
    redirect = '/checkout/entrega'
  } else if (payment && !checkout.cpf && pixReopen === 'checking') {
    status = 'checking'
  } else if (payment && !checkout.cpf && pixReopen === 'none') {
    redirect = '/checkout/entrega'
    focusCpf = true
  }
  if (redirect) status = 'checking'

  useEffect(() => {
    if (!redirect) return
    if (focusCpf) requestFocus('cpf')
    router.replace(redirect)
  }, [redirect, focusCpf, requestFocus, router])

  return { status, lines }
}
