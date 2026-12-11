import type { PayloadRequest, TaskConfig } from 'payload'

import type { MercadoPagoGateway } from '@/payments/mercadopago/client'
import { setPaymentSource } from '@/payments/mercadopago/history'
import { cancelOtherPix } from '@/payments/mercadopago/otherPix'

import { OTHER_PIX_TASK } from './names'

export type OtherPixInput = { cart: number; paid: number }

/**
 * Cancela os outros Pix do carrinho comprado (`cancelOtherPix`). Com falha (rede, MP fora,
 * banco), a tarefa falha e a fila tenta de novo, com espera crescente: o que já foi cancelado
 * não está mais pendente e não é lido outra vez.
 */
export async function runOtherPix(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  { cart, paid }: OtherPixInput,
): Promise<void> {
  setPaymentSource(req, 'fila')
  const failures = await cancelOtherPix(req, client, cart, paid)
  if (failures > 0) throw new Error(`Outros Pix do carrinho: ${failures} falha(s), tentar de novo`)
}

export const otherPixTask = (
  gateway: () => MercadoPagoGateway,
): TaskConfig<typeof OTHER_PIX_TASK> => ({
  slug: OTHER_PIX_TASK,
  label: 'Cancelar os outros Pix do carrinho comprado',
  inputSchema: [
    { name: 'cart', type: 'number', required: true },
    { name: 'paid', type: 'number', required: true },
  ],
  // Uma de cada vez por carrinho: o `after` e o agendador não leem nem cancelam o mesmo Pix
  // ao mesmo tempo (a 2ª espera na fila).
  concurrency: { key: ({ input }) => `${OTHER_PIX_TASK}:${input.cart}`, exclusive: true },
  // 5 tentativas, de 30 s em diante, dobrando: cobre um MP fora por uns 15 min.
  retries: { attempts: 5, backoff: { type: 'exponential', delay: 30_000 } },
  handler: async ({ input, req }) => {
    await runOtherPix(req, gateway(), input)
    return { output: {} }
  },
})
