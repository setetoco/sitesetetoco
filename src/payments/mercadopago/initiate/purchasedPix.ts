import type { PayloadRequest } from 'payload'

import { cartPurchased } from '@/lib/checkout/purchase'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { OTHER_PIX_TASK, PAYMENT_QUEUE } from '@/payments/jobs/names'
import { markPaymentWork } from '@/payments/jobs/queued'

import type { MercadoPagoGateway, PaymentResponse } from '../client'
import { cancelPix } from './previousAttempts'

/*
 * O Pix criado num carrinho comprado durante a criação (P-1155): o `initiate` relê o carrinho
 * depois de gravar o id do MP e, comprado por outra tentativa, cancela este Pix (o QR não vai
 * para a tela); comprado por esta (o aviso do MP chegou antes de a criação voltar, item 1.9), a
 * tela vai à Confirmação.
 */

/**
 * O carrinho já foi comprado (`purchasedAt`, gravado com a tentativa paga). Lido do banco agora.
 * A leitura falhou: `'unknown'`, com o erro no log; quem chama não mostra o código (talvez
 * comprado: seriam 2 pagamentos do mesmo carrinho).
 */
export async function purchasedMeanwhile(
  req: PayloadRequest,
  cartID: number,
  transactionID: number,
): Promise<boolean | 'unknown'> {
  try {
    return await cartPurchased(req.payload, cartID, req)
  } catch (error) {
    req.payload.logger.error({
      msg: 'Falha ao reler o carrinho depois de criar o Pix',
      transactionID,
      ...safeErrorFields(error),
    })
    return 'unknown'
  }
}

/**
 * A tentativa foi paga e liquidada aqui (o aviso do MP chegou antes de a criação voltar). A
 * leitura falhou: não (segue o caminho do carrinho comprado, que não cobra de novo).
 */
export async function paidHere(req: PayloadRequest, transactionID: number): Promise<boolean> {
  try {
    const tx = await req.payload.findByID({
      collection: 'transactions',
      id: transactionID,
      depth: 0,
      // A tentativa que este pagamento acabou de criar, para a conta já conferida (`buyerOf`).
      overrideAccess: true,
      req,
    })
    return tx.status === 'succeeded'
  } catch (error) {
    req.payload.logger.error({
      msg: 'Falha ao reler a tentativa depois de criar o Pix',
      transactionID,
      ...safeErrorFields(error),
    })
    return false
  }
}

/**
 * Cancela no MP o Pix recém-criado num carrinho já comprado (o cliente nunca viu o QR). O
 * `cancelPix` aplica a resposta e manda ao log o que ficar aberto. Ficou aberto, ainda sendo
 * gerado (`created` sem código, P-1106: a API não o cancela agora) ou o banco falhou: a fila
 * tenta de novo (a tarefa `outrosPix` do carrinho, que lê este Pix pelo id já gravado). A
 * resposta não muda: o carrinho está comprado de qualquer jeito.
 */
export async function cancelPurchasedPix(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  transactionID: number,
  cartID: number,
  created: PaymentResponse,
): Promise<void> {
  const { payload } = req
  try {
    const tx = await payload.findByID({
      collection: 'transactions',
      id: transactionID,
      depth: 0,
      // A tentativa que este pagamento acabou de criar, para a conta já conferida (`buyerOf`).
      overrideAccess: true,
      req,
    })
    const result = await cancelPix(req, client, tx, created)
    if (
      result !== 'open' &&
      result !== 'unknown' &&
      result !== 'unsettled' &&
      result !== 'generating'
    ) {
      return
    }
  } catch (error) {
    payload.logger.error({
      msg: 'Falha ao cancelar o Pix de um carrinho já comprado',
      transactionID,
      ...safeErrorFields(error),
    })
  }
  try {
    await payload.jobs.queue({
      task: OTHER_PIX_TASK,
      queue: PAYMENT_QUEUE,
      input: { cart: cartID, paid: transactionID },
    })
    markPaymentWork(req)
  } catch (error) {
    payload.logger.error({
      msg: 'ALERTA: Pix de um carrinho já comprado ficou aberto e não entrou na fila',
      transactionID,
      ...safeErrorFields(error),
    })
  }
}
