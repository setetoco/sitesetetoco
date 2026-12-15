'use client'

import { Banner, useField } from '@payloadcms/ui'
import type { DateFieldClientComponent } from 'payload'

import { WITHDRAWAL_REASONS, type WithdrawalReason } from '@/lib/order/withdrawalReasons'
import { withdrawalDateTime } from '@/lib/order/withdrawalTime'

/**
 * Alerta no topo do pedido de que a cliente desistiu pela loja (P-1185, passo 11 da parte 5):
 * quando, o motivo (se deu) e o que fazer. O dono confere o prazo da lei (7 dias do recebimento:
 * a loja não grava a entrega), combina a devolução (o frete da volta é da loja) e reembolsa no
 * Mercado Pago (manual até a etapa 15, D-0038). O estoque não volta sozinho.
 */
export const WithdrawalAlert: DateFieldClientComponent = ({ path }) => {
  const { value } = useField<string>({ path })
  const { value: reason } = useField<WithdrawalReason | null>({ path: 'withdrawalReason' })
  if (!value) return null
  // Um motivo que saiu da lista aparece como foi gravado: nunca "sem motivo".
  const label = reason ? (WITHDRAWAL_REASONS[reason] ?? reason) : null
  return (
    <Banner type="info">
      {`Desistência: a cliente desistiu da compra pela loja em ${withdrawalDateTime(value)} (horário de Brasília)${label ? `, motivo: "${label}"` : ', sem motivo'}. Confira se está dentro dos 7 dias a partir do recebimento, combine a devolução com ela (o frete da volta é da loja) e reembolse no painel do Mercado Pago. O estoque não volta sozinho: ajuste quando o produto voltar.`}
    </Banner>
  )
}
