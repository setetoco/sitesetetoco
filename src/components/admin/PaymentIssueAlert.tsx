'use client'

import { Banner, useField } from '@payloadcms/ui'
import type { SelectFieldClientComponent } from 'payload'

import {
  ATTEMPT_ISSUES,
  DISPUTE_DETAILS,
  CHECKED_MONEY_ADVICE,
  HELD_MONEY_ADVICE,
  isMoneyIssue,
  PAYMENT_ISSUES,
  REFUNDED_DETAIL,
} from '@/lib/orderIssue'

/**
 * A frase de cada marca: o que houve e o que fazer com o pedido (o dono decide; reembolso
 * manual até a etapa 15).
 */
const MESSAGE: Record<string, string> = {
  [PAYMENT_ISSUES.refunded]:
    'Atenção: pagamento estornado. O valor inteiro foi devolvido à cliente no Mercado Pago. Não envie o pedido; se já enviou, confira no painel do Mercado Pago. O estoque não voltou sozinho.',
  [PAYMENT_ISSUES.partiallyRefunded]:
    'Atenção: pagamento com estorno parcial. Parte do valor foi devolvida à cliente no Mercado Pago. Confira no painel do Mercado Pago o que foi devolvido antes de enviar.',
  [PAYMENT_ISSUES.chargedBack]:
    'Atenção: pagamento contestado no Mercado Pago. Não envie o pedido até conferir a contestação no painel do Mercado Pago.',
  [ATTEMPT_ISSUES.approvedWithoutOrder]: `Atenção: pagamento aprovado sem pedido. O Mercado Pago aprovou esta tentativa depois de ela ter sido encerrada, ou devolveu parte do valor antes de a loja criar o pedido. Confira no painel do Mercado Pago. ${HELD_MONEY_ADVICE}`,
  // A mesma frase do aviso por e-mail (`cartao-em-analise`, D-0107).
  [ATTEMPT_ISSUES.longReview]:
    'Atenção: cartão em análise no Mercado Pago há mais de 48 h, e o Mercado Pago não deixou cancelar. A cliente já pode pagar de novo. Se os dois forem aprovados, devolva um pelo painel do Mercado Pago.',
  [ATTEMPT_ISSUES.cardStuck]:
    'Atenção: pagamento com cartão parado no Mercado Pago há mais de 1 hora, que a loja não conseguiu cancelar ou conferir. Enquanto isso, a cliente não consegue comprar. Confira no painel do Mercado Pago.',
  // A mesma marca vale para o valor que a loja não conseguiu ler (`valor-ilegivel`): o e-mail diz
  // qual dos 2, e o "antes de reembolsar" vale para os dois.
  [ATTEMPT_ISSUES.amountMismatch]: `Atenção: pagamento com valor diferente. O Mercado Pago aprovou um valor ou moeda diferente desta tentativa, ou um valor que a loja não conseguiu ler (o e-mail do aviso diz qual), e a loja não criou o pedido. Confira o valor no painel do Mercado Pago antes de reembolsar. ${CHECKED_MONEY_ADVICE}`,
}

/** O dinheiro sem pedido que a cliente contestou: ela já pode comprar. Texto do dono (24/12/2026). */
const DISPUTED =
  'Atenção: pagamento sem pedido contestado pela cliente. Ela pode comprar normalmente. Acompanhe a contestação no painel do Mercado Pago antes de reembolsar. Se o pagamento voltar a aprovado, a loja avisa você por e-mail.'

/**
 * O fim da contestação do pedido (C2, P-2080), como a fila o leu na API de contestações
 * (`chargebackOutcome`). A favor da loja, a decisão fica como registro, sem o vermelho; a favor da
 * cliente, o vermelho fica. Rascunhos para o dono aprovar (decisão 5 da lista dos avisos).
 */
const CHARGEBACK_WON =
  'Contestação resolvida a favor da loja. Confira no painel do Mercado Pago se o valor está na conta da loja. Se ainda não enviou o pedido, envie só depois dessa conferência.'
const CHARGEBACK_LOST =
  'Atenção: contestação resolvida contra a loja. O Mercado Pago desconta o valor da conta da loja. Não envie o pedido. Se já enviou, confira no painel do Mercado Pago o que foi descontado. O estoque não volta sozinho: se o pedido não vai sair, devolva as unidades em "Ajustar estoque".'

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
  // A análise longa e o cartão parado só pedem ação enquanto a tentativa está pendente: aprovada
  // ou fechada depois, a marca fica como registro, sem o alerta.
  const { value: status } = useField<string>({ path: 'status' })
  // A análise longa do Pix (item 2.9) tem o seu texto: a do cartão fala do cancelamento.
  const { value: method } = useField<string>({ path: 'mercadopago.paymentMethodId' })
  // Dinheiro sem pedido já resolvido (reembolso inteiro, ou a tentativa paga, que virou pedido): a
  // cliente não está mais bloqueada, e a marca fica como registro. Na tentativa paga com a marca "valor diferente", o
  // pedido é de outro pagamento: o de valor errado segue com a loja, e o alerta fica até a loja tirar a
  // marca (`clearExtraMoney`).
  const { value: detail } = useField<string>({ path: 'mercadopago.statusDetail' })
  // Só no pedido: a tentativa não tem o campo.
  const { value: outcome } = useField<string>({ path: 'chargebackOutcome' })
  if (!value) return null
  if (value === PAYMENT_ISSUES.chargedBack && outcome === 'ganha') {
    return <Banner type="info">{CHARGEBACK_WON}</Banner>
  }
  if (value === PAYMENT_ISSUES.chargedBack && outcome === 'perdida') {
    return <Banner type="error">{CHARGEBACK_LOST}</Banner>
  }
  const paid = status === 'succeeded'
  const extraMoney = value === ATTEMPT_ISSUES.amountMismatch && paid
  if (isMoneyIssue(value) && !extraMoney && (detail === REFUNDED_DETAIL || paid)) return null
  const openOnly = value === ATTEMPT_ISSUES.longReview || value === ATTEMPT_ISSUES.cardStuck
  if (openOnly && status !== 'pending') return null
  // A mesma regra que libera a cliente (`isReleasedMoney`). Na paga, o detalhe é do pagamento do pedido.
  const disputed =
    isMoneyIssue(value) &&
    !extraMoney &&
    status !== 'pending' &&
    DISPUTE_DETAILS.includes(detail ?? '')
  const message = disputed
    ? DISPUTED
    : value === ATTEMPT_ISSUES.longReview && method === 'pix'
      ? PIX_LONG_REVIEW
      : MESSAGE[value]
  return (
    <Banner type="error">
      {message ?? `Atenção: ${value}. Confira no painel do Mercado Pago.`}
    </Banner>
  )
}
