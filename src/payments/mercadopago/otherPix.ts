import type { PayloadRequest } from 'payload'

import { safeErrorFields } from '@/lib/safeErrorFields'
import type { Transaction } from '@/payload-types'
import { logFailure } from '@/payments/jobs/tries'

import type { MercadoPagoGateway } from './client'
import { attemptsOf, cancelPix, isPixShown } from './initiate/previousAttempts'
import { pixAwaitingCode } from './orderMapping'
import { generatingPixExpired, sameReference, settlePayment } from './settle'

/**
 * Um pagamento do carrinho virou pedido: os outros Pix com QR mostrado que ainda estão
 * `pending` nele são cancelados no MP "se der" (P-1127, P-1414), para ninguém pagar duas
 * vezes. Roda na fila (`otherPixTask`), enfileirado na mesma transação do pedido: o aviso do MP
 * não espera os cancelamentos, e nada se perde se o servidor cair no meio. Cada Pix é lido
 * antes: só o da própria tentativa (mesma referência) é cancelado; o que já não está pendente
 * é aplicado como o webhook (pago vira o pedido "pagamento em dobro"). O `cancelPix` aplica a
 * resposta e manda ao log o que ficar aberto. Só o carrinho pago: o Pix de outro carrinho da
 * conta é outra compra. Devolve quantas falhas houve (cada uma já no log: a fila tenta de novo)
 * e quantos Pix ainda estão sendo gerados dentro da validade (P-1106: a API não os cancela, e
 * o código pode chegar a qualquer instante; quem chama volta a eles mais tarde). `only`: só
 * esta tentativa (o Pix sendo gerado de um checkout que mudou, `pix-aberto`).
 */
export async function cancelOtherPix(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  cartID: number,
  paidID: number,
  only?: number | null,
  stillDiscarded?: () => Promise<boolean>,
): Promise<{ failures: number; generating: number }> {
  let open
  try {
    // A tentativa paga já está `succeeded`: fica de fora. Com `only`, só ela.
    open = (await attemptsOf(req, cartID, ['pending'])).filter(
      (tx) => isPixShown(tx) && (only == null || tx.id === only),
    )
  } catch (error) {
    // Falha que a fila repete: o alerta só na última tentativa (P-1157).
    logFailure(req, {
      msg: 'Falha ao buscar os outros Pix do carrinho comprado',
      transactionID: paidID,
      ...safeErrorFields(error),
    })
    return { failures: 1, generating: 0 }
  }
  let failures = 0
  let generating = 0
  for (const tx of open) {
    try {
      if ((await cancelOne(req, client, tx, stillDiscarded)) === 'generating') generating++
    } catch (error) {
      failures++
      logFailure(req, {
        msg: 'Falha ao cancelar o outro Pix do carrinho comprado',
        transactionID: tx.id,
        ...safeErrorFields(error),
      })
    }
  }
  return { failures, generating }
}

const PIX_STILL_OPEN = 'O outro Pix do carrinho comprado continua aberto no Mercado Pago'

const OTHER_PIX_IN_REVIEW =
  'ALERTA: outro Pix do carrinho comprado está em análise no Mercado Pago: pode ser aprovado'

/** O Pix sendo gerado que passou da validade: ninguém o paga mais (a conferência o fecha). */
const GENERATING_EXPIRED = 'Pix sem código passou da validade: ninguém o paga'

/**
 * Cancela um outro Pix. `generating`: ainda sendo gerado no MP e dentro da validade, sem
 * cancelar (a API não cancela) e sem alerta; passou da validade, só o aviso, e nada a esperar.
 */
async function cancelOne(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  tx: Transaction,
  stillDiscarded?: () => Promise<boolean>,
): Promise<'generating' | void> {
  const read = await client.getPayment(tx.mercadopago!.paymentId!)
  if (!sameReference(tx, read)) {
    req.payload.logger.error({
      msg: 'Outro Pix do carrinho comprado não cancelado: o pagamento do MP aponta para outra transação',
      transactionID: tx.id,
      paymentId: tx.mercadopago!.paymentId,
    })
    return
  }
  if (pixAwaitingCode(read, tx.mercadopago)) {
    if (!generatingPixExpired(tx, read)) return 'generating'
    req.payload.logger.warn({ msg: GENERATING_EXPIRED, transactionID: tx.id })
    return
  }
  if (read.status === 'pending') {
    // O Pix antigo de um checkout mudado (`only`): conferido de novo logo antes de cancelar, depois
    // da leitura no MP, porque a cliente pode ter voltado ao checkout dele nesse meio-tempo.
    if (stillDiscarded && !(await stillDiscarded())) return
    const result = await cancelPix(req, client, tx, read)
    // Ficou aberto no MP (o alerta já foi ao log): a falha faz a fila tentar de novo.
    if (result === 'open' || result === 'unknown') throw new Error(PIX_STILL_OPEN)
    if (result === 'generating') return 'generating'
    return
  }
  await settlePayment(req, read)
  // Em análise no MP (`in_review`): não se cancela e pode virar pago (no sandbox, mais de 30 min
  // assim, sem aviso): o alerta, só com o id da tentativa.
  if (read.status === 'in_process') {
    req.payload.logger.error({ msg: OTHER_PIX_IN_REVIEW, transactionID: tx.id })
  }
}
