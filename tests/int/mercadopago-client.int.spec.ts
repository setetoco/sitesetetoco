import { afterEach, describe, expect, test } from 'vitest'

import { PaymentError } from '@/payments/mercadopago/amount'
import { mercadoPagoGateway } from '@/payments/mercadopago/client'

/** O Access Token é lido na hora da chamada (o app sobe sem ele) e nunca aparece em erro. */
const saved = process.env.MERCADOPAGO_ACCESS_TOKEN
afterEach(() => {
  process.env.MERCADOPAGO_ACCESS_TOKEN = saved
})

describe('cliente do Mercado Pago', () => {
  test.each([undefined, '', '   '])('sem Access Token (%j): erro em PT-BR, 503', (value) => {
    if (value === undefined) delete process.env.MERCADOPAGO_ACCESS_TOKEN
    else process.env.MERCADOPAGO_ACCESS_TOKEN = value
    const call = () => mercadoPagoGateway()
    expect(call).toThrow(PaymentError)
    expect(call).toThrow('Pagamento indisponível no momento.')
    try {
      call()
    } catch (error) {
      expect((error as PaymentError).status).toBe(503)
    }
  })

  test('com Access Token: monta o cliente sem expor o valor', () => {
    process.env.MERCADOPAGO_ACCESS_TOKEN = 'TEST-sentinela-nao-real'
    const gateway = mercadoPagoGateway()
    expect(typeof gateway.createPayment).toBe('function')
    expect(typeof gateway.getPayment).toBe('function')
    expect(JSON.stringify(gateway)).not.toContain('sentinela')
  })
})
