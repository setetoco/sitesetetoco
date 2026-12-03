/**
 * Textos do frete que a tela e o servidor (o pagamento, `shippingForCharge`) mostram
 * iguais. Sem dependência de tela: o servidor pode importar.
 */

/** "Agora não": rota, rede, Melhor Envio fora ou resposta fora do contrato. */
export const UNAVAILABLE = 'Não foi possível calcular o frete agora. Tente de novo em instantes.'
/** A cotação voltou sem nenhuma opção. */
export const NO_DELIVERY = 'Não entregamos neste CEP pelos Correios.'
