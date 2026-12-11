'use client'

import { Banner, useField } from '@payloadcms/ui'
import type { SelectFieldClientComponent } from 'payload'

import { ATTEMPT_ISSUES, PAYMENT_ISSUES } from '@/lib/orderIssue'

/**
 * A frase de cada marca: o que houve e o que fazer com o pedido (o dono decide; reembolso
 * manual até a etapa 15).
 */
const MESSAGE: Record<string, string> = {
  [PAYMENT_ISSUES.refunded]:
    'Atenção: pagamento estornado. O valor inteiro foi devolvido ao cliente no Mercado Pago. Não envie o pedido; se já enviou, confira no painel do Mercado Pago. O estoque não voltou sozinho.',
  [PAYMENT_ISSUES.partiallyRefunded]:
    'Atenção: pagamento com estorno parcial. Parte do valor foi devolvida ao cliente no Mercado Pago. Confira no painel do Mercado Pago o que foi devolvido antes de enviar.',
  [PAYMENT_ISSUES.chargedBack]:
    'Atenção: pagamento contestado. O cliente contestou o pagamento no cartão. Não envie o pedido até conferir a contestação no painel do Mercado Pago.',
  [ATTEMPT_ISSUES.approvedWithoutOrder]:
    'Atenção: pagamento aprovado sem pedido. O Mercado Pago aprovou esta tentativa depois de ela ter sido encerrada, e a loja não criou o pedido. Confira no painel do Mercado Pago e reembolse, ou combine o pedido com o cliente.',
  [ATTEMPT_ISSUES.longReview]:
    'Atenção: cartão em análise no Mercado Pago há mais de 48 h, e o Mercado Pago não deixou cancelar. A cliente não consegue pagar este carrinho com Pix enquanto a análise não terminar. Confira no painel do Mercado Pago.',
  [ATTEMPT_ISSUES.amountMismatch]:
    'Atenção: pagamento com valor diferente. O Mercado Pago aprovou um valor ou moeda diferente desta tentativa, e a loja não criou o pedido. Confira no painel do Mercado Pago e reembolse.',
}

/**
 * Alerta no topo do pedido pago cujo pagamento o Mercado Pago estornou ou contestou depois
 * (o webhook marca `paymentIssue`, D-0038), e no topo da tentativa que o MP aprovou sem virar
 * pedido (`transactions.paymentIssue`, P-1129).
 */
export const PaymentIssueAlert: SelectFieldClientComponent = ({ path }) => {
  const { value } = useField<string>({ path })
  // A análise longa só pede ação enquanto a tentativa está pendente: aprovada ou fechada depois,
  // a marca fica como registro, sem o alerta (que diria que o Pix segue barrado).
  const { value: status } = useField<string>({ path: 'status' })
  if (!value) return null
  if (value === ATTEMPT_ISSUES.longReview && status !== 'pending') return null
  return (
    <Banner type="error">
      {MESSAGE[value] ?? `Atenção: ${value}. Confira no painel do Mercado Pago.`}
    </Banner>
  )
}
