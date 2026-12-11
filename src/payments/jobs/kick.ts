import { after } from 'next/server'
import type { Payload } from 'payload'

import { safeErrorFields } from '@/lib/safeErrorFields'

import { PAYMENT_QUEUE } from './names'

/**
 * Adianta a fila do pagamento depois da resposta (o `after` do Next): o cancelamento dos outros
 * Pix sai em segundos, sem esperar o agendador. É só pressa: o `after` é melhor esforço (o guia
 * do Next manda usar fila para o que precisa acontecer), e a tarefa já está gravada na fila.
 * Fora de um pedido do Next (testes, scripts) o `after` não existe: nada a fazer.
 */
export function kickPaymentQueue(payload: Payload): void {
  try {
    after(async () => {
      try {
        await payload.jobs.run({ queue: PAYMENT_QUEUE, limit: 5 })
      } catch (error) {
        payload.logger.warn({
          msg: 'Fila do pagamento: falha ao adiantar (o agendador roda depois)',
          ...safeErrorFields(error),
        })
      }
    })
  } catch {
    // Sem o contexto do pedido: o agendador roda a fila.
  }
}
