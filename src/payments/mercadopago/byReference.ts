import type { PayloadRequest } from 'payload'

import { NOT_CHARGING } from '@/lib/checkout/notCharging'
import { safeErrorFields } from '@/lib/safeErrorFields'
import type { Transaction } from '@/payload-types'

import type { MercadoPagoGateway, PaymentResponse, PaymentSearchResult } from './client'
import { concludeHeld } from './initiate/previousAttempts'
import { closeNotFound, PREVIOUS_ATTEMPT_GRACE_MS, settlePayment } from './settle'

/** Quem confere: o estado da compra (a tela) ou a conferência periódica (a fila). */
export type ReferenceVia = 'estado da compra' | 'conferência periódica'

const LOG_PREFIX: Record<ReferenceVia, string> = {
  'estado da compra': 'Estado da compra',
  'conferência periódica': 'Conferência periódica',
}

/**
 * A tentativa sem resposta do MP gravada (sem `paymentId`: cartão cobrado lá e não registrado
 * aqui, webhook perdido): a busca pela referência só aponta os pagamentos dela; cada um é lido
 * e aplicado (`settle`, por padrão `settlePayment`), e o `settlePayment` grava o `paymentId` do
 * 1º que tem o valor certo. Por isso vão por estado de cobrança: um recusado não fica com a
 * tentativa de um pagamento aprovado ou que o MP ainda pode aprovar. Nada no MP depois da
 * espera do servidor (`PREVIOUS_ATTEMPT_GRACE_MS`): a tentativa nunca chegou lá e fecha como não
 * cobrada, com o alerta (decisão do dono, 07/12/2026). A falha da busca sobe; a de cada
 * pagamento achado vai ao log. A que tem dinheiro sem pedido só é liberada com todos eles resolvidos
 * (`concludeHeld`).
 */
export async function settleByReference(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  tx: Transaction,
  {
    now,
    via,
    settle = async (payment) => {
      await settlePayment(req, payment)
    },
  }: { now: number; via: ReferenceVia; settle?: (payment: PaymentResponse) => Promise<void> },
): Promise<void> {
  const { payload } = req
  const prefix = LOG_PREFIX[via]
  const results = await client.searchPayments(tx.mercadopago!.reference!, tx.createdAt)
  if (results.length === 0 && now - Date.parse(tx.createdAt) >= PREVIOUS_ATTEMPT_GRACE_MS) {
    try {
      await closeNotFound(req, tx.id, via)
    } catch (error) {
      payload.logger.error({
        msg: `${prefix}: falha ao fechar a tentativa sem cobrança`,
        transactionID: tx.id,
        ...safeErrorFields(error),
      })
    }
  }
  let failed = false
  const read: PaymentResponse[] = []
  for (const found of byChargeState(results)) {
    // Cada achado com a sua falha: a de um não impede os aprovados de serem aplicados. Os
    // outros param na 1ª falha: o pagamento que falhou pode ser o desta tentativa, e um
    // recusado aplicado depois ficaria com ela (`paymentId` gravado, tentativa fechada),
    // deixando um aprovado sem pedido. A leitura seguinte tenta de novo.
    if (failed && found.status !== 'approved') break
    try {
      const payment = await client.getPayment(String(found.id))
      read.push(payment)
      await settle(payment)
    } catch (error) {
      failed = true
      payload.logger.error({
        msg: `${prefix}: falha ao aplicar o pagamento achado pela referência`,
        transactionID: tx.id,
        paymentId: String(found.id),
        ...safeErrorFields(error),
      })
    }
  }
  if (failed || read.length === 0) return
  // Com dinheiro sem pedido, nenhum deles sozinho a resolve: todos juntos.
  const asLeft = await payload.findByID({
    collection: 'transactions',
    id: tx.id,
    depth: 0,
    overrideAccess: true,
    req,
  })
  await concludeHeld(req, asLeft, read)
}

/** 0: aprovado; 1: ainda pode cobrar (em análise, pendente, autorizado, desconhecido); 2: não cobra. */
const chargeRank = ({ status }: PaymentSearchResult): number =>
  status === 'approved' ? 0 : NOT_CHARGING.has(status ?? '') ? 2 : 1

/**
 * Os pagamentos achados por estado de cobrança: os aprovados, depois os que ainda podem
 * cobrar (um Pix pendente também: o cliente pode pagá-lo) e, por último, os que não
 * cobram (`NOT_CHARGING`). Em cada grupo, a ordem em que vieram.
 */
const byChargeState = (found: PaymentSearchResult[]): PaymentSearchResult[] =>
  [...found].sort((a, b) => chargeRank(a) - chargeRank(b))
