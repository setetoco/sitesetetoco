import { describe, expect, test } from 'vitest'

import { orderSituation, type SituationInput, type SituationKey } from '@/lib/order/situation'
import { DOUBLE_PAYMENT, PAYMENT_ISSUES, STOCK_ISSUE } from '@/lib/orderIssue'

/**
 * A situação do pedido numa regra só (parte 5 do checkout, passo 5; decisões 1 e 6): cada
 * combinação de status, marcas e desistência dá um texto, se o botão de desistir aparece e se a
 * tela mostra o contato.
 */
const NOW = '2026-12-15T12:00:00.000Z'

type Row = [string, SituationInput, SituationKey, boolean, boolean]

const rows: Row[] = [
  ['pago (status do plugin)', { status: 'processing' }, 'paid', true, false],
  ['sem status', { status: null }, 'paid', true, false],
  ['concluído', { status: 'completed' }, 'completed', true, false],
  ['cancelado', { status: 'cancelled' }, 'cancelled', false, false],
  // Só a marca, que vem do Mercado Pago, diz que o dinheiro voltou; o andamento, nunca (D-0100).
  ['andamento devolvido, sem a marca', { status: 'refunded' }, 'cancelled', false, false],
  [
    'estornado (marca), status ainda pago',
    { status: 'processing', paymentIssue: PAYMENT_ISSUES.refunded },
    'refunded',
    false,
    false,
  ],
  [
    'estorno parcial',
    { status: 'processing', paymentIssue: PAYMENT_ISSUES.partiallyRefunded },
    'partiallyRefunded',
    false,
    true,
  ],
  [
    'contestado',
    { status: 'completed', paymentIssue: PAYMENT_ISSUES.chargedBack },
    'chargedBack',
    false,
    true,
  ],
  ['pago sem estoque', { status: 'processing', stockIssue: STOCK_ISSUE }, 'inReview', false, true],
  ['pago em dobro', { status: 'processing', stockIssue: DOUBLE_PAYMENT }, 'inReview', false, true],
  [
    'marca interna desconhecida',
    { status: 'processing', stockIssue: 'outra' },
    'inReview',
    false,
    true,
  ],
  // O andamento que a loja não conhece nunca vira "Pagamento aprovado" com o botão.
  [
    'andamento desconhecido',
    { status: 'na-transportadora' as SituationInput['status'] },
    'inReview',
    false,
    true,
  ],
  [
    'desistência pedida',
    { status: 'processing', withdrawalRequestedAt: NOW },
    'withdrawalRequested',
    false,
    false,
  ],
  [
    'desistência e depois estorno total',
    { status: 'processing', withdrawalRequestedAt: NOW, paymentIssue: PAYMENT_ISSUES.refunded },
    'refunded',
    false,
    false,
  ],
  [
    'desistência e contestação',
    { status: 'processing', withdrawalRequestedAt: NOW, paymentIssue: PAYMENT_ISSUES.chargedBack },
    'chargedBack',
    false,
    true,
  ],
  [
    'sem estoque e estorno total',
    { status: 'processing', stockIssue: STOCK_ISSUE, paymentIssue: PAYMENT_ISSUES.refunded },
    'refunded',
    false,
    false,
  ],
  [
    'sem estoque e estorno parcial',
    {
      status: 'processing',
      stockIssue: STOCK_ISSUE,
      paymentIssue: PAYMENT_ISSUES.partiallyRefunded,
    },
    'partiallyRefunded',
    false,
    true,
  ],
  [
    'sem estoque e desistência',
    { status: 'processing', stockIssue: STOCK_ISSUE, withdrawalRequestedAt: NOW },
    'inReview',
    false,
    true,
  ],
  // O alerta de fraude do Mercado Pago (F5 e decisão 3 da lista dos avisos): "Em análise pela
  // loja", com o contato, até o dono liberar; o dinheiro devolvido inteiro vem antes.
  [
    'alerta de fraude, sem liberação',
    { status: 'processing', fraudAlertAt: NOW },
    'inReview',
    false,
    true,
  ],
  [
    'alerta de fraude liberado pelo dono',
    { status: 'processing', fraudAlertAt: NOW, fraudReleasedAt: NOW },
    'paid',
    true,
    false,
  ],
  [
    'alerta de fraude e estorno total',
    { status: 'processing', fraudAlertAt: NOW, paymentIssue: PAYMENT_ISSUES.refunded },
    'refunded',
    false,
    false,
  ],
  [
    'alerta de fraude e contestação',
    { status: 'completed', fraudAlertAt: NOW, paymentIssue: PAYMENT_ISSUES.chargedBack },
    'inReview',
    false,
    true,
  ],
  [
    'alerta de fraude liberado e contestação',
    {
      status: 'completed',
      fraudAlertAt: NOW,
      fraudReleasedAt: NOW,
      paymentIssue: PAYMENT_ISSUES.chargedBack,
    },
    'chargedBack',
    false,
    true,
  ],
  [
    'alerta de fraude e desistência',
    { status: 'processing', fraudAlertAt: NOW, withdrawalRequestedAt: NOW },
    'inReview',
    false,
    true,
  ],
  [
    'alerta de fraude num pedido cancelado',
    { status: 'cancelled', fraudAlertAt: NOW },
    'inReview',
    false,
    true,
  ],
  [
    'cancelado com desistência',
    { status: 'cancelled', withdrawalRequestedAt: NOW },
    'withdrawalRequested',
    false,
    false,
  ],
]

describe('situação do pedido', () => {
  test.each(rows)('%s', (_, input, key, canWithdraw, showContact) => {
    const result = orderSituation(input)
    expect(result).toMatchObject({ key, canWithdraw, showContact })
    expect(result.label.length).toBeGreaterThan(0)
  })

  test('o texto nunca é a marca interna', () => {
    for (const [, input] of rows) {
      const { label } = orderSituation(input)
      // "contestado" é a palavra da própria cliente (ela contestou no cartão): pode aparecer.
      for (const internal of [
        STOCK_ISSUE,
        DOUBLE_PAYMENT,
        PAYMENT_ISSUES.refunded,
        PAYMENT_ISSUES.partiallyRefunded,
      ]) {
        expect(label.toLowerCase()).not.toContain(internal)
      }
      expect(label).not.toMatch(/reembolsar|estorn|dobro/i)
    }
  })

  test('cada situação tem um texto próprio', () => {
    const labels = rows.map(([, input]) => orderSituation(input))
    const byKey = new Map(labels.map((s) => [s.key, s.label]))
    expect(new Set(byKey.values()).size).toBe(byKey.size)
  })
})
