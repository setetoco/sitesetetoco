/**
 * O que cada aviso do Mercado Pago pede (Webhooks e notificações opcionais da API de Orders),
 * lido do endereço e do corpo depois da assinatura conferida. Só o `data.id` do endereço entra na
 * assinatura: o resto do corpo nunca é prova (`.claude/rules/pagamento.md`). Cada número que sai
 * daqui tem o formato conferido, para ir ao log, à fila e ao e-mail sem levar texto de fora.
 * Formatos lidos na documentação de notificações opcionais e de contestações (02/01/2027).
 */

/** O aviso, como a loja o trata. */
export type Notice =
  /** O evento "Order": `data.id` do endereço é a order, lida na API antes de tudo. */
  | { kind: 'order'; order: string }
  /** O evento "Order" assinado e sem o id: nada a ler, e nunca um 200 calado (P-1124). */
  | { kind: 'order-without-id' }
  /**
   * O evento "Contestações": `type=topic_chargebacks_wh` no endereço, ou só o corpo com
   * `action: order.charged_back`. O `ORD…` do corpo (ou do endereço) é pista: a order é relida
   * na API, na fila.
   */
  | { kind: 'chargeback'; order: string }
  /** Contestação sem um `ORD…` legível no corpo nem no endereço. */
  | { kind: 'chargeback-without-order' }
  /**
   * O evento "Alertas de fraude" (`stop_delivery_op_wh`): `notification` é o id assinado (o da
   * notificação); `payment`, o número do pagamento do corpo, fora da assinatura (pode faltar).
   */
  | { kind: 'fraud'; notification: string; payment?: string }
  /** Alerta de fraude sem um id de notificação legível. */
  | { kind: 'fraud-without-id' }
  /** O evento "Reclamações" (`claim`): `data.id` do endereço é o número da reclamação. */
  | { kind: 'claim'; claim: string }
  /** Reclamação sem um número legível. */
  | { kind: 'claim-without-id' }
  /** Outro evento: só o nome, se é um da lista, vai ao log. */
  | { kind: 'other'; type: string }

/**
 * Os tipos de aviso que o Mercado Pago documenta. Fora da lista, o log diz "desconhecido": o tipo
 * vem do endereço ou do corpo, fora da assinatura.
 */
const KNOWN_TYPES: ReadonlySet<string> = new Set([
  'order',
  'payment',
  'merchant_order',
  'topic_merchant_order_wh',
  'topic_chargebacks_wh',
  'topic_claims_integration_wh',
  'claim',
  'stop_delivery_op_wh',
  'delivery_cancellation',
  'mp-connect',
  'point_integration_wh',
  'plan',
  'subscription',
  'invoice',
])

/** O id de uma order da API de Orders (`ORD` e letras e dígitos). */
const ORDER_ID = /^ORD[0-9A-Z]{1,60}$/i
/** Números longos do Mercado Pago (pagamento, reclamação). */
const NUMBER_ID = /^\d{1,19}$/
/** O id de uma notificação: dígitos nos exemplos; letras, dígitos e hífen, até 64, por garantia. */
const NOTIFICATION_ID = /^[0-9A-Za-z-]{1,64}$/

/** O texto de `value`, só se ele é um texto ou um número inteiro com o formato `pattern`. */
function idText(value: unknown, pattern: RegExp): string | undefined {
  const text =
    typeof value === 'string'
      ? value
      : typeof value === 'number' && Number.isSafeInteger(value)
        ? String(value)
        : undefined
  return text !== undefined && pattern.test(text) ? text : undefined
}

const field = (from: unknown, key: string): unknown =>
  from && typeof from === 'object' ? (from as Record<string, unknown>)[key] : undefined

/**
 * O aviso, pelo endereço (`type`, `data.id`) e pelo corpo, que chega como `unknown`. O tipo do
 * endereço vale antes do do corpo: a contestação chega com `type=topic_chargebacks_wh` no endereço
 * e `type: order` no corpo.
 */
export function noticeOf(query: URLSearchParams, body: unknown): Notice {
  const dataId = query.get('data.id') ?? ''
  const bodyType = field(body, 'type')
  const type = query.get('type') ?? (typeof bodyType === 'string' ? bodyType : undefined)
  const data = field(body, 'data')
  // O `ORD…` do endereço, que é o id assinado; sem ele no formato (a página mostra o aviso sem o
  // endereço, e o simulador manda outro número), o do corpo. Sempre em maiúsculas, como a API
  // devolve: a mesma order é a mesma chave na fila.
  const chargebackOf = (): Notice => {
    const order = idText(dataId, ORDER_ID) ?? idText(field(data, 'id'), ORDER_ID)
    return order
      ? { kind: 'chargeback', order: order.toUpperCase() }
      : { kind: 'chargeback-without-order' }
  }
  switch (type) {
    case 'order':
      if (dataId) return { kind: 'order', order: dataId }
      // A página de notificações de contestação mostra o corpo sem o endereço: sem `data.id`, só a
      // ação diz que é contestação.
      if (field(body, 'action') === 'order.charged_back') return chargebackOf()
      return { kind: 'order-without-id' }
    case 'topic_chargebacks_wh':
      return chargebackOf()
    // Só o `stop_delivery_op_wh` é o "Alertas de fraude" na documentação.
    case 'stop_delivery_op_wh': {
      // Sem `data.id` no endereço, a assinatura não tem id: fica o `id` do corpo, com formato.
      const notification = idText(dataId || field(body, 'id'), NOTIFICATION_ID)
      if (!notification) return { kind: 'fraud-without-id' }
      const payment = idText(field(data, 'payment_id'), NUMBER_ID)
      return { kind: 'fraud', notification, ...(payment ? { payment } : {}) }
    }
    case 'claim':
    case 'topic_claims_integration_wh': {
      const claim = idText(dataId || field(data, 'id'), NUMBER_ID)
      return claim ? { kind: 'claim', claim } : { kind: 'claim-without-id' }
    }
    default:
      return { kind: 'other', type: type && KNOWN_TYPES.has(type) ? type : 'desconhecido' }
  }
}
