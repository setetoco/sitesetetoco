import { cleanup, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { IssueCell } from '@/components/admin/IssueCell'

/** A célula das marcas de problema, na lista de pedidos do painel: vazia, fica em branco. */
vi.mock('@payloadcms/ui', () => ({
  DefaultCell: ({ cellData }: { cellData?: string }) => <span>{cellData || '<Nenhum(a) …>'}</span>,
}))
afterEach(cleanup)

const renderCell = (props: { cellData?: string | null; link?: boolean }) =>
  render(<IssueCell {...(props as unknown as ComponentProps<typeof IssueCell>)} />)

test('com a marca: a célula de sempre', () => {
  renderCell({ cellData: 'estornado' })
  expect(screen.getByText('estornado')).toBeTruthy()
})

test.each([null, undefined, ''])('sem a marca (%s): em branco', (cellData) => {
  expect(renderCell({ cellData }).container.innerHTML).toBe('')
})

test('na 1ª coluna (o dono pode trocar a ordem), o link que abre o pedido continua', () => {
  expect(renderCell({ cellData: null, link: true }).container.innerHTML).not.toBe('')
})
