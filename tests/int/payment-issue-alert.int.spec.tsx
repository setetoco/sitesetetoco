import { cleanup, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { PaymentIssueAlert } from '@/components/admin/PaymentIssueAlert'
import {
  ATTEMPT_ISSUES,
  DISPUTE_DETAILS,
  CHECKED_MONEY_ADVICE,
  HELD_MONEY_ADVICE,
  PAYMENT_ISSUES,
} from '@/lib/orderIssue'

/** Alerta no topo do pedido pago que o Mercado Pago estornou ou contestou depois (D-0038). */
const field = vi.hoisted(() => ({
  value: undefined as string | undefined,
  status: undefined as string | undefined,
  method: undefined as string | undefined,
  detail: undefined as string | undefined,
  order: undefined as number | undefined,
  outcome: undefined as string | undefined,
}))
vi.mock('@payloadcms/ui', () => ({
  useField: ({ path }: { path: string }) => ({
    value: {
      status: field.status,
      'mercadopago.paymentMethodId': field.method,
      'mercadopago.statusDetail': field.detail,
      order: field.order,
      paymentIssue: field.value,
      chargebackOutcome: field.outcome,
    }[path],
  }),
  Banner: ({ children, type }: { children: React.ReactNode; type?: string }) => (
    <div role="alert" data-type={type}>
      {children}
    </div>
  ),
}))
afterEach(() => {
  cleanup()
  field.detail = undefined
  field.order = undefined
  field.outcome = undefined
})

const renderAlert = (value: string | undefined, status?: string, method?: string) => {
  field.value = value
  field.status = status
  field.method = method
  const props = { path: 'paymentIssue' } as React.ComponentProps<typeof PaymentIssueAlert>
  return render(<PaymentIssueAlert {...props} />)
}

describe('alerta de problema no pagamento do pedido', () => {
  test('estornado: valor inteiro devolvido, não enviar, estoque não voltou', () => {
    renderAlert(PAYMENT_ISSUES.refunded)
    const text = screen.getByRole('alert').textContent
    expect(text).toMatch(/^Atenção: pagamento estornado\. O valor inteiro foi devolvido/)
    expect(text).toMatch(/Não envie o pedido/)
    expect(text).toMatch(/estoque não voltou sozinho/)
  })

  test('estorno parcial: parte devolvida, conferir antes de enviar', () => {
    renderAlert(PAYMENT_ISSUES.partiallyRefunded)
    const text = screen.getByRole('alert').textContent
    expect(text).toMatch(/^Atenção: pagamento com estorno parcial\. Parte do valor foi devolvida/)
  })

  test('contestado: não enviar até conferir a contestação', () => {
    renderAlert(PAYMENT_ISSUES.chargedBack)
    const text = screen.getByRole('alert').textContent
    expect(text).toMatch(/^Atenção: pagamento contestado no Mercado Pago\. Não envie/)
    expect(text).toMatch(/Não envie o pedido até conferir a contestação/)
  })

  test('contestação ganha (C2): a decisão fica registrada, sem o vermelho', () => {
    field.outcome = 'ganha'
    renderAlert(PAYMENT_ISSUES.chargedBack)
    const alert = screen.getByRole('alert')
    expect(alert.dataset.type).toBe('info')
    expect(alert.textContent).toMatch(/^Contestação resolvida a favor da loja/)
  })

  test('contestação perdida (C2): vermelho, o valor sai da conta da loja, não enviar', () => {
    field.outcome = 'perdida'
    renderAlert(PAYMENT_ISSUES.chargedBack)
    const alert = screen.getByRole('alert')
    expect(alert.dataset.type).toBe('error')
    expect(alert.textContent).toMatch(/^Atenção: contestação resolvida contra a loja/)
    expect(alert.textContent).toMatch(/Não envie o pedido/)
  })

  test('contestação aberta: o alerta de sempre', () => {
    field.outcome = 'aberta'
    renderAlert(PAYMENT_ISSUES.chargedBack)
    expect(screen.getByRole('alert').textContent).toMatch(
      /^Atenção: pagamento contestado no Mercado Pago\./,
    )
  })

  test('sem problema: nenhum alerta', () => {
    const { container } = renderAlert(undefined)
    expect(container.textContent).toBe('')
  })
})

describe('alerta da tentativa aprovada sem pedido (P-1129)', () => {
  test('aprovado sem pedido: encerrada antes, sem pedido; conferir e reembolsar', () => {
    renderAlert(ATTEMPT_ISSUES.approvedWithoutOrder)
    const text = screen.getByRole('alert').textContent
    expect(text).toMatch(/^Atenção: pagamento aprovado sem pedido\. O Mercado Pago aprovou/)
    expect(text).toMatch(/Reembolse/)
  })

  test.each([
    [ATTEMPT_ISSUES.approvedWithoutOrder, HELD_MONEY_ADVICE],
    [ATTEMPT_ISSUES.amountMismatch, CHECKED_MONEY_ADVICE],
  ])('%s: manda conferir no Mercado Pago e termina com o texto do dono', (issue, advice) => {
    renderAlert(issue)
    const text = screen.getByRole('alert').textContent
    expect(text).toMatch(/Confira (o valor )?no painel do Mercado Pago/)
    expect(text?.endsWith(`. ${advice}`)).toBe(true)
  })

  // A mesma marca vale para o valor que a loja não conseguiu ler, que pode ser de uma venda certa.
  test('valor diferente: diz que pode ser o valor que a loja não leu, e manda conferir antes de reembolsar', () => {
    renderAlert(ATTEMPT_ISSUES.amountMismatch)
    const text = screen.getByRole('alert').textContent
    expect(text).toContain('ou um valor que a loja não conseguiu ler')
    expect(text).toContain('Confira o valor no painel do Mercado Pago antes de reembolsar.')
    // Texto do dono (31/12/2026): nunca "reembolse" sem o "depois de conferir" do e-mail.
    expect(
      text?.endsWith(
        'A conta da cliente pode estar sem conseguir comprar. Depois de conferir, se não for uma venda certa, reembolse o valor inteiro no Mercado Pago, e a loja libera sozinha.',
      ),
    ).toBe(true)
  })

  test('reembolsada inteira: a cliente não está mais bloqueada, e o alerta some', () => {
    field.detail = 'refunded'
    for (const issue of [ATTEMPT_ISSUES.approvedWithoutOrder, ATTEMPT_ISSUES.amountMismatch]) {
      expect(renderAlert(issue, 'expired').container.textContent).toBe('')
    }
  })

  test('ainda não paga: a cliente segue sem comprar, e o alerta fica', () => {
    for (const [issue, advice] of [
      [ATTEMPT_ISSUES.approvedWithoutOrder, HELD_MONEY_ADVICE],
      [ATTEMPT_ISSUES.amountMismatch, CHECKED_MONEY_ADVICE],
    ] as const) {
      renderAlert(issue, 'expired')
      expect(screen.getByRole('alert').textContent?.endsWith(advice)).toBe(true)
      cleanup()
    }
  })

  test('aprovado sem pedido e depois paga: o alerta some', () => {
    field.order = 41
    const { container } = renderAlert(ATTEMPT_ISSUES.approvedWithoutOrder, 'succeeded')
    expect(container.textContent).toBe('')
  })

  // O pedido é de outro pagamento da mesma compra: o de valor diferente segue com a loja.
  test('valor diferente numa tentativa já paga: o pedido dela não esconde o alerta', () => {
    Object.assign(field, { order: 41, detail: 'accredited' })
    renderAlert(ATTEMPT_ISSUES.amountMismatch, 'succeeded')
    expect(screen.getByRole('alert').textContent).toMatch(/^Atenção: pagamento com valor diferente/)
  })

  test('valor diferente numa tentativa já paga cujo pagamento foi contestado: o alerta segue o do outro', () => {
    Object.assign(field, { order: 41, detail: 'in_process' })
    renderAlert(ATTEMPT_ISSUES.amountMismatch, 'succeeded')
    expect(screen.getByRole('alert').textContent).toMatch(/^Atenção: pagamento com valor diferente/)
  })

  // Textos do dono (24/12/2026).
  test('aprovado sem pedido: o texto do dono vale também para o estorno parcial', () => {
    renderAlert(ATTEMPT_ISSUES.approvedWithoutOrder, 'pending')
    expect(screen.getByRole('alert').textContent).toBe(
      `Atenção: pagamento aprovado sem pedido. O Mercado Pago aprovou esta tentativa depois de ela ter sido encerrada, ou devolveu parte do valor antes de a loja criar o pedido. Confira no painel do Mercado Pago. ${HELD_MONEY_ADVICE}`,
    )
  })

  test.each(
    [ATTEMPT_ISSUES.approvedWithoutOrder, ATTEMPT_ISSUES.amountMismatch].flatMap((issue) =>
      DISPUTE_DETAILS.map((detail) => [issue, detail] as const),
    ),
  )('%s, contestada (%s): ela pode comprar, e o texto não manda reembolsar', (issue, detail) => {
    field.detail = detail
    renderAlert(issue, 'expired')
    expect(screen.getByRole('alert').textContent).toBe(
      'Atenção: pagamento sem pedido contestado no Mercado Pago. A cliente pode comprar normalmente. Acompanhe a contestação no painel do Mercado Pago antes de reembolsar. Se o pagamento voltar a aprovado, a loja avisa você por e-mail.',
    )
  })

  test.each([
    ['numa situação que a loja não conhece', 'expired', 'nova'],
    ['ainda pendente (o detalhe é do Pix sendo gerado)', 'pending', 'in_process'],
  ])('%s: a cliente segue sem comprar, e o alerta é o de sempre', (_name, status, detail) => {
    field.detail = detail
    renderAlert(ATTEMPT_ISSUES.amountMismatch, status)
    expect(screen.getByRole('alert').textContent?.endsWith(CHECKED_MONEY_ADVICE)).toBe(true)
  })

  test('valor diferente: sem pedido; conferir e reembolsar', () => {
    renderAlert(ATTEMPT_ISSUES.amountMismatch)
    const text = screen.getByRole('alert').textContent
    expect(text).toMatch(/^Atenção: pagamento com valor diferente\./)
    expect(text).toMatch(/Depois de conferir, se não for uma venda certa, reembolse/)
  })
})

describe('alerta do cartão em análise há mais de 48 h (passo 2.6, D-0107)', () => {
  test('tentativa ainda pendente: análise longa, o MP não deixou cancelar, a cliente já pode pagar de novo', () => {
    renderAlert(ATTEMPT_ISSUES.longReview, 'pending')
    expect(screen.getByRole('alert').textContent).toBe(
      'Atenção: cartão em análise no Mercado Pago há mais de 48 h, e o Mercado Pago não deixou cancelar. A cliente já pode pagar de novo. Se os dois forem aprovados, devolva um pelo painel do Mercado Pago.',
    )
  })

  test.each(['succeeded', 'failed', 'cancelled', 'refunded'])(
    'a análise terminou (tentativa %s): o alerta some, a marca fica só como registro',
    (status) => {
      const { container } = renderAlert(ATTEMPT_ISSUES.longReview, status)
      expect(container.textContent).toBe('')
    },
  )

  test('Pix em análise há mais de 24 h (item 2.9): o texto do Pix, nunca o do cartão', () => {
    renderAlert(ATTEMPT_ISSUES.longReview, 'pending', 'pix')
    expect(screen.getByRole('alert').textContent).toBe(
      'Atenção: um Pix está em análise no Mercado Pago há mais de 24 horas. Confira no painel do Mercado Pago.',
    )
  })

  test('Pix com a análise terminada: o alerta some', () => {
    const { container } = renderAlert(ATTEMPT_ISSUES.longReview, 'succeeded', 'pix')
    expect(container.textContent).toBe('')
  })
})

describe('alerta do cartão parado há mais de 1 hora', () => {
  test('tentativa ainda pendente: a loja não conseguiu cancelar ou conferir, e a cliente não compra', () => {
    renderAlert(ATTEMPT_ISSUES.cardStuck, 'pending')
    expect(screen.getByRole('alert').textContent).toBe(
      'Atenção: pagamento com cartão parado no Mercado Pago há mais de 1 hora, que a loja não conseguiu cancelar ou conferir. Enquanto isso, a cliente não consegue comprar. Confira no painel do Mercado Pago.',
    )
  })

  test.each(['succeeded', 'failed', 'cancelled', 'refunded'])(
    'o cartão terminou (tentativa %s): o alerta some, a marca fica só como registro',
    (status) => {
      const { container } = renderAlert(ATTEMPT_ISSUES.cardStuck, status)
      expect(container.textContent).toBe('')
    },
  )
})
