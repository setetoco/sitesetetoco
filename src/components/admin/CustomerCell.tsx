'use client'

import { DefaultCell } from '@payloadcms/ui'
import type { DefaultCellComponentProps } from 'payload'

/** O nome do contato gravado no pedido (src/fields/checkoutData.ts), se houver. */
const contactName = (row: unknown): string | undefined => {
  if (typeof row !== 'object' || row === null || !('contact' in row)) return undefined
  const { contact } = row
  if (typeof contact !== 'object' || contact === null || !('name' in contact)) return undefined
  return typeof contact.name === 'string' && contact.name.trim() ? contact.name : undefined
}

/**
 * A cliente na lista de pedidos, pelo nome gravado no pedido: o mesmo da etiqueta e da nota.
 * A célula do Payload busca o nome da conta só quando a vê na tela e, antes disso, escreve
 * "<Nenhum(a) Cliente>": no celular a coluna fica fora, à direita, e o pedido parece sem
 * cliente. Sem contato gravado, ou na 1ª coluna, que é o link do pedido, segue a célula dele.
 */
export function CustomerCell(props: DefaultCellComponentProps) {
  const name = contactName(props.rowData)
  return name && !props.link ? <span>{name}</span> : <DefaultCell {...props} />
}
