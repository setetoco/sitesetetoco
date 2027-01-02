import { cleanup, render } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { CustomerCell } from '@/components/admin/CustomerCell'
import { withPluginFieldCell } from '@/fields/pluginFieldCell'

/** A cliente na lista de pedidos do painel: o nome gravado no pedido, sem esperar a conta. */
vi.mock('@payloadcms/ui', () => ({
  DefaultCell: () => <span>célula do Payload</span>,
}))
afterEach(cleanup)

const renderCell = (props: { rowData?: unknown; link?: boolean }) =>
  render(<CustomerCell {...(props as unknown as ComponentProps<typeof CustomerCell>)} />)

test('com o contato gravado: o nome dele', () => {
  const { container } = renderCell({ rowData: { contact: { name: 'Maria da Silva' } } })
  expect(container.textContent).toBe('Maria da Silva')
})

test.each([
  ['sem contato', {}],
  ['contato sem nome', { contact: {} }],
  ['nome vazio', { contact: { name: '  ' } }],
  ['nome que não é texto', { contact: { name: 42 } }],
  ['contato nulo', { contact: null }],
])('%s: a célula do Payload', (_, rowData) => {
  expect(renderCell({ rowData }).container.textContent).toBe('célula do Payload')
})

test('na 1ª coluna (o dono pode trocar a ordem), o link que abre o pedido continua', () => {
  const rowData = { contact: { name: 'Maria da Silva' } }
  expect(renderCell({ rowData, link: true }).container.textContent).toBe('célula do Payload')
})

test('a célula entra só no campo pedido; sem ele, para na subida', () => {
  const fields = [
    { name: 'customer', type: 'relationship', relationTo: 'users', admin: { position: 'sidebar' } },
    { name: 'amount', type: 'number' },
  ] as const
  const [customer, amount] = withPluginFieldCell([...fields], 'customer', 'Celula#Celula')
  expect(customer).toMatchObject({
    admin: { position: 'sidebar', components: { Cell: 'Celula#Celula' } },
  })
  expect(amount).toBe(fields[1])
  expect(() => withPluginFieldCell([...fields], 'cliente', 'Celula#Celula')).toThrow(
    'campo "cliente" não encontrado',
  )
})
