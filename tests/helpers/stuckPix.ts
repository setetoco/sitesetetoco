import { mercadoPagoGateway } from '@/payments/mercadopago/client'

/**
 * O Pix do comprador "APRO" que o sandbox do Mercado Pago deixa `pending` (P-2036). O sandbox o
 * aprova sozinho em cerca de 8 s (medido em 05/12/2026), mas às vezes passa de 60 s: 2 de 9 no
 * `test:sandbox` de 21/12/2026, e 5 de 40 sem a loja no meio, na medição de 17/12/2026. Escolha
 * do dono (21/12/2026): o teste cancela esse Pix, anota no registro e paga de novo, uma vez só;
 * 2 seguidas reprovam. Usado no `test:net` e no `test:sandbox`.
 */

/** O prazo do sandbox para aprovar o Pix "APRO" (o mesmo de antes da P-2036). */
const DEADLINE_MS = 60_000

/** Se a order é aprovada em até 60 s (lida na API a cada 3 s, como a loja lê), sem reprovar. */
export async function approvedWithin(orderId: string): Promise<boolean> {
  const until = Date.now() + DEADLINE_MS
  for (;;) {
    if ((await mercadoPagoGateway().getPayment(orderId)).status === 'approved') return true
    if (Date.now() + 3_000 > until) return false
    await new Promise((resolve) => setTimeout(resolve, 3_000))
  }
}

/**
 * Cancela no Mercado Pago o Pix que não foi aprovado a tempo e devolve a linha do registro, já
 * escrita na saída do teste. Se o cancelamento falha, a linha diz o estado lido depois: aprovado
 * logo após o prazo (então esperar mais bastaria) ou outra coisa.
 */
export async function cancelStuckPix(suite: string, orderId: string): Promise<string> {
  const gateway = mercadoPagoGateway()
  const outcome = await gateway.cancelPayment(orderId).then(
    (order) => `cancelado (${order.status})`,
    async (error: unknown) => {
      const status = await gateway.getPayment(orderId).then(
        (order) => order.status,
        () => 'ilegível',
      )
      const reason = error instanceof Error ? error.message : String(error)
      return `não cancelado (estado agora: ${status}): ${reason}`
    },
  )
  const note = `o Mercado Pago não aprovou o Pix ${orderId} em ${DEADLINE_MS / 1000} s; ${outcome} (P-2036)`
  console.warn(`[${suite}] ${note}`)
  return note
}
