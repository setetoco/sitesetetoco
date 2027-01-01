'use client'

import { Banner, useField } from '@payloadcms/ui'
import type { TextFieldClientComponent } from 'payload'

import { DOUBLE_PAYMENT, STOCK_ISSUE } from '@/lib/orderIssue'

/**
 * Alerta no topo do pedido pago com problema (a liquidação marca `stockIssue` quando o pedido
 * nasce): faltou estoque na aprovação ou o carrinho foi pago 2×. O reembolso é manual até a
 * etapa 15. Marca que o painel não conhece: só manda conferir o pedido.
 */
export const StockIssueAlert: TextFieldClientComponent = ({ path }) => {
  const { value } = useField<string>({ path })
  if (!value) return null
  // A marca é texto livre no banco (P-2450): a que o painel não conhece não ganha o texto de outra.
  const explained = Object.hasOwn(WHAT_TO_DO, value)
    ? WHAT_TO_DO[value]
    : 'Confira este pedido antes de enviar.'
  return <Banner type="error">{`Atenção: ${value}. ${explained}`}</Banner>
}

/** O que houve e o que fazer, por marca. Textos do dono; o do "sem estoque" repete o do e-mail. */
const WHAT_TO_DO: Record<string, string> = {
  [STOCK_ISSUE]:
    'A cliente pagou, mas faltou estoque de algum item quando o pagamento foi aprovado. Nenhum item deste pedido foi baixado do estoque. Se não tiver como enviar, reembolse no painel do Mercado Pago. Se for enviar, tire do estoque as unidades de cada item, em "Ajustar estoque". No item que faltou, some antes as unidades que você achou.',
  [DOUBLE_PAYMENT]:
    'A cliente pagou duas vezes pelo mesmo carrinho e este pedido não baixou estoque. Faça o reembolso deste pagamento pelo painel do Mercado Pago.',
}
