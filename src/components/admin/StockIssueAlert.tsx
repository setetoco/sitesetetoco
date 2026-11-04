'use client'

import { Banner, useField } from '@payloadcms/ui'
import type { TextFieldClientComponent } from 'payload'

/**
 * Alerta no topo do pedido pago quando faltou estoque na aprovação (o webhook
 * marca `stockIssue`). O reembolso é manual até a etapa 15.
 */
export const StockIssueAlert: TextFieldClientComponent = ({ path }) => {
  const { value } = useField<string>({ path })
  if (!value) return null
  return (
    <Banner type="error">
      {`Atenção: ${value}. O cliente pagou, mas faltou estoque quando o pagamento foi aprovado. Faça o reembolso pelo painel do Mercado Pago.`}
    </Banner>
  )
}
