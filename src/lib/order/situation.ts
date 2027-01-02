import { PAYMENT_ISSUES } from '@/lib/orderIssue'
import type { Order } from '@/payload-types'

/**
 * O que a regra lê do pedido: o status e as marcas, que só o servidor tem (a cliente nunca as
 * recebe: passo 1 da parte 5). `withdrawalRequestedAt` é a desistência pela loja (passo 9).
 */
export type SituationInput = Pick<Order, 'status' | 'stockIssue' | 'paymentIssue'> & {
  withdrawalRequestedAt?: string | null
  /**
   * O alerta de fraude do Mercado Pago e a liberação do dono (D-0115). Opcionais porque a leitura
   * com `select` do Payload os tipa assim mesmo quando os pede; quem lê o pedido para a situação os
   * pede (`ORDER_FIELDS` em status.ts e read.ts, cobertos por teste).
   */
  fraudAlertAt?: string | null
  fraudReleasedAt?: string | null
}

export type SituationKey =
  | 'paid'
  | 'completed'
  | 'cancelled'
  | 'refunded'
  | 'partiallyRefunded'
  | 'chargedBack'
  | 'inReview'
  | 'withdrawalRequested'

/** A situação que a tela mostra, já resolvida no servidor. */
export type Situation = {
  key: SituationKey
  /** O texto para a cliente (lote da parte 5, D-0056). */
  label: string
  /** O botão "Desistir da compra" aparece (decisão 1). */
  canWithdraw: boolean
  /** A tela mostra o contato da loja no lugar do botão (estorno parcial, contestação, em análise). */
  showContact: boolean
}

/** Textos aprovados no lote da parte 5 (D-0056). */
const SITUATION_LABELS: Record<SituationKey, string> = {
  paid: 'Pagamento aprovado',
  completed: 'Concluído',
  cancelled: 'Cancelado',
  refunded: 'Pagamento devolvido',
  partiallyRefunded: 'Parte do pagamento devolvida',
  chargedBack: 'Pagamento contestado',
  inReview: 'Em análise pela loja',
  withdrawalRequested: 'Desistência recebida',
}

/**
 * A data de chegada é promessa: só o pedido que segue normal a mostra, na tela do pedido e na
 * Confirmação. Com problema (em análise, devolvido, contestado, cancelado, desistência), ninguém
 * sabe se ele vai chegar; a situação nova também fica sem a data até entrar aqui.
 */
const ARRIVING = ['paid', 'completed'] as const
export type ArrivingKey = (typeof ARRIVING)[number]

export const promisesArrival = (key: SituationKey): key is ArrivingKey =>
  (ARRIVING as readonly SituationKey[]).includes(key)

const situation = (
  key: SituationKey,
  flags: { canWithdraw?: boolean; showContact?: boolean } = {},
): Situation => ({
  key,
  label: SITUATION_LABELS[key],
  canWithdraw: flags.canWithdraw ?? false,
  showContact: flags.showContact ?? false,
})

/** O alerta de fraude do Mercado Pago segura o pedido até o dono liberar (D-0115). */
const fraudHeld = (order: Pick<SituationInput, 'fraudAlertAt' | 'fraudReleasedAt'>) =>
  !!order.fraudAlertAt && !order.fraudReleasedAt

/**
 * A situação do pedido, numa regra só (passo 5 da parte 5). Sai das marcas, nunca só do status
 * cru: o estorno e a contestação não mudam o status, só gravam a marca (D-0038). Da mais forte
 * para a mais fraca:
 * 1. dinheiro devolvido inteiro (só a marca, lida no Mercado Pago, D-0100): nada a fazer;
 * 2. alerta de fraude do Mercado Pago que o dono ainda não liberou: "Em análise pela loja", sem o
 *    botão, com o contato (D-0115); vem antes da contestação, que costuma seguir o alerta;
 * 3. contestação e estorno parcial: sem o botão, com o contato (decisão 1);
 * 4. problema interno (pago sem estoque, em dobro): "Em análise pela loja", sem o botão
 *    (decisão 6), com o contato; o termo interno nunca chega à cliente;
 * 5. desistência já pedida: sem o botão (repetir mostra a mesma confirmação);
 * 6. cancelado (e o andamento `refunded` sem a marca: ninguém disse que o dinheiro voltou);
 * 7. pago ou concluído: o botão aparece; o prazo da lei o dono confere (decisão 1);
 * 8. andamento que a loja não conhece: o mais seguro, "Em análise pela loja".
 * A gravação da desistência usa a mesma regra (`WITHDRAWABLE` em `withdrawal.ts`).
 */
export function orderSituation(order: SituationInput): Situation {
  if (order.paymentIssue === PAYMENT_ISSUES.refunded) return situation('refunded')
  if (fraudHeld(order)) return situation('inReview', { showContact: true })
  if (order.paymentIssue === PAYMENT_ISSUES.chargedBack) {
    return situation('chargedBack', { showContact: true })
  }
  if (order.paymentIssue === PAYMENT_ISSUES.partiallyRefunded) {
    return situation('partiallyRefunded', { showContact: true })
  }
  // Qualquer marca de problema interno (`STOCK_ISSUE`, `DOUBLE_PAYMENT` ou outra que venha).
  if (order.stockIssue) return situation('inReview', { showContact: true })
  if (order.withdrawalRequestedAt) return situation('withdrawalRequested')
  const { status } = order
  switch (status) {
    case 'cancelled':
    case 'refunded':
      return situation('cancelled')
    case 'completed':
      return situation('completed', { canWithdraw: true })
    case 'processing':
    case null:
    case undefined:
      return situation('paid', { canWithdraw: true })
    default: {
      // Andamento novo no banco sem linha aqui reprova o `tsc`.
      const unknown: never = status
      void unknown
      return situation('inReview', { showContact: true })
    }
  }
}
