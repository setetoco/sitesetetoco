'use client'

import { DefaultCell } from '@payloadcms/ui'
import type { DefaultCellComponentProps } from 'payload'

/**
 * A marca de problema na lista de pedidos. Sem problema, a célula fica em branco: o Payload
 * escreveria "<Nenhum(a) Problema no pedido>" em toda linha. Na 1ª coluna, que é o link do pedido,
 * segue a célula dele.
 */
export function IssueCell(props: DefaultCellComponentProps) {
  return props.cellData || props.link ? <DefaultCell {...props} /> : null
}
