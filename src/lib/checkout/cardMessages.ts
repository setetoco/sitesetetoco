/**
 * Cartão recusado → mensagem para o cliente pelo `status_detail` do Mercado Pago
 * (lista oficial: Checkout Transparente, "Resultados de cobrança"). O que houve + o
 * que fazer (conferir os dados, outro cartão ou Pix), sem culpar o cliente. Só texto,
 * sem nada de servidor: a tela do cartão usa direto.
 */

const OTHER_CARD = 'Use outro cartão ou pague com Pix.'
const NOT_APPROVED = `Não foi possível aprovar o pagamento com este cartão. ${OTHER_CARD}`
const GENERIC = `Não foi possível aprovar o pagamento. ${OTHER_CARD}`

const MESSAGES: Record<string, string> = {
  cc_rejected_bad_filled_card_number: 'Confira o número do cartão e tente de novo.',
  cc_rejected_bad_filled_date: 'Confira a validade do cartão e tente de novo.',
  cc_rejected_bad_filled_security_code: 'Confira o código de segurança do cartão e tente de novo.',
  cc_rejected_bad_filled_other: 'Confira os dados do cartão e tente de novo.',
  cc_rejected_insufficient_amount: `O cartão não tem limite disponível para esta compra. ${OTHER_CARD}`,
  cc_rejected_call_for_authorize:
    'O banco do cartão pede que você autorize este pagamento. Fale com ele e tente de novo, ou pague com Pix.',
  cc_rejected_card_disabled:
    'O cartão não está liberado para compras online. Fale com o banco, use outro cartão ou pague com Pix.',
  // Valor acima do teto do meio de pagamento (CAP, "Capacidade Máxima Permitida").
  cc_amount_rate_limit_exceeded: `O valor passa do limite permitido para este cartão. ${OTHER_CARD}`,
  cc_rejected_duplicated_payment:
    'Já existe um pagamento igual a este. Confira a fatura do cartão antes de tentar de novo.',
  cc_rejected_high_risk: NOT_APPROVED,
  cc_rejected_max_attempts: `Você chegou ao limite de tentativas com este cartão. ${OTHER_CARD}`,
  cc_rejected_blacklist: NOT_APPROVED,
  cc_rejected_other_reason: `O banco recusou o pagamento. ${OTHER_CARD}`,
}

export function cardRejectionMessage(statusDetail: string): string {
  return Object.hasOwn(MESSAGES, statusDetail) ? MESSAGES[statusDetail]! : GENERIC
}
