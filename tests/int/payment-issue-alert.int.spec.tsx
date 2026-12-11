import { cleanup, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { PaymentIssueAlert } from '@/components/admin/PaymentIssueAlert'
import { PAYMENT_ISSUES } from '@/lib/orderIssue'

/** Alerta no topo do pedido pago que o Mercado Pago estornou ou contestou depois (D-0038). */
const field = vi.hoisted(() => ({ value: undefined as string | undefined }))
vi.mock('@payloadcms/ui', () => ({
  useField: () => ({ value: field.value }),
  Banner: ({ children }: { children: React.ReactNode }) => <div role="alert">{children}</div>,
}))
afterEach(cleanup)

const renderAlert = (value: string | undefined) => {
  field.value = value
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
