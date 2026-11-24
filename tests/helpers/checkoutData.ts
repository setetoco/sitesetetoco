import type { CheckoutContact, CheckoutDelivery, CheckoutShipping } from '@/lib/checkout/contract'

/** CPF do comprador dos testes (fictício, com dígitos válidos). */
export const BUYER_CPF = '12345678909'

/**
 * Endereço, frete e contato válidos de um checkout (src/lib/checkout/contract.ts),
 * como a tela os manda. Dados fictícios.
 */
export const checkoutData = (): {
  delivery: CheckoutDelivery
  shipping: CheckoutShipping
  contact: CheckoutContact
} => ({
  delivery: {
    postalCode: '01310100',
    street: 'Avenida Paulista',
    number: '1000',
    complement: 'Apto 12',
    district: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
    recipient: 'Ana Souza',
    reference: 'Perto do metrô',
  },
  shipping: { service: 'sedex', cents: 2350, minDays: 2, maxDays: 4 },
  contact: { name: 'Maria da Silva', phone: '11987654321' },
})

/**
 * O mesmo checkout como o initiatePayment o grava na transação (e o webhook copia
 * para o pedido): o contato leva também o CPF do comprador.
 */
export const storedCheckoutData = () => {
  const data = checkoutData()
  return { ...data, contact: { ...data.contact, cpf: BUYER_CPF } }
}
