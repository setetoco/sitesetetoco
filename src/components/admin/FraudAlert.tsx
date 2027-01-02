'use client'

import { Banner, useField } from '@payloadcms/ui'
import type { DateFieldClientComponent } from 'payload'

import { numericDateTime } from '@/lib/dateTimeText'
import { FRAUD_ALERT_ADVICE } from '@/lib/orderIssue'

/**
 * Alerta no topo do pedido de um pagamento com alerta de fraude do Mercado Pago (F4, D-0115):
 * "não envie" até o dono conferir e liberar; liberado, a marca fica como registro, com a data (quem
 * liberou aparece no campo "Alerta de fraude liberado por").
 */
export const FraudAlert: DateFieldClientComponent = ({ path }) => {
  const { value } = useField<string>({ path })
  const { value: releasedAt } = useField<string | null>({ path: 'fraudReleasedAt' })
  if (!value) return null
  const when = numericDateTime(value)
  if (releasedAt) {
    return (
      <Banner type="info">
        {`Alerta de fraude do Mercado Pago em ${when}, liberado em ${numericDateTime(releasedAt)} (horário de Brasília). Quem liberou aparece em "Alerta de fraude liberado por".`}
      </Banner>
    )
  }
  return (
    <Banner type="error">
      {`Alerta de fraude: não envie. O Mercado Pago mandou um alerta de fraude para o pagamento deste pedido em ${when} (horário de Brasília). ${FRAUD_ALERT_ADVICE}`}
    </Banner>
  )
}
