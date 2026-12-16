/**
 * A frase de quem passou do limite por IP (aprovada pelo dono em 08/12/2026). Sem código de
 * servidor: a tela também a mostra quando uma rota responde 429.
 */
export const TOO_MANY_REQUESTS =
  'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.'

/**
 * A recusa do pedido que chega sem o IP do cliente na loja no ar (P-1136): é configuração da
 * hospedagem, não culpa de quem pediu. Texto do dono (lote da parte 6, D-0058).
 */
export const NO_CLIENT_IP = 'Estamos com uma instabilidade. Tente de novo em alguns minutos.'
