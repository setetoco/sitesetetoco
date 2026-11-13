import { brand } from '@/lib/brand'
import { SHIPPING_SERVICES, type ShippingServiceKey } from '@/lib/shipping/services'

import type { MelhorEnvioEnv } from './env'

/** Um item da cotação, com peso e medidas já embalado (dados do painel). */
export type ShippingPackageItem = {
  weightGrams: number
  heightCm: number
  widthCm: number
  lengthCm: number
  unitCents: number
  quantity: number
}

export type QuotedService = {
  service: ShippingServiceKey
  priceCents: number
  minDays: number
  maxDays: number
}

type QuoteInput = {
  fromCep: string
  toCep: string
  items: ShippingPackageItem[]
  services: ShippingServiceKey[]
}

type QuoteResult =
  { ok: true; services: QuotedService[] } | { ok: false; reason: 'unavailable' | 'unauthorized' }

/** Tempo máximo de espera pela cotação; depois disso, "agora não" ao cliente. */
const TIMEOUT_MS = 8000

/**
 * Preço do Melhor Envio (texto, ex.: `"9.94"`) em centavos inteiros, sem
 * passar por `float`. Fora do formato `123` / `123.4` / `123.45` → null.
 */
export function priceToCents(text: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text)
  if (!match) return null
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
}

const isDays = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0

/** Uma linha da resposta → serviço cotado; com `error`, fora da lista ou malformada → null. */
function toQuoted(entry: unknown, wanted: ShippingServiceKey[]): QuotedService | null {
  if (typeof entry !== 'object' || entry === null) return null
  const { id, price, error, delivery_range: range } = entry as Record<string, unknown>
  if (error) return null
  const known = SHIPPING_SERVICES.find((s) => s.melhorEnvioId === id)
  if (!known || !wanted.includes(known.key)) return null
  const priceCents = typeof price === 'string' ? priceToCents(price) : null
  const { min, max } = (range ?? {}) as Record<string, unknown>
  if (priceCents === null || !isDays(min) || !isDays(max)) return null
  return { service: known.key, priceCents, minDays: min, maxDays: max }
}

/**
 * Cota no Melhor Envio (`POST /api/v2/me/shipment/calculate`, cotação por
 * produtos: ele monta os volumes). Usa só `price` e `delivery_range`, nunca os
 * `custom_` do painel dele. Serviço com `error` (ex.: trecho não atendido) sai
 * da lista. O token nunca vai para log nem erro.
 */
export async function quoteMelhorEnvio(
  input: QuoteInput,
  deps: { fetch: typeof fetch; env: MelhorEnvioEnv },
): Promise<QuoteResult> {
  const { env } = deps
  const ids = SHIPPING_SERVICES.filter((s) => input.services.includes(s.key)).map(
    (s) => s.melhorEnvioId,
  )
  const body = {
    from: { postal_code: input.fromCep },
    to: { postal_code: input.toCep },
    products: input.items.map((item, index) => ({
      id: String(index + 1),
      weight: item.weightGrams / 1000,
      height: item.heightCm,
      width: item.widthCm,
      length: item.lengthCm,
      insurance_value: item.unitCents / 100,
      quantity: item.quantity,
    })),
    services: ids.join(','),
  }

  let response: Response
  let data: unknown
  try {
    response = await deps.fetch(`${env.baseUrl}/api/v2/me/shipment/calculate`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.token}`,
        'User-Agent': `${brand.name} (${env.contactEmail})`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (response.status === 401 || response.status === 403) {
      console.error('Melhor Envio: token recusado')
      return { ok: false, reason: 'unauthorized' }
    }
    if (!response.ok) {
      console.error(`Melhor Envio: cotação falhou (HTTP ${response.status})`)
      return { ok: false, reason: 'unavailable' }
    }
    data = await response.json()
  } catch (error) {
    // Só o nome do erro (TimeoutError, TypeError, SyntaxError): nada da requisição.
    console.error(`Melhor Envio: cotação falhou (${error instanceof Error ? error.name : 'erro'})`)
    return { ok: false, reason: 'unavailable' }
  }

  if (!Array.isArray(data) || data.length === 0) {
    console.error('Melhor Envio: resposta da cotação sem lista de serviços')
    return { ok: false, reason: 'unavailable' }
  }
  const services = data
    .map((entry) => toQuoted(entry, input.services))
    .filter((s): s is QuotedService => s !== null)
  return { ok: true, services }
}
