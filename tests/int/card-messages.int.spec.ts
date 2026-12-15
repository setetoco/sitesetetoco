import { describe, expect, test } from 'vitest'

import {
  isRefusalKind,
  REFUSAL_KINDS,
  refusalKindOf,
  refusalMessage,
} from '@/lib/checkout/cardMessages'

/** O texto da tela para um `status_detail`: o servidor manda a categoria, a tela escolhe o texto. */
const cardRejectionMessage = (statusDetail: string) => refusalMessage(refusalKindOf(statusDetail))

/**
 * Cartão recusado → mensagem em pt-BR pelo `status_detail` da API de Orders do Mercado Pago,
 * guardado como veio (tabela aprovada pelo dono em 05/12/2026; códigos da lista oficial
 * "Por que um pagamento é recusado" e medidos no sandbox com os titulares de teste). O que
 * houve + o que fazer, sem culpar o cliente; código desconhecido → texto genérico.
 */

const GENERIC = 'Não foi possível aprovar o pagamento. Use outro cartão ou pague com Pix.'
const NOT_APPROVED =
  'Não foi possível aprovar o pagamento com este cartão. Use outro cartão ou pague com Pix.'
const NO_LIMIT =
  'O cartão não tem limite disponível para esta compra. Use outro cartão ou pague com Pix.'
const BANK_REFUSED = 'O banco recusou o pagamento. Use outro cartão ou pague com Pix.'
const AUTH_FAILED =
  'A confirmação no seu banco não foi concluída. Tente de novo, use outro cartão ou pague com Pix.'

describe('cardRejectionMessage: status_detail do cartão recusado → texto para o cliente', () => {
  test.each([
    // SECU, EXPI, FORM e CARD no sandbox: a Orders junta número, validade e código num só.
    ['bad_filled_card_data', 'Confira os dados do cartão e tente de novo.'],
    // Token inválido: costuma ser o token vencido ou já usado; o Brick gera outro a cada envio.
    ['invalid_card_token', 'Confira os dados do cartão e tente de novo.'],
    // Erro técnico, e também o que o sandbox devolve ao pagamento duplicado (DUPL): a compra
    // pode já ter sido aprovada, então nunca "tente de novo" sem conferir (dono, 05/12/2026).
    [
      'processing_error',
      'Não conseguimos confirmar este pagamento. Antes de tentar de novo, confira no app do seu cartão se a compra foi aprovada.',
    ],
    ['insufficient_amount', NO_LIMIT],
    ['card_insufficient_amount', NO_LIMIT],
    [
      'required_call_for_authorize',
      'O banco do cartão pede que você autorize este pagamento. Fale com o banco e tente de novo, ou pague com Pix.',
    ],
    [
      'card_disabled',
      'O cartão não está liberado para compras online. Fale com o banco, use outro cartão ou pague com Pix.',
    ],
    [
      'max_attempts_exceeded',
      'Você chegou ao limite de tentativas com este cartão. Use outro cartão ou pague com Pix.',
    ],
    [
      'invalid_installments',
      'Este cartão não aceita pagar nesse número de parcelas. Escolha outra opção, use outro cartão ou pague com Pix.',
    ],
    // OTHE, BLAC e UNSU no sandbox.
    ['rejected_by_issuer', BANK_REFUSED],
    ['cc_rejected_other_reason', BANK_REFUSED],
    ['high_risk', NOT_APPROVED],
    [
      'amount_limit_exceeded',
      'O valor passa do limite permitido para este cartão. Use outro cartão ou pague com Pix.',
    ],
    [
      'cc_rejected_duplicated_payment',
      'Um pagamento igual a este acabou de ser feito. Confira no app do seu cartão se ele foi aprovado antes de tentar de novo. Se quiser pagar de novo, use outro cartão ou pague com Pix.',
    ],
    // O desafio do 3DS (D-0039) recusado ou vencido: nada foi cobrado. Rascunho para o lote de
    // textos do dono (parte 4).
    ['cc_rejected_3ds_challenge', AUTH_FAILED],
    ['3ds_challenge_expired', AUTH_FAILED],
    // o cartão encerrado por tempo: só acontece no desafio do 3DS (o único `action_required` do
    // cartão); o texto aprovado serve à recusa e ao tempo esgotado (D-0054)
    ['expired', AUTH_FAILED],
  ])('%s', (statusDetail, message) => {
    expect(cardRejectionMessage(statusDetail)).toBe(message)
  })

  // Sem nada que o cliente possa corrigir além de trocar de forma de pagamento: os códigos da
  // API de Payments, que a Orders não manda.
  test.each([
    ['cc_rejected_bad_filled_card_number'],
    ['cc_rejected_insufficient_amount'],
    ['rejected_by_bank'],
  ])('%s → texto genérico', (statusDetail) => {
    expect(cardRejectionMessage(statusDetail)).toBe(GENERIC)
  })

  test.each([['codigo_novo'], [''], ['toString'], ['__proto__']])(
    'desconhecido (%j) → texto genérico',
    (statusDetail) => {
      expect(cardRejectionMessage(statusDetail)).toBe(GENERIC)
    },
  )
})

describe('a categoria da recusa (P-1132): o navegador recebe só ela, nunca o status_detail cru', () => {
  test('uma categoria por texto: textos diferentes, categorias diferentes', () => {
    const texts = REFUSAL_KINDS.map(refusalMessage)
    expect(new Set(texts).size).toBe(REFUSAL_KINDS.length)
  })

  test.each([['cc_rejected_high_risk'], ['high_risk_blacklist'], [null], [undefined], ['']])(
    'motivo fora da tabela (%j) → geral',
    (statusDetail) => {
      expect(refusalKindOf(statusDetail)).toBe('geral')
    },
  )

  test('sem categoria → o texto genérico', () => {
    expect(refusalMessage(undefined)).toBe(GENERIC)
  })

  test.each([
    ['limite', true],
    ['geral', true],
    ['high_risk', false],
    ['insufficient_amount', false],
    ['toString', false],
    [7, false],
    [null, false],
  ])('isRefusalKind(%j) → %s', (value, ok) => {
    expect(isRefusalKind(value)).toBe(ok)
  })
})
