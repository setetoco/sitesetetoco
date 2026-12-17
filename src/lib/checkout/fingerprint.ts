import { createHash } from 'node:crypto'

import type { CheckoutContact, CheckoutDelivery, CheckoutShipping } from '@/lib/checkout/contract'

/** Item como foi cobrado: preço unitário em centavos lido do banco. */
type FingerprintItem = { product: number; variant?: number; quantity: number; unitCents: number }

/**
 * Impressão digital do checkout (spec do checkout, Servidor 8): SHA-256 em hex
 * do JSON canônico de itens cobrados, frete, endereço e contato. Gravada
 * na transação pelo `initiatePayment`; o Pix pendente só é reaberto
 * (`POST /checkout/pix-aberto`) com a mesma impressão. Só os campos listados
 * aqui entram, em ordem fixa (nunca o CPF nem outro campo que vier junto);
 * itens em ordem de produto e variação (linhas do mesmo item: por quantidade e
 * preço, para a ordem delas no carrinho não mudar o resultado); texto opcional vazio vale o
 * mesmo que ausente. O e-mail não entra (P-1171): o carrinho é da conta (a rota só reabre o Pix
 * à dona dele), e a conta que troca de e-mail segue com o mesmo checkout.
 */
export function checkoutFingerprint(x: {
  contact: CheckoutContact
  delivery: CheckoutDelivery
  shipping: CheckoutShipping
  items: FingerprintItem[]
}): string {
  const { contact, delivery: d, shipping } = x
  const items = x.items
    .map(({ product, variant, quantity, unitCents }) => ({
      product,
      variant: variant ?? null,
      quantity,
      unitCents,
    }))
    .sort(
      (a, b) =>
        a.product - b.product ||
        (a.variant ?? 0) - (b.variant ?? 0) ||
        a.quantity - b.quantity ||
        a.unitCents - b.unitCents,
    )
  const canonical = {
    contact: { name: contact.name, phone: contact.phone },
    delivery: {
      postalCode: d.postalCode,
      street: d.street,
      number: d.number,
      complement: d.complement || null,
      district: d.district,
      city: d.city,
      state: d.state,
      recipient: d.recipient || null,
      reference: d.reference || null,
    },
    shipping: {
      service: shipping.service,
      cents: shipping.cents,
      minDays: shipping.minDays,
      maxDays: shipping.maxDays,
    },
    items,
  }
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}
