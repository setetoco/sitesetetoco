'use client'

import { Banner, useField } from '@payloadcms/ui'
import type { DateFieldClientComponent } from 'payload'

import { numericDateTime } from '@/lib/dateTimeText'
import { WITHDRAWAL_REASONS, type WithdrawalReason } from '@/lib/order/withdrawalReasons'
import { WITHDRAWAL_ADVICE } from '@/lib/orderIssue'

/**
 * Alerta no topo do pedido de que a cliente desistiu pela loja (P-1185, passo 11 da parte 5):
 * quando, o motivo (se deu) e o que fazer (`WITHDRAWAL_ADVICE`, o mesmo do e-mail). O pedido que não
 * saiu não sai; no que saiu, o dono confere o prazo da lei (7 dias do recebimento:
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
    <Banner type="warning">
      {`Desistência: a cliente desistiu da compra pela loja em ${numericDateTime(value)} (horário de Brasília)${label ? `, motivo: "${label}"` : ', sem motivo'}. ${WITHDRAWAL_ADVICE}`}
    </Banner>
  )
}
