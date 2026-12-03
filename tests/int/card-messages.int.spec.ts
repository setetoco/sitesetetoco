import { describe, expect, test } from 'vitest'

import { cardRejectionMessage } from '@/lib/checkout/cardMessages'

/**
 * Etapa 11, tarefa 8: cartão recusado → mensagem em pt-BR pelo `status_detail` do
 * Mercado Pago (lista oficial: API de Payments, "Resultados da criação de um pagamento"). O que
 * houve + o que fazer, sem culpar o cliente; código desconhecido → texto genérico.
 */

const GENERIC = 'Não foi possível aprovar o pagamento. Use outro cartão ou pague com Pix.'

describe('cardRejectionMessage: status_detail do cartão recusado → texto para o cliente', () => {
  test.each([
    ['cc_rejected_bad_filled_card_number', 'Confira o número do cartão e tente de novo.'],
    ['cc_rejected_bad_filled_date', 'Confira a validade do cartão e tente de novo.'],
    [
      'cc_rejected_bad_filled_security_code',
      'Confira o código de segurança do cartão e tente de novo.',
    ],
    ['cc_rejected_bad_filled_other', 'Confira os dados do cartão e tente de novo.'],
    [
      'cc_rejected_insufficient_amount',
      'O cartão não tem limite disponível para esta compra. Use outro cartão ou pague com Pix.',
    ],
    [
      'cc_rejected_call_for_authorize',
      'O banco do cartão pede que você autorize este pagamento. Fale com o banco e tente de novo, ou pague com Pix.',
    ],
    [
      'cc_rejected_card_disabled',
      'O cartão não está liberado para compras online. Fale com o banco, use outro cartão ou pague com Pix.',
    ],
    [
      'cc_amount_rate_limit_exceeded',
      'O valor passa do limite permitido para este cartão. Use outro cartão ou pague com Pix.',
    ],
    [
      'cc_rejected_duplicated_payment',
      'Um pagamento igual a este acabou de ser feito. Confira no app do seu cartão se ele foi aprovado antes de tentar de novo. Se quiser pagar de novo, use outro cartão ou pague com Pix.',
    ],
    [
      'cc_rejected_high_risk',
      'Não foi possível aprovar o pagamento com este cartão. Use outro cartão ou pague com Pix.',
    ],
    [
      'cc_rejected_max_attempts',
      'Você chegou ao limite de tentativas com este cartão. Use outro cartão ou pague com Pix.',
    ],
    [
      'cc_rejected_blacklist',
      'Não foi possível aprovar o pagamento com este cartão. Use outro cartão ou pague com Pix.',
    ],
    ['cc_rejected_other_reason', 'O banco recusou o pagamento. Use outro cartão ou pague com Pix.'],
    [
      'cc_rejected_invalid_installments',
      'Este cartão não aceita pagar nesse número de parcelas. Escolha outra opção, use outro cartão ou pague com Pix.',
    ],
    [
      'cc_rejected_card_error',
      'Não foi possível processar o cartão agora. Tente de novo em alguns minutos, use outro cartão ou pague com Pix.',
    ],
    // Códigos da lista oficial (03/12/2026) que usam um texto que já existia, do mesmo sentido.
    [
      'cc_rejected_3ds_mandatory',
      'Não foi possível aprovar o pagamento com este cartão. Use outro cartão ou pague com Pix.',
    ],
    ['rejected_by_bank', 'O banco recusou o pagamento. Use outro cartão ou pague com Pix.'],
    [
      'insufficient_amount',
      'O cartão não tem limite disponível para esta compra. Use outro cartão ou pague com Pix.',
    ],
  ])('%s', (statusDetail, message) => {
    expect(cardRejectionMessage(statusDetail)).toBe(message)
  })

  // Da lista oficial, sem texto próprio ainda (esperam a tabela de textos do dono) ou sem
  // nada que o cliente possa fazer além de trocar de forma de pagamento.
  test.each([
    ['cc_rejected_card_type_not_allowed'],
    ['rejected_insufficient_data'],
    ['rejected_by_regulations'],
    // Só de transferência bancária: não chega ao cartão.
    ['bank_error'],
  ])('%s → texto genérico', (statusDetail) => {
    expect(cardRejectionMessage(statusDetail)).toBe(GENERIC)
  })

  test.each([['cc_rejected_codigo_novo'], [''], ['toString'], ['__proto__']])(
    'desconhecido (%j) → texto genérico',
    (statusDetail) => {
      expect(cardRejectionMessage(statusDetail)).toBe(GENERIC)
    },
  )
})
