import type { CheckoutContact, CheckoutDelivery, CheckoutShipping } from '@/lib/checkout/contract'

/**
 * Endereço, frete e contato válidos de um checkout (src/lib/checkout/contract.ts),
 * como o initiatePayment grava na transação. Dados fictícios.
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
