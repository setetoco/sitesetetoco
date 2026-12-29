/**
 * A validade do pagamento pendente (P-1113): a regra de "este pagamento ainda vale para o
 * checkout da tela", num lugar só, para o servidor e para a tela. Antes ela estava escrita à
 * parte no frete cobrado (`shippingForCharge`), no Pix reaberto (`/checkout/pix-aberto`) e nas
 * respostas do "Pagar" (`usePaymentAttempt`). Uma conferência fica de fora, de propósito: a data
 * do "chega até", que só a cobrança faz (D-0103; no Pix reaberto, a meia-noite o cancelaria).
 */

/** Um frete: o serviço, o valor em centavos e, se conhecido, o prazo máximo em dias úteis. */
type ShippingTerms = {
  service: string | null | undefined
  cents: number | null | undefined
  maxDays?: number | null
}

/**
 * O que mudou entre o frete de antes e o mais novo. `later`: o mais novo chega depois (o prazo
 * máximo cresceu); sem um dos prazos (a página de antes não o manda), não conta.
 */
export function shippingChange(
  before: ShippingTerms,
  after: ShippingTerms,
): { service: boolean; price: boolean; later: boolean } {
  return {
    service: after.service !== before.service,
    price: after.cents !== before.cents,
    later: before.maxDays != null && after.maxDays != null && after.maxDays > before.maxDays,
  }
}

/**
 * O frete de antes ainda vale diante do mais novo (decisão do dono, 07/12/2026): o mesmo serviço,
 * o mesmo valor, e o mais novo não chega depois. O prazo menor vale sem aviso (a favor da
 * cliente). Usada nos dois sentidos em que o mais novo aparece:
 * - no pagamento, o frete que a tela mostra (antes) diante da recotação do servidor (mais nova):
 *   não vale → 409 `frete_mudou` (`shippingForCharge`, que confere ainda a data, D-0103);
 * - no Pix reaberto, o frete gravado no Pix (antes) diante do que a tela mostra agora (mais
 *   novo): não vale → o Pix é cancelado (`/checkout/pix-aberto`).
 */
export function shippingHolds(before: ShippingTerms, after: ShippingTerms): boolean {
  const change = shippingChange(before, after)
  return !change.service && !change.price && !change.later
}

/** A escolha da Entrega que um "Pagar" levou: o CEP e o frete (serviço e valor). */
type DeliveryChoice = { postalCode: string; shipping: { service: string; seenCents: number } }

/**
 * A escolha da Entrega de agora ainda é a do clique: o mesmo CEP, o mesmo serviço e o mesmo
 * valor. Só então a resposta do servidor (o prazo do Pix gerado, a recotação do `frete_mudou`)
 * fala do frete da tela; com o CEP trocado no meio do "Pagar", ela é a do endereço antigo, e o
 * frete escolhido depois fica (o próximo clique cota o de agora). O prazo não entra: o servidor
 * aceita um prazo menor sem aviso, e a tela grava o do Pix.
 */
export function sameDeliveryChoice(
  clicked: DeliveryChoice,
  latest: DeliveryChoice | null | undefined,
): boolean {
  return (
    !!latest &&
    latest.postalCode === clicked.postalCode &&
    latest.shipping.service === clicked.shipping.service &&
    latest.shipping.seenCents === clicked.shipping.seenCents
  )
}
