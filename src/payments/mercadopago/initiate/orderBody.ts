import { TIME_ZONE } from '@/lib/locale'
import { SHIPPING_SERVICES, type ShippingServiceKey } from '@/lib/shipping/services'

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
export const MP_CATEGORY = 'others'

/** "Maria da Silva" → Maria / da Silva (o contrato garante nome e sobrenome). */
export function splitName(name: string): { first_name: string; last_name: string } {
  const [first = '', ...rest] = name.trim().split(/\s+/)
  return { first_name: first, last_name: rest.join(' ') }
}

/**
 * Frete como item próprio: a criação do pagamento no MP não tem campo de frete.
 * Frete de R$ 0,00 não vira item (nenhum item de preço 0 vai ao MP).
 */
export function shippingItems(service: ShippingServiceKey, cents: number) {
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
