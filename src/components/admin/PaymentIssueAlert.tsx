'use client'

import { Banner, useField } from '@payloadcms/ui'
import type { SelectFieldClientComponent } from 'payload'

import { ATTEMPT_ISSUES, isMoneyIssue, PAYMENT_ISSUES, REFUNDED_DETAIL } from '@/lib/orderIssue'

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
    'Atenção: pagamento aprovado sem pedido. O Mercado Pago aprovou esta tentativa depois de ela ter sido encerrada, e a loja não criou o pedido. A cliente está bloqueada: a conta dela não consegue comprar. Para liberar, reembolse o valor inteiro no Mercado Pago (a loja percebe sozinha) ou preencha o campo "Pedido" desta tentativa com o pedido dela. Antes, veja se ela já tem outro pedido pago.',
  [ATTEMPT_ISSUES.longReview]:
    'Atenção: cartão em análise no Mercado Pago há mais de 48 h, e o Mercado Pago não deixou cancelar. A cliente não consegue pagar este carrinho com Pix enquanto a análise não terminar. Confira no painel do Mercado Pago.',
  [ATTEMPT_ISSUES.amountMismatch]:
    'Atenção: pagamento com valor diferente. O Mercado Pago aprovou um valor ou moeda diferente desta tentativa, e a loja não criou o pedido. A cliente está bloqueada: a conta dela não consegue comprar. Para liberar, reembolse o valor inteiro no Mercado Pago (a loja percebe sozinha) ou preencha o campo "Pedido" desta tentativa com o pedido dela. Antes, veja se ela já tem outro pedido pago.',
}

/** O Pix em análise há mais de 24 h (item 2.9): a mesma marca, com o texto do dono. */
const PIX_LONG_REVIEW =
  'Atenção: um Pix está em análise no Mercado Pago há mais de 24 horas. Confira no painel do Mercado Pago.'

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
  // A análise longa do Pix (item 2.9) tem o seu texto: a do cartão fala do cancelamento.
  const { value: method } = useField<string>({ path: 'mercadopago.paymentMethodId' })
  // Dinheiro sem pedido já resolvido (reembolso inteiro, ou o pedido preenchido): a cliente não
  // está mais bloqueada, e a marca fica como registro.
  const { value: detail } = useField<string>({ path: 'mercadopago.statusDetail' })
  const { value: order } = useField<unknown>({ path: 'order' })
  if (!value) return null
  if (isMoneyIssue(value) && (detail === REFUNDED_DETAIL || order)) return null
  if (value === ATTEMPT_ISSUES.longReview && status !== 'pending') return null
  const message =
    value === ATTEMPT_ISSUES.longReview && method === 'pix' ? PIX_LONG_REVIEW : MESSAGE[value]
  return (
    <Banner type="error">
      {message ?? `Atenção: ${value}. Confira no painel do Mercado Pago.`}
    </Banner>
  )
}
