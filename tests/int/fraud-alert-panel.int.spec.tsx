import { cleanup, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { FraudAlert } from '@/components/admin/FraudAlert'
import { FraudAlertCell } from '@/components/admin/FraudAlertCell'

/** O alerta de fraude do Mercado Pago no pedido, no topo e na lista (F4, D-0115). */
const fields = vi.hoisted(() => ({ values: {} as Record<string, string | null | undefined> }))
vi.mock('@payloadcms/ui', () => ({
  useField: ({ path }: { path: string }) => ({ value: fields.values[path] }),
  // A célula do Payload, que na 1ª coluna é o link do pedido (aqui, um botão que marca o caso).
  DefaultCell: () => <button type="button">célula do Payload</button>,
  Banner: ({ children, type }: { children: React.ReactNode; type: string }) => (
    <div role="alert" data-type={type}>
      {children}
    </div>
  ),
}))
afterEach(cleanup)

const renderAlert = (values: Record<string, string | null | undefined>) => {
  fields.values = values
  const props = { path: 'fraudAlertAt' } as React.ComponentProps<typeof FraudAlert>
  return render(<FraudAlert {...props} />)
}
const renderCell = (cellData: string | null, rowData: Record<string, unknown>, link = false) =>
  render(
    <FraudAlertCell
      {...({ cellData, rowData, link } as unknown as React.ComponentProps<typeof FraudAlertCell>)}
    />,
  )

describe('alerta de fraude no topo do pedido', () => {
  test('vermelho, "não envie", com quando (horário de Brasília) e o que fazer', () => {
    renderAlert({ fraudAlertAt: '2027-01-02T13:05:00.000Z', fraudReleasedAt: null })
    const alert = screen.getByRole('alert')
    expect(alert.dataset.type).toBe('error')
    expect(alert.textContent).toMatch(
      /^Alerta de fraude: não envie\. O Mercado Pago mandou um alerta de fraude para o pagamento deste pedido em 02\/01\/2027 às 10:05 \(horário de Brasília\)\. Confira o pagamento no painel do Mercado Pago\./,
    )
  })

  test('liberado pelo dono: a marca fica como registro, sem o vermelho', () => {
    renderAlert({
      fraudAlertAt: '2027-01-02T13:05:00.000Z',
      fraudReleasedAt: '2027-01-02T15:00:00.000Z',
    })
    const alert = screen.getByRole('alert')
    expect(alert.dataset.type).toBe('info')
    expect(alert.textContent).toContain('liberado em 02/01/2027 às 12:00')
    // A barra lateral desce para baixo no celular: o campo é dito pelo nome, não pelo lugar.
    expect(alert.textContent).toContain('Quem liberou aparece em "Alerta de fraude liberado por".')
    expect(alert.textContent).not.toContain('não envie')
  })

  test('sem alerta: nada', () => {
    expect(renderAlert({ fraudAlertAt: null }).container.textContent).toBe('')
  })
})

describe('alerta de fraude na lista de pedidos', () => {
  test('na 1ª coluna (o link do pedido): a célula do Payload, que abre o pedido', () => {
    renderCell(null, {}, true)
    expect(screen.getByRole('button').textContent).toBe('célula do Payload')
  })

  test('"Não envie" até liberar, "Liberado" depois, e em branco sem alerta', () => {
    expect(renderCell('2027-01-02T13:05:00.000Z', {}).container.textContent).toBe('Não envie')
    cleanup()
    expect(
      renderCell('2027-01-02T13:05:00.000Z', { fraudReleasedAt: '2027-01-02T15:00:00.000Z' })
        .container.textContent,
    ).toBe('Liberado')
    cleanup()
    expect(renderCell(null, {}).container.textContent).toBe('')
  })
})
