// @vitest-environment node
import { revalidatePath, revalidateTag } from 'next/cache'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { revalidatePendingStock, revalidateStock } from '@/lib/stock/stockWrite'
import { PAYMENT_QUEUE } from '@/payments/jobs/names'
import config from '@/payload.config'

import { clearPaymentJobs } from '../helpers/paymentQueue'

/**
 * A venda fechada fora de um pedido do Next (a conferência periódica pelo `autoRun`) atualiza a
 * vitrine depois (P-1193): o Next não revalida fora de um pedido, então a revalidação fica
 * pendente e sai na próxima chamada da fila pela rota (o agendador da hospedagem, a cada
 * minuto), que é um pedido do Next.
 */
let payload: Payload

beforeAll(async () => {
  payload = await getPayload({ config })
})
afterAll(() => clearPaymentJobs(payload))
beforeEach(async () => {
  // Nada pendente de um teste anterior.
  await revalidatePendingStock(await createLocalReq({}, payload))
  vi.mocked(revalidateTag).mockClear()
  vi.mocked(revalidatePath).mockClear()
  vi.spyOn(payload.logger, 'info').mockImplementation(() => undefined)
})

/** A próxima revalidação lança como fora de um pedido do Next. */
const outsideNext = () =>
  vi.mocked(revalidateTag).mockImplementationOnce(() => {
    throw new Error('Invariant: static generation store missing in revalidateTag home-showcase')
  })

/** A vitrine, a home e o catálogo revalidados (`revalidateShowcase`). */
function expectShowcaseRevalidated() {
  expect(revalidateTag).toHaveBeenCalledWith('home-showcase', { expire: 0 })
  expect(revalidateTag).toHaveBeenCalledWith('catalog', { expire: 0 })
  expect(revalidatePath).toHaveBeenCalledWith('/')
}

describe('estoque mudou fora de um pedido do Next', () => {
  test('a revalidação fica pendente e sai na próxima, uma vez só', async () => {
    const req = await createLocalReq({}, payload)
    outsideNext()
    revalidateStock(req)
    vi.mocked(revalidateTag).mockClear()
    vi.mocked(revalidatePath).mockClear()

    await revalidatePendingStock(req)
    expectShowcaseRevalidated()

    vi.mocked(revalidateTag).mockClear()
    await revalidatePendingStock(req)
    expect(revalidateTag).not.toHaveBeenCalled()
  })

  test('nada pendente: nada a revalidar', async () => {
    await revalidatePendingStock(await createLocalReq({}, payload))
    expect(revalidateTag).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  test('a tentativa também fora de um pedido do Next (o `autoRun`): segue pendente', async () => {
    const req = await createLocalReq({}, payload)
    outsideNext()
    revalidateStock(req)
    outsideNext()
    await revalidatePendingStock(req)
    vi.mocked(revalidateTag).mockClear()
    vi.mocked(revalidatePath).mockClear()
    await revalidatePendingStock(req)
    expectShowcaseRevalidated()
  })

  test('a chamada da fila pela rota (o agendamento) revalida o que ficou pendente', async () => {
    outsideNext()
    revalidateStock(await createLocalReq({}, payload))
    vi.mocked(revalidateTag).mockClear()
    vi.mocked(revalidatePath).mockClear()
    await payload.jobs.handleSchedules({ queue: PAYMENT_QUEUE })
    expectShowcaseRevalidated()
  })
})
