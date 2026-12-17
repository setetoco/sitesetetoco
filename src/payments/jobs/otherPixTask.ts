import { createLocalReq, type PayloadRequest, type TaskConfig } from 'payload'

import type { MercadoPagoGateway } from '@/payments/mercadopago/client'
import { jobRequest } from '@/payments/mercadopago/history'
import { cancelOtherPix } from '@/payments/mercadopago/otherPix'

import { OTHER_PIX_TASK, PAYMENT_QUEUE } from './names'
import { queueOwnerAlert } from './ownerAlert'
import { tryRequest, willRetry } from './tries'

/**
 * `only`: só esta tentativa do carrinho (o Pix sendo gerado de um checkout que mudou, que o
 * `pix-aberto` não pôde cancelar, P-1106): o Pix novo que a cliente criar depois não é tocado.
 */
export type OtherPixInput = { cart: number; paid: number; only?: number | null }

/**
 * A volta da fila a um Pix ainda sendo gerado no MP (P-1106): o código costuma chegar em
 * segundos, e até ele chegar ninguém paga o Pix.
 */
const GENERATING_RETRY_MS = 30_000

/**
 * Cancela os outros Pix do carrinho comprado (`cancelOtherPix`). Com falha (rede, MP fora,
 * banco), a tarefa falha e a fila tenta de novo, com espera crescente: o que já foi cancelado
 * não está mais pendente e não é lido outra vez. Sem falha e com um Pix ainda sendo gerado
 * (dentro da validade), a mesma tarefa volta à fila marcada para daqui a
 * `GENERATING_RETRY_MS` (`waitUntil`): não é falha, e não gasta as tentativas da fila nem dá
 * o aviso final, que valem para o MP fora.
 */
export async function runOtherPix(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  input: OtherPixInput,
): Promise<void> {
  const { failures, generating } = await cancelOtherPix(
    jobRequest(req, 'fila'),
    client,
    input.cart,
    input.paid,
    input.only,
  )
  if (failures > 0) throw new Error(`Outros Pix do carrinho: ${failures} falha(s), tentar de novo`)
  if (generating === 0) return
  await req.payload.jobs.queue({
    task: OTHER_PIX_TASK,
    queue: PAYMENT_QUEUE,
    input,
    waitUntil: new Date(Date.now() + GENERATING_RETRY_MS),
    req,
  })
}

/** Tentativas da fila depois da 1ª; na última falha, o aviso ao dono. */
const OTHER_PIX_ATTEMPTS = 5

export const otherPixTask = (
  gateway: () => MercadoPagoGateway,
): TaskConfig<typeof OTHER_PIX_TASK> => ({
  slug: OTHER_PIX_TASK,
  label: 'Cancelar os outros Pix do carrinho comprado',
  inputSchema: [
    { name: 'cart', type: 'number', required: true },
    { name: 'paid', type: 'number', required: true },
    { name: 'only', type: 'number' },
  ],
  // Uma de cada vez por carrinho: o `after` e o agendador não leem nem cancelam o mesmo Pix
  // ao mesmo tempo (a 2ª espera na fila).
  concurrency: { key: ({ input }) => `${OTHER_PIX_TASK}:${input.cart}`, exclusive: true },
  // 5 tentativas, de 30 s em diante, dobrando: cobre um MP fora por uns 15 min.
  retries: { attempts: OTHER_PIX_ATTEMPTS, backoff: { type: 'exponential', delay: 30_000 } },
  // A tentativa do meio (a fila a repete se falhar) manda as falhas ao log como aviso; a última,
  // como alerta (P-1157).
  handler: async ({ input, job, req }) => {
    const retried = willRetry(job, OTHER_PIX_TASK, OTHER_PIX_ATTEMPTS)
    await runOtherPix(tryRequest(req, { retried }), gateway(), input)
    return { output: {} }
  },
  // A fila desistiu (P-1157): um Pix do carrinho já pago pode seguir pagável. O aviso ao dono
  // entra na fila, com um `req` novo (o da tarefa pode ter ficado numa transação
  // desfeita); a falha ao enfileirar só vai ao log (`queueOwnerAlert`).
  onFail: async ({ input, req, taskStatus }) => {
    if ((taskStatus?.totalTried ?? 0) < OTHER_PIX_ATTEMPTS) return
    // Só o carrinho: o `paid` do Pix criado num carrinho já comprado (`cancelPurchasedPix`) é o
    // próprio Pix aberto, não a compra; no carrinho, o painel mostra as duas tentativas.
    // O Pix antigo de um checkout mudado (`only`): o carrinho não foi pago, o aviso é outro.
    const { cart, only } = input as OtherPixInput
    const kind = only == null ? 'pix-aberto' : 'pix-antigo-aberto'
    await queueOwnerAlert(await createLocalReq({}, req.payload), { kind, cart })
  },
})
