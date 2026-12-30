/**
 * Status do Mercado Pago que não tiram dinheiro do cliente (recusado, cancelado, estornado
 * ou contestado e devolvido). Uma lista só, para o servidor (nova tentativa, estado da
 * compra) e para a tela do Cartão (mensagem de recusa): sem código de servidor, a tela
 * pode importar. Qualquer outro status, inclusive um desconhecido, conta como cobrança:
 * na dúvida, não cobra de novo, e a tela vai à Confirmação (o valor pode estar reservado).
 *
 * `refunded` e `charged_back` não vêm na resposta da criação do pagamento (o Mercado Pago
 * só os dá depois de um pagamento aprovado); se viessem, a tentativa ficaria `pending` no
 * servidor, como hoje, e a tela mostraria a recusa.
 */
export const NOT_CHARGING: ReadonlySet<string> = new Set([
  'rejected',
  'cancelled',
  'refunded',
  'charged_back',
])

/**
 * As situações que a loja conhece, depois da tradução da order (`fromOrder`): as que não cobram
 * e as 3 que cobram ou podem cobrar. Outra é anomalia: conta como cobrando (acima) e vai ao log.
 */
export const KNOWN_STATUSES: ReadonlySet<string> = new Set([
  ...NOT_CHARGING,
  'pending',
  'in_process',
  'approved',
])
