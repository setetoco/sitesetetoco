import { Payment } from 'mercadopago'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { PaymentError } from '@/payments/mercadopago/amount'
import { mercadoPagoGateway } from '@/payments/mercadopago/client'

/** O Access Token é lido na hora da chamada (o app sobe sem ele) e nunca aparece em erro. */
const saved = process.env.MERCADOPAGO_ACCESS_TOKEN
afterEach(() => {
  process.env.MERCADOPAGO_ACCESS_TOKEN = saved
  vi.restoreAllMocks()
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

  test('busca por referência: pede ao MP só os pagamentos daquela external_reference e devolve a lista', async () => {
    process.env.MERCADOPAGO_ACCESS_TOKEN = 'TEST-sentinela-nao-real'
    const search = vi
      .spyOn(Payment.prototype, 'search')
      .mockResolvedValueOnce({ results: [{ id: '1', status: 'approved' }] })
      .mockResolvedValueOnce({})
    const gateway = mercadoPagoGateway()
    expect(await gateway.searchPayments('ref-1')).toEqual([{ id: '1', status: 'approved' }])
    expect(search).toHaveBeenCalledWith({ options: { external_reference: 'ref-1' } })
    // MP sem `results`: lista vazia, nunca undefined
    expect(await gateway.searchPayments('ref-2')).toEqual([])
  })

  test('cancelar: PUT do status cancelled pelo SDK com chave de idempotência própria do pagamento', async () => {
    process.env.MERCADOPAGO_ACCESS_TOKEN = 'TEST-sentinela-nao-real'
    const cancel = vi
      .spyOn(Payment.prototype, 'cancel')
      .mockResolvedValue({ id: 7, status: 'cancelled' } as Awaited<ReturnType<Payment['cancel']>>)
    const gateway = mercadoPagoGateway()
    expect(await gateway.cancelPayment('7')).toEqual({ id: 7, status: 'cancelled' })
    // Mesma chave para o mesmo pagamento: dois pedidos que cancelam o mesmo Pix recebem a
    // mesma resposta do MP.
    await gateway.cancelPayment('7')
    await gateway.cancelPayment('8')
    expect(cancel.mock.calls.map(([data]) => data)).toEqual([
      { id: '7', requestOptions: { idempotencyKey: 'cancel-7' } },
      { id: '7', requestOptions: { idempotencyKey: 'cancel-7' } },
      { id: '8', requestOptions: { idempotencyKey: 'cancel-8' } },
    ])
  })

  test('deviceId vira o cabeçalho de sessão; ausente → sem cabeçalho', async () => {
    process.env.MERCADOPAGO_ACCESS_TOKEN = 'TEST-sentinela-nao-real'
    const create = vi
      .spyOn(Payment.prototype, 'create')
      .mockResolvedValue({ id: 1 } as Awaited<ReturnType<Payment['create']>>)
    const gateway = mercadoPagoGateway()
    const body = { transaction_amount: 10 }
    await gateway.createPayment(body, 'ref-1', { meliSessionId: 'aparelho-1' })
    await gateway.createPayment(body, 'ref-2')
    await gateway.createPayment(body, 'ref-3', {})
    // O SDK manda `meliSessionId` como X-Meli-Session-Id (dist/types.d.ts).
    expect(create.mock.calls.map(([data]) => data.requestOptions)).toEqual([
      { idempotencyKey: 'ref-1', meliSessionId: 'aparelho-1' },
      { idempotencyKey: 'ref-2' },
      { idempotencyKey: 'ref-3' },
    ])
  })
})
