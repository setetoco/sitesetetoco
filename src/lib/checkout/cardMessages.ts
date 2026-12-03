/**
 * Cartão recusado → mensagem para o cliente pelo `status_detail` do Mercado Pago
 * (lista oficial: API de Payments, "Resultados da criação de um pagamento", conferida em
 * 03/12/2026). O que houve + o que fazer (conferir os dados, outro cartão ou Pix), sem
 * culpar o cliente. Só texto, sem nada de servidor: a tela do cartão usa direto. Da lista,
 * caem no texto genérico: `cc_rejected_card_type_not_allowed` (cartão múltiplo sem a função
 * crédito; espera texto do dono), `rejected_insufficient_data` e `rejected_by_regulations`
 * (nada que o cliente possa corrigir); o `bank_error` da lista é só de transferência, não
 * chega ao cartão. A Confirmação (`ConfirmationView.tsx`, `refusal`) usa este mapa só para a
 * tentativa de cartão (a `forma` que o servidor manda; sem ela, só os códigos `cc_*`): um Pix
 * recusado nunca recebe texto de cartão. Lá, os motivos de `PANEL_ONLY` (parcelas, pagamento
 * duplicado) ficam com o texto geral: o texto deles é do painel do Cartão.
 */

const OTHER_CARD = 'Use outro cartão ou pague com Pix.'
const NOT_APPROVED = `Não foi possível aprovar o pagamento com este cartão. ${OTHER_CARD}`
const GENERIC = `Não foi possível aprovar o pagamento. ${OTHER_CARD}`

const NO_LIMIT = `O cartão não tem limite disponível para esta compra. ${OTHER_CARD}`
const BANK_REFUSED = `O banco recusou o pagamento. ${OTHER_CARD}`

const MESSAGES: Record<string, string> = {
  cc_rejected_bad_filled_card_number: 'Confira o número do cartão e tente de novo.',
  cc_rejected_bad_filled_date: 'Confira a validade do cartão e tente de novo.',
  cc_rejected_bad_filled_security_code: 'Confira o código de segurança do cartão e tente de novo.',
  cc_rejected_bad_filled_other: 'Confira os dados do cartão e tente de novo.',
  cc_rejected_insufficient_amount: NO_LIMIT,
  insufficient_amount: NO_LIMIT,
  cc_rejected_call_for_authorize:
    'O banco do cartão pede que você autorize este pagamento. Fale com o banco e tente de novo, ou pague com Pix.',
  cc_rejected_card_disabled:
    'O cartão não está liberado para compras online. Fale com o banco, use outro cartão ou pague com Pix.',
  // Valor acima do teto do meio de pagamento (CAP, "Capacidade Máxima Permitida").
  cc_amount_rate_limit_exceeded: `O valor passa do limite permitido para este cartão. ${OTHER_CARD}`,
  cc_rejected_duplicated_payment:
    'Um pagamento igual a este acabou de ser feito. Confira no app do seu cartão se ele foi aprovado antes de tentar de novo. Se quiser pagar de novo, use outro cartão ou pague com Pix.',
  cc_rejected_high_risk: NOT_APPROVED,
  cc_rejected_max_attempts: `Você chegou ao limite de tentativas com este cartão. ${OTHER_CARD}`,
  cc_rejected_blacklist: NOT_APPROVED,
  // A loja não usa o 3-D Secure: sem desafio para refazer, só outro cartão ou Pix.
  cc_rejected_3ds_mandatory: NOT_APPROVED,
  cc_rejected_other_reason: BANK_REFUSED,
  rejected_by_bank: BANK_REFUSED,
  cc_rejected_invalid_installments:
    'Este cartão não aceita pagar nesse número de parcelas. Escolha outra opção, use outro cartão ou pague com Pix.',
  cc_rejected_card_error:
    'Não foi possível processar o cartão agora. Tente de novo em alguns minutos, use outro cartão ou pague com Pix.',
}

export function cardRejectionMessage(statusDetail: string): string {
  return Object.hasOwn(MESSAGES, statusDetail) ? MESSAGES[statusDetail]! : GENERIC
}
