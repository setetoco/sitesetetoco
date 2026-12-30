import { brand } from '@/lib/brand'
import type { CheckoutContact, CheckoutDelivery } from '@/lib/checkout/contract'
import { TIME_ZONE } from '@/lib/locale'
import { SHIPPING_SERVICES, type ShippingServiceKey } from '@/lib/shipping/services'

import type { ChargeItem } from '../amount'
import type { GatewayCreateInput } from '../client'

/** Data no formato do Mercado Pago, no fuso da loja: 2026-11-03T15:00:00.000-03:00. */
export function mercadoPagoDate(date: Date): string {
  const offset = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    timeZoneName: 'longOffset',
  })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName')!
    .value.replace('GMT', '')
  const sign = offset.startsWith('-') ? -1 : 1
  const [h = '0', m = '0'] = offset.slice(1).split(':')
  const local = new Date(date.getTime() + sign * (Number(h) * 60 + Number(m)) * 60_000)
  return local.toISOString().replace('Z', offset || '+00:00')
}

/** Categoria do item na taxonomia do MP (artigos religiosos não têm categoria própria lá). */
const MP_CATEGORY = 'others'

/** "Maria da Silva" → Maria / da Silva (o contrato garante nome e sobrenome). */
function splitName(name: string): { first_name: string; last_name: string } {
  const [first = '', ...rest] = name.trim().split(/\s+/)
  return { first_name: first, last_name: rest.join(' ') }
}

/**
 * Frete como item próprio: a criação do pagamento no MP não tem campo de frete.
 * Frete de R$ 0,00 não vira item (nenhum item de preço 0 vai ao MP).
 */
function shippingItems(service: ShippingServiceKey, cents: number) {
  if (cents === 0) return []
  const { carrier, name } = SHIPPING_SERVICES.find((s) => s.key === service)!
  return [
    {
      id: `frete-${service}`,
      title: `Frete ${carrier} ${name}`,
      quantity: 1,
      unit_price: cents / 100,
      category_id: MP_CATEGORY,
    },
  ]
}

/**
 * O corpo da order no Mercado Pago, só com o que o servidor conferiu: o valor e as parcelas da
 * cobrança (`chargeFor`), os itens a preço do banco, o frete recotado, o contato e a entrega
 * validados e o e-mail da conta. Nada do cartão além do token e da bandeira (PCI).
 */
export function orderBody(input: {
  reference: string
  amountCents: number
  installments: number
  /** O máximo de parcelas sem juros para o valor (`chargeFor`); só vale no cartão. */
  maxInstallments: number
  items: ChargeItem[]
  shipping: { service: ShippingServiceKey; cents: number }
  contact: CheckoutContact
  delivery: CheckoutDelivery
  email: string
  payment:
    | { method: 'pix' }
    | { method: 'card'; token: string; paymentMethodID: string; holderCpf: string }
  payerCpf: string
}): GatewayCreateInput {
  const { reference, amountCents, installments, maxInstallments, items, shipping } = input
  const { contact, delivery } = input
  const { email, payment, payerCpf } = input
  const name = splitName(contact.name)
  return {
    transaction_amount: amountCents / 100,
    description: `Compra na ${brand.name}`,
    external_reference: reference,
    // Qualidade do MP: nome na fatura (menos contestação); itens, comprador e entrega
    // (antifraude aprova mais). O frete já está no `transaction_amount` (`chargeFor`).
    statement_descriptor: brand.statementDescriptor,
    additional_info: {
      items: [
        ...items.map((i) => ({
          id: String(i.variant ?? i.product),
          title: i.title,
          quantity: i.quantity,
          unit_price: i.unitCents / 100,
          category_id: MP_CATEGORY,
        })),
        ...shippingItems(shipping.service, shipping.cents),
      ],
      payer: {
        ...name,
        // Celular com DDD (11 dígitos, `mobilePhoneSchema`): DDD + número.
        phone: { area_code: contact.phone.slice(0, 2), number: contact.phone.slice(2) },
        address: {
          zip_code: delivery.postalCode,
          street_name: delivery.street,
          street_number: delivery.number,
          neighborhood: delivery.district,
          city_name: delivery.city,
          state_name: delivery.state,
        },
      },
      // Complemento é texto livre: não vira `floor`/`apartment`.
      shipments: {
        receiver_address: {
          zip_code: delivery.postalCode,
          street_name: delivery.street,
          street_number: delivery.number,
          neighborhood: delivery.district,
          city_name: delivery.city,
          state_name: delivery.state,
        },
      },
    },
    installments,
    // CPF de quem paga: o do titular no cartão, o do comprador no Pix.
    payer: {
      email,
      ...name,
      identification: {
        type: 'CPF',
        number: payment.method === 'card' ? payment.holderCpf : payerCpf,
      },
    },
    // A validade do Pix vai como duração, na tradução (orderMapping.ts); o emissor do
    // cartão não tem campo na API de Orders.
    ...(payment.method === 'pix'
      ? { payment_method_id: 'pix' }
      : {
          payment_method_id: payment.paymentMethodID,
          token: payment.token,
          max_installments: maxInstallments,
        }),
  }
}
