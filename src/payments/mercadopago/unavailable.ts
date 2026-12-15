import { PaymentError } from './amount'

/** O pagamento sem como cobrar agora (sem Access Token, conta do MP não conferida). */
const PAYMENT_UNAVAILABLE = 'Pagamento indisponível no momento.'

/**
 * O código desta recusa: nada foi mandado ao Mercado Pago, então a tela trata como "tente de
 * novo" (`paymentRefusal`), nunca como um pagamento em curso ("não pague de novo").
 */
const PAYMENT_UNAVAILABLE_CODE = 'pagamento_indisponivel'

export const paymentUnavailable = () =>
  new PaymentError(PAYMENT_UNAVAILABLE, 503, { code: PAYMENT_UNAVAILABLE_CODE })
