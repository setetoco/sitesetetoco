import { PaymentError } from './amount'

/** O pagamento sem como cobrar agora (sem Access Token, conta do MP não conferida). */
/** Texto do dono (lote da parte 6, D-0058): nada foi ao Mercado Pago, então nada foi cobrado. */
const PAYMENT_UNAVAILABLE =
  'Pagamento indisponível no momento. Nada foi cobrado. Tente de novo em alguns minutos.'

/**
 * O código desta recusa: nada foi mandado ao Mercado Pago, então a tela trata como "tente de
 * novo" (`paymentRefusal`), nunca como um pagamento em curso ("não pague de novo").
 */
const PAYMENT_UNAVAILABLE_CODE = 'pagamento_indisponivel'

export const paymentUnavailable = () =>
  new PaymentError(PAYMENT_UNAVAILABLE, 503, { code: PAYMENT_UNAVAILABLE_CODE })
