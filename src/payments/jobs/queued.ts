import type { PayloadRequest } from 'payload'

/**
 * Marca no pedido (`req.context`) que ele pôs trabalho na fila do pagamento: quem responde ao
 * MP ou à tela (webhook, estado da compra) adianta a fila depois da resposta só então
 * (`kickPaymentQueue`). Sem dependência: a liquidação e as tarefas a usam.
 */
const KEY = 'paymentWorkQueued'

export function markPaymentWork(req: PayloadRequest): void {
  req.context[KEY] = true
}

export const queuedPaymentWork = (req: PayloadRequest): boolean => req.context?.[KEY] === true
