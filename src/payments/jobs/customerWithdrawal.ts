import { createLocalReq, type PayloadRequest, type TaskConfig } from 'payload'

import { brand } from '@/lib/brand'
import { longDateTime } from '@/lib/dateTimeText'
import { sendOnceHeaders } from '@/lib/emailOnce'
import { orderRefOf } from '@/lib/order/ref'
import type { Order, User } from '@/payload-types'

import { CUSTOMER_WITHDRAWAL_TASK } from './names'
import { queueOwnerAlert } from './ownerAlert'

/**
 * A confirmação da desistência por e-mail à cliente (P-1185; Decreto 7.962, art. 5º, § 4º:
 * "enviar ao consumidor confirmação imediata"). É a prova que ela guarda: vai pela fila, com
 * novas tentativas, gravada na mesma transação da desistência (`requestWithdrawal`). A fila leva
 * só o número do pedido; o endereço é lido da conta na hora do envio. O assunto e o texto não
 * levam o nome dos produtos (o histórico de compra pode revelar a religião: dado sensível,
 * LGPD, art. 5º, II). Textos aprovados no lote da parte 5 (D-0056).
 */
export type CustomerWithdrawalInput = { order: number }

export const CUSTOMER_WITHDRAWAL_EMAIL = {
  subject: (ref: string) => `${brand.name}: recebemos a sua desistência do pedido ${ref}`,
  body: (ref: string, at: string, link: string) =>
    [
      'Olá,',
      '',
      `Recebemos a sua desistência do pedido ${ref} em ${longDateTime(at)} (horário de Brasília).`,
      '',
      'Vamos responder por este e-mail para combinar a devolução. Se a desistência estiver dentro dos 7 dias do recebimento do pedido, devolvemos todo o valor pago, com o frete, pelo mesmo meio de pagamento.',
      '',
      'Guarde este e-mail: ele é a confirmação da sua desistência.',
      '',
      `Ver o pedido: ${link}`,
      '',
      brand.name,
    ].join('\n'),
}

/**
 * Manda a confirmação. Sem a desistência gravada, ou sem a conta da cliente, lança: a fila tenta
 * de novo, com a mesma chave (`job`: a cliente não recebe 2 confirmações), e, no fim, o log avisa
 * (sem o endereço).
 */
export async function sendCustomerWithdrawal(
  req: PayloadRequest,
  input: CustomerWithdrawalInput,
  job: number | string,
): Promise<void> {
  const { payload } = req
  const order = (await payload.db.findOne({
    collection: 'orders',
    where: { id: { equals: input.order } },
    req,
  })) as Pick<Order, 'id' | 'code' | 'customer' | 'withdrawalRequestedAt'> | null
  if (!order?.withdrawalRequestedAt)
    throw new Error('Desistência: pedido sem a desistência gravada')
  const customerId = typeof order.customer === 'object' ? order.customer?.id : order.customer
  if (customerId == null) throw new Error('Desistência: pedido sem a conta da cliente')
  const user = await payload.db.findOne<Pick<User, 'id' | 'email'>>({
    collection: 'users',
    where: { id: { equals: customerId } },
    req,
  })
  if (!user?.email) throw new Error('Desistência: conta da cliente sem e-mail')
  const ref = orderRefOf(order)
  const link = `${payload.config.serverURL}/orders/${encodeURIComponent(ref)}`
  const message = {
    to: user.email,
    subject: CUSTOMER_WITHDRAWAL_EMAIL.subject(ref),
    text: CUSTOMER_WITHDRAWAL_EMAIL.body(ref, order.withdrawalRequestedAt, link),
  }
  const headers = sendOnceHeaders(`${CUSTOMER_WITHDRAWAL_TASK}/${job}`, message)
  await payload.sendEmail({ ...message, headers })
}

/** Tentativas da fila depois da 1ª. */
const ATTEMPTS = 5

export const customerWithdrawalTask: TaskConfig<typeof CUSTOMER_WITHDRAWAL_TASK> = {
  slug: CUSTOMER_WITHDRAWAL_TASK,
  label: 'Confirmar à cliente a desistência da compra (e-mail)',
  inputSchema: [{ name: 'order', type: 'number', required: true }],
  // Como o aviso ao dono: de 1 min em diante, dobrando; cobre o Resend fora por uma meia hora.
  retries: { attempts: ATTEMPTS, backoff: { type: 'exponential', delay: 60_000 } },
  handler: async ({ input, job, req }) => {
    await sendCustomerWithdrawal(req, input as CustomerWithdrawalInput, job.id)
    return { output: {} }
  },
  // A última falha: a cliente ficou sem a confirmação que a lei pede. O log avisa e o aviso ao
  // dono entra na fila, só com o número do pedido. Com um `req` novo, como em `outrosPix`: o aviso
  // fica fora da transação de quem encerra a tarefa presa (stuckJobs.ts), para uma falha do banco
  // ali não o apagar. O preço: se ela repetir, o dono pode receber 2.
  onFail: async ({ input, req, taskStatus }) => {
    if ((taskStatus?.totalTried ?? 0) < ATTEMPTS) return
    const { order } = input as CustomerWithdrawalInput
    req.payload.logger.error({
      msg: 'ALERTA: a confirmação da desistência por e-mail falhou de vez: avisar a cliente',
      order,
    })
    await queueOwnerAlert(await createLocalReq({}, req.payload), {
      kind: 'desistencia-sem-email',
      order,
    })
  },
}
