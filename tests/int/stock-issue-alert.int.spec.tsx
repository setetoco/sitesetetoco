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
  test('sem estoque: diz que nada foi baixado e o que fazer para reembolsar ou para enviar', () => {
    renderAlert(STOCK_ISSUE)
    // O texto do dono, inteiro: mudou aqui, mudou com o OK dele.
    expect(screen.getByRole('alert').textContent).toBe(
      'Atenção: sem estoque — reembolsar. A cliente pagou, mas faltou estoque de algum item quando o pagamento foi aprovado. Nenhum item deste pedido foi baixado do estoque. Se não tiver como enviar, reembolse no painel do Mercado Pago. Se for enviar, tire do estoque as unidades de cada item, em "Ajustar estoque". No item que faltou, some antes as unidades que você achou.',
    )
  })

  test('marca que o painel não conhece: mostra a marca e manda conferir, sem dizer que faltou estoque nem mandar reembolsar', () => {
    renderAlert('marca nova')
    expect(screen.getByRole('alert').textContent).toBe(
      'Atenção: marca nova. Confira este pedido antes de enviar.',
    )
  })

  test('pagamento em dobro: diz que a cliente pagou 2× o mesmo carrinho, sem falar de estoque em falta', () => {
    renderAlert(DOUBLE_PAYMENT)
    const text = screen.getByRole('alert').textContent
    expect(text).toMatch(/^Atenção: pagamento em dobro — reembolsar\. A cliente pagou/)
    expect(text).toMatch(/duas vezes/)
    expect(text).not.toMatch(/faltou estoque/)
    expect(text).toMatch(/reembolso deste pagamento pelo painel do Mercado Pago/)
  })

  test('sem problema: nenhum alerta', () => {
    const { container } = renderAlert(undefined)
    expect(container.textContent).toBe('')
  })
})
