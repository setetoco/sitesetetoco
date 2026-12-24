import { cleanup, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { PaymentIssueAlert } from '@/components/admin/PaymentIssueAlert'
import { ATTEMPT_ISSUES, PAYMENT_ISSUES } from '@/lib/orderIssue'

/** Alerta no topo do pedido pago que o Mercado Pago estornou ou contestou depois (D-0038). */
const field = vi.hoisted(() => ({
  value: undefined as string | undefined,
  status: undefined as string | undefined,
  method: undefined as string | undefined,
  detail: undefined as string | undefined,
  order: undefined as number | undefined,
}))
vi.mock('@payloadcms/ui', () => ({
  useField: ({ path }: { path: string }) => ({
    value: {
      status: field.status,
      'mercadopago.paymentMethodId': field.method,
      'mercadopago.statusDetail': field.detail,
      order: field.order,
      paymentIssue: field.value,
    }[path],
  }),
  Banner: ({ children }: { children: React.ReactNode }) => <div role="alert">{children}</div>,
}))
afterEach(() => {
  cleanup()
  field.detail = undefined
  field.order = undefined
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
    expect(text).toMatch(/^Atenção: pagamento contestado\. O cliente contestou/)
    expect(text).toMatch(/Não envie o pedido até conferir a contestação/)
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
    expect(text).toMatch(/reembolse/)
  })

  test.each([ATTEMPT_ISSUES.approvedWithoutOrder, ATTEMPT_ISSUES.amountMismatch])(
    '%s: a cliente está bloqueada, e como liberar',
    (issue) => {
      renderAlert(issue)
      const text = screen.getByRole('alert').textContent
      expect(text).toMatch(/a conta dela não consegue comprar/)
      expect(text).toMatch(/reembolse o valor inteiro no Mercado Pago/)
      expect(text).toMatch(/preencha o campo "Pedido" desta tentativa/)
    },
  )

  test.each([
    ['reembolsada inteira', { detail: 'refunded' }],
    ['com o pedido preenchido', { order: 41 }],
  ])('%s: a cliente não está mais bloqueada, e o alerta some', (_name, resolved) => {
    for (const issue of [ATTEMPT_ISSUES.approvedWithoutOrder, ATTEMPT_ISSUES.amountMismatch]) {
      Object.assign(field, resolved)
      expect(renderAlert(issue, 'expired').container.textContent).toBe('')
    }
  })

  test('valor diferente: sem pedido; conferir e reembolsar', () => {
    renderAlert(ATTEMPT_ISSUES.amountMismatch)
    const text = screen.getByRole('alert').textContent
    expect(text).toMatch(/^Atenção: pagamento com valor diferente\./)
    expect(text).toMatch(/reembolse/)
  })
})

describe('alerta do cartão em análise há mais de 48 h (passo 2.6, D-0043)', () => {
  test('tentativa ainda pendente: análise longa, o MP não deixou cancelar, o Pix fica barrado', () => {
    renderAlert(ATTEMPT_ISSUES.longReview, 'pending')
    const text = screen.getByRole('alert').textContent
    expect(text).toMatch(/^Atenção: cartão em análise no Mercado Pago há mais de 48 h/)
    expect(text).toMatch(/não consegue pagar este carrinho com Pix/)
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
