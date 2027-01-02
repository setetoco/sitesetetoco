'use client'

import { DefaultCell } from '@payloadcms/ui'
import type { DefaultCellComponentProps } from 'payload'

/**
 * O alerta de fraude na lista de pedidos (D-0115): "Não envie" até o dono liberar, e "Liberado"
 * depois. Sem alerta, a célula fica em branco. Na 1ª coluna, que é o link do pedido, segue a
 * célula dele, como `IssueCell`.
 */
export function FraudAlertCell(props: DefaultCellComponentProps) {
  const { cellData, link, rowData } = props
  if (link) return <DefaultCell {...props} />
  if (!cellData) return null
  return <span>{rowData?.fraudReleasedAt ? 'Liberado' : 'Não envie'}</span>
}
