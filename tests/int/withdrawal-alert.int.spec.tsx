import { cleanup, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { WithdrawalAlert } from '@/components/admin/WithdrawalAlert'

/** Alerta no topo do pedido: a cliente desistiu pela loja (passo 11 da parte 5, P-1185). */
const fields = vi.hoisted(() => ({ values: {} as Record<string, string | null | undefined> }))
vi.mock('@payloadcms/ui', () => ({
  useField: ({ path }: { path: string }) => ({ value: fields.values[path] }),
  Banner: ({ children, type }: { children: React.ReactNode; type: string }) => (
    <div role="alert" data-type={type}>
      {children}
    </div>
  ),
}))
afterEach(cleanup)

const renderAlert = (values: Record<string, string | null | undefined>) => {
  fields.values = values
  const props = { path: 'withdrawalRequestedAt' } as React.ComponentProps<typeof WithdrawalAlert>
  return render(<WithdrawalAlert {...props} />)
}

describe('alerta da desistência no pedido', () => {
  test('quando (horário de Brasília), o motivo e o que fazer', () => {
    renderAlert({
      withdrawalRequestedAt: '2026-12-15T14:32:00.000Z',
      withdrawalReason: 'comprei-errado',
    })
    const alert = screen.getByRole('alert')
    // Amarelo: pede ação do dono, sem o vermelho do dinheiro perdido.
    expect(alert.dataset.type).toBe('warning')
    expect(alert.textContent).toBe(
      'Desistência: a cliente desistiu da compra pela loja em 15/12/2026 às 11:32 (horário de Brasília), motivo: "Comprei o item errado". Se ainda não enviou o pedido, não envie: reembolse o valor inteiro no painel do Mercado Pago. Se já enviou, confira se está dentro dos 7 dias a partir do recebimento, combine a devolução com ela (o frete da volta é da loja) e reembolse no painel do Mercado Pago. O estoque não volta sozinho: ajuste quando o produto voltar.',
    )
  })

  test('sem motivo: diz que não deu', () => {
    renderAlert({ withdrawalRequestedAt: '2026-12-15T14:32:00.000Z', withdrawalReason: null })
    expect(screen.getByRole('alert').textContent).toMatch(/\(horário de Brasília\), sem motivo\./)
  })

  test('motivo que saiu da lista: o valor gravado, nunca "sem motivo"', () => {
    renderAlert({ withdrawalRequestedAt: '2026-12-15T14:32:00.000Z', withdrawalReason: 'antigo' })
    expect(screen.getByRole('alert').textContent).toMatch(/motivo: "antigo"\./)
  })

  test('sem desistência: nenhum alerta', () => {
    const { container } = renderAlert({ withdrawalRequestedAt: null })
    expect(container.textContent).toBe('')
  })
})
