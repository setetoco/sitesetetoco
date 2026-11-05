import { cleanup, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { StockIssueAlert } from '@/components/admin/StockIssueAlert'
import { DOUBLE_PAYMENT, STOCK_ISSUE } from '@/lib/orderIssue'

/** Alerta no topo do pedido: o texto explica o problema marcado pelo webhook. */
const field = vi.hoisted(() => ({ value: undefined as string | undefined }))
vi.mock('@payloadcms/ui', () => ({
  useField: () => ({ value: field.value }),
  Banner: ({ children }: { children: React.ReactNode }) => <div role="alert">{children}</div>,
}))
afterEach(cleanup)

const renderAlert = (value: string | undefined) => {
  field.value = value
  const props = { path: 'stockIssue' } as React.ComponentProps<typeof StockIssueAlert>
  return render(<StockIssueAlert {...props} />)
}

describe('alerta de problema no pedido', () => {
  test('sem estoque: diz que faltou estoque e manda reembolsar', () => {
    renderAlert(STOCK_ISSUE)
    const text = screen.getByRole('alert').textContent
    expect(text).toMatch(/^Atenção: sem estoque — reembolsar\. O cliente pagou/)
    expect(text).toMatch(/faltou estoque/)
    expect(text).toMatch(/reembolso pelo painel do Mercado Pago/)
  })

  test('pagamento em dobro: diz que o cliente pagou 2× o mesmo carrinho, sem falar de estoque em falta', () => {
    renderAlert(DOUBLE_PAYMENT)
    const text = screen.getByRole('alert').textContent
    expect(text).toMatch(/^Atenção: pagamento em dobro — reembolsar\. O cliente pagou/)
    expect(text).toMatch(/duas vezes/)
    expect(text).not.toMatch(/faltou estoque/)
    expect(text).toMatch(/reembolso deste pagamento pelo painel do Mercado Pago/)
  })

  test('sem problema: nenhum alerta', () => {
    const { container } = renderAlert(undefined)
    expect(container.textContent).toBe('')
  })
})
