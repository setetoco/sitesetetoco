'use client'

import { Banner, useField } from '@payloadcms/ui'
import type { TextFieldClientComponent } from 'payload'

import { DOUBLE_PAYMENT } from '@/lib/orderIssue'

/**
 * Alerta no topo do pedido pago com problema (a liquidação marca `stockIssue` quando o pedido
 * nasce): faltou estoque na aprovação ou o carrinho foi pago 2×. O reembolso é manual até a
 * etapa 15.
 */
export const StockIssueAlert: TextFieldClientComponent = ({ path }) => {
  const { value } = useField<string>({ path })
  if (!value) return null
  return (
    <Banner type="error">
      {value === DOUBLE_PAYMENT
        ? `Atenção: ${value}. O cliente pagou duas vezes pelo mesmo carrinho e este pedido não baixou estoque. Faça o reembolso deste pagamento pelo painel do Mercado Pago.`
        : `Atenção: ${value}. O cliente pagou, mas faltou estoque quando o pagamento foi aprovado. Faça o reembolso pelo painel do Mercado Pago.`}
    </Banner>
  )
}
