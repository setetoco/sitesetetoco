// @vitest-environment node
import { describe, expect, test } from 'vitest'

import { orderBody } from '@/payments/mercadopago/initiate/orderBody'

import { BUYER_CPF, checkoutData } from '../helpers/checkoutData'

const { contact, delivery } = checkoutData()

const body = (shippingCents: number) =>
  orderBody({
    reference: 'ref-do-teste',
    amountCents: 10_000 + shippingCents,
    installments: 1,
    maxInstallments: 1,
    items: [{ product: 7, title: 'Vela de sete dias', quantity: 2, unitCents: 5000 }],
    shipping: { service: 'sedex', cents: shippingCents },
    contact,
    delivery,
    email: 'cliente@exemplo.com.br',
    payment: { method: 'pix' },
    payerCpf: BUYER_CPF,
  })

describe('orderBody: o frete como item do pedido no Mercado Pago', () => {
  test('frete cobrado: um item próprio, com o valor em reais', () => {
    expect(body(2350).additional_info?.items).toEqual([
      { id: '7', title: 'Vela de sete dias', quantity: 2, unit_price: 50, category_id: 'others' },
      {
        id: 'frete-sedex',
        title: 'Frete Correios SEDEX',
        quantity: 1,
        unit_price: 23.5,
        category_id: 'others',
      },
    ])
  })

  // A cotação já recusa o frete zero (D-0066): esta é a segunda barreira, no corpo do pedido.
  test('frete de R$ 0,00: nenhum item de frete (nenhum item de preço 0 vai ao MP)', () => {
    expect(body(0).additional_info?.items).toEqual([
      { id: '7', title: 'Vela de sete dias', quantity: 2, unit_price: 50, category_id: 'others' },
    ])
  })
})
