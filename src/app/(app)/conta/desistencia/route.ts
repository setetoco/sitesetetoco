import { z } from 'zod'

import { checkRole } from '@/access/utilities'
import { ACCOUNT_MESSAGES, accountBody, accountFail } from '@/lib/auth/accountRoute'
import { requestWithdrawal } from '@/lib/order/withdrawal'
import { WITHDRAWAL_MESSAGES } from '@/lib/order/withdrawalMessages'
import { WITHDRAWAL_REASONS, type WithdrawalReason } from '@/lib/order/withdrawalReasons'
import { signedInGate } from '@/lib/rateLimit/route'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { kickPaymentQueue } from '@/payments/jobs/kick'
import { queuedPaymentWork } from '@/payments/jobs/queued'

/**
 * Tempo máximo na hospedagem (P-1140): o de todas as rotas do checkout e da conta, que falam com o
 * Mercado Pago ou mandam e-mail depois da resposta (tests/int/max-duration.int.spec.ts).
 */
export const maxDuration = 120

/**
 * `POST /conta/desistencia` com `{ pedido, motivo? }`, logada: a desistência da compra pela loja
 * (P-1185; Decreto 7.962, art. 5º), do pedido inteiro (`requestWithdrawal`).
 * - 200 `{ ok, pedido, em, nova }`: gravada agora (`nova`) ou já estava; `em` é a data e a hora
 *   do servidor. Repetir devolve a mesma confirmação, sem novo e-mail.
 * - 400: corpo fora do formato; 401: sem login; 403: de outro site (D-0052, `fromForeignSite`).
 * - 404: pedido que não existe, de outra conta, ou conta que não compra (a mesma resposta).
 * - 409: a situação não deixa (estorno, contestação, problema interno, cancelado): a tela mostra
 *   o contato. 429: limite por IP, contado só depois do login (`signedInGate`). 503: falha do banco
 *   ou da fila (nada gravado).
 */
const reasons = Object.keys(WITHDRAWAL_REASONS) as [WithdrawalReason, ...WithdrawalReason[]]
const schema = z.object({
  pedido: z.string().min(1).max(40),
  motivo: z.enum(reasons).nullish(),
})

const noStore = { 'Cache-Control': 'no-store' }

export async function POST(request: Request): Promise<Response> {
  try {
    const gate = await signedInGate(request, { ip: 'withdrawal', foreignSite: true }, (status) =>
      accountFail(status, status === 401 ? ACCOUNT_MESSAGES.login : ACCOUNT_MESSAGES.invalid),
    )
    if (!gate.ok) return gate.response
    const { payload, user } = gate
    const body = await accountBody(request, schema)
    if (!body) return accountFail(400, ACCOUNT_MESSAGES.invalid)
    if (!checkRole(['customer'], user)) return accountFail(404, WITHDRAWAL_MESSAGES.notFound)
    const { result, req } = await requestWithdrawal(
      payload,
      user.id,
      body.pedido,
      body.motivo ?? undefined,
    )
    if (result.status === 'notFound') return accountFail(404, WITHDRAWAL_MESSAGES.notFound)
    if (result.status === 'refused') return accountFail(409, WITHDRAWAL_MESSAGES.refused)
    // Os 2 e-mails saem em segundos, sem esperar o agendador (o `after` do Next).
    if (queuedPaymentWork(req)) kickPaymentQueue(payload)
    return Response.json(
      { ok: true, pedido: result.ref, em: result.at, nova: result.first },
      { headers: noStore },
    )
  } catch (error) {
    // Só o nome e o código do erro: a mensagem do banco repete os parâmetros da consulta.
    console.error('Desistência: falha ao gravar', safeErrorFields(error))
    return accountFail(503, ACCOUNT_MESSAGES.unavailable)
  }
}
