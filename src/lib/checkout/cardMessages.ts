/**
 * Cartão recusado → mensagem para o cliente pelo `status_detail` da API de Orders do Mercado
 * Pago, guardado como veio (`transactions.payments[].status_detail`; lista oficial "Por que
 * um pagamento é recusado", conferida e medida no sandbox com os titulares de teste em
 * 05/12/2026; tabela aprovada pelo dono). O que houve + o que fazer (conferir os dados,
 * outro cartão ou Pix), sem culpar o cliente. Só texto, sem nada de servidor: a tela do
 * cartão usa direto. Caem no texto genérico: `3ds_challenge_expired` (a loja não usa 3DS),
 * `expired` (o cartão encerrado por tempo) e todo código desconhecido. A Confirmação
 * (`ConfirmationView.tsx`, `refusal`) usa este mapa só para a tentativa de cartão (a `forma`
 * que o servidor manda): um Pix recusado nunca recebe texto de cartão. Lá, os motivos de
 * `PANEL_ONLY` (parcelas, pagamento duplicado) ficam com o texto geral: o texto deles é do
 * painel do Cartão.
 */

const OTHER_CARD = 'Use outro cartão ou pague com Pix.'
const NOT_APPROVED = `Não foi possível aprovar o pagamento com este cartão. ${OTHER_CARD}`
const GENERIC = `Não foi possível aprovar o pagamento. ${OTHER_CARD}`

const NO_LIMIT = `O cartão não tem limite disponível para esta compra. ${OTHER_CARD}`
const BANK_REFUSED = `O banco recusou o pagamento. ${OTHER_CARD}`
const CHECK_DATA = 'Confira os dados do cartão e tente de novo.'

const MESSAGES: Record<string, string> = {
  // Número, validade ou código de segurança: a Orders junta os três num código só.
  bad_filled_card_data: CHECK_DATA,
  // Costuma ser o token vencido ou já usado: o Brick gera outro a cada envio.
  invalid_card_token: CHECK_DATA,
  // Erro técnico, e também o que o sandbox devolve ao pagamento duplicado: a compra pode já
  // ter sido aprovada, então nunca "tente de novo" sem conferir (dono, 05/12/2026).
  processing_error:
    'Não conseguimos confirmar este pagamento. Antes de tentar de novo, confira no app do seu cartão se a compra foi aprovada.',
  insufficient_amount: NO_LIMIT,
  card_insufficient_amount: NO_LIMIT,
  required_call_for_authorize:
    'O banco do cartão pede que você autorize este pagamento. Fale com o banco e tente de novo, ou pague com Pix.',
  card_disabled:
    'O cartão não está liberado para compras online. Fale com o banco, use outro cartão ou pague com Pix.',
  max_attempts_exceeded: `Você chegou ao limite de tentativas com este cartão. ${OTHER_CARD}`,
  invalid_installments:
    'Este cartão não aceita pagar nesse número de parcelas. Escolha outra opção, use outro cartão ou pague com Pix.',
  rejected_by_issuer: BANK_REFUSED,
  cc_rejected_other_reason: BANK_REFUSED,
  high_risk: NOT_APPROVED,
  // Valor acima do teto do meio de pagamento.
  amount_limit_exceeded: `O valor passa do limite permitido para este cartão. ${OTHER_CARD}`,
  cc_rejected_duplicated_payment:
    'Um pagamento igual a este acabou de ser feito. Confira no app do seu cartão se ele foi aprovado antes de tentar de novo. Se quiser pagar de novo, use outro cartão ou pague com Pix.',
}

export function cardRejectionMessage(statusDetail: string): string {
  return Object.hasOwn(MESSAGES, statusDetail) ? MESSAGES[statusDetail]! : GENERIC
}
