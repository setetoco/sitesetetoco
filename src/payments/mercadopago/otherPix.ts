import type { PayloadRequest } from 'payload'

import { safeErrorFields } from '@/lib/safeErrorFields'
import type { Transaction } from '@/payload-types'

import type { MercadoPagoGateway } from './client'
import { attemptsOf, cancelPix, isPixShown } from './initiate/previousAttempts'
import { sameReference, type SettleOptions, settlePayment } from './settle'

/**
 * Um pagamento do carrinho virou pedido (webhook ou estado da compra): os outros Pix com QR
 * mostrado que ainda estão `pending` nele são cancelados no MP "se der" (P-1127, P-1414),
 * para ninguém pagar duas vezes. Cada um é lido antes: só o da própria tentativa (mesma
 * referência) é cancelado; o que já não está pendente é aplicado como o webhook (pago vira o
 * pedido "pagamento em dobro"). O `cancelPix` aplica a resposta e manda ao log o que ficar
 * aberto. Uma falha não sobe: o pedido já está gravado, e o erro fica no log. Só o carrinho
 * pago: o Pix de outro carrinho da conta é outra compra.
 * O novo pagamento (`settlePreviousAttempts`) não usa isto: ele já cancela os Pix que leu.
 */
export function cancelOtherPix(
  req: PayloadRequest,
  client: MercadoPagoGateway,
): NonNullable<SettleOptions['afterOrder']> {
  return async (cartID, paidID) => {
    let open
    try {
      // A tentativa paga já está `succeeded`: fica de fora.
      open = (await attemptsOf(req, cartID, ['pending'])).filter(isPixShown)
    } catch (error) {
      req.payload.logger.error({
        msg: 'Falha ao buscar os outros Pix do carrinho comprado',
        transactionID: paidID,
        ...safeErrorFields(error),
      })
      return
    }
    for (const tx of open) {
      try {
        await cancelOne(req, client, tx)
      } catch (error) {
        req.payload.logger.error({
          msg: 'Falha ao cancelar o outro Pix do carrinho comprado',
          transactionID: tx.id,
          ...safeErrorFields(error),
        })
      }
    }
  }
}

const OTHER_PIX_IN_REVIEW =
  'ALERTA: outro Pix do carrinho comprado está em análise no Mercado Pago: pode ser aprovado'

async function cancelOne(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  tx: Transaction,
): Promise<void> {
  const read = await client.getPayment(tx.mercadopago!.paymentId!)
  if (!sameReference(tx, read)) {
    req.payload.logger.error({
      msg: 'Outro Pix do carrinho comprado não cancelado: o pagamento do MP aponta para outra transação',
      transactionID: tx.id,
      paymentId: tx.mercadopago!.paymentId,
    })
    return
  }
  if (read.status === 'pending') return void (await cancelPix(req, client, tx, read))
  await settlePayment(req, read)
  // Em análise no MP (`in_review`): não se cancela e pode virar pago (no sandbox, mais de 30 min
  // assim, sem aviso): o alerta, só com o id da tentativa.
  if (read.status === 'in_process') {
    req.payload.logger.error({ msg: OTHER_PIX_IN_REVIEW, transactionID: tx.id })
  }
}
