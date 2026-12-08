import { brand } from '@/lib/brand'
import { SHIPPING_SERVICES, type ShippingServiceKey } from '@/lib/shipping/services'

import type { MelhorEnvioEnv } from './env'
import { safeErrorFields } from '@/lib/safeErrorFields'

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
export const TIMEOUT_MS = 8000

/**
 * Preço do Melhor Envio (texto, ex.: `"9.94"`) em centavos inteiros, sem
 * passar por `float`. Fora do formato `123` / `123.4` / `123.45` → null.
 */
export function priceToCents(text: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text)
  if (!match) return null
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
}

/**
 * Teto do prazo aceito, em dias úteis (o PAC mais longo fica bem abaixo). O "chega até"
 * conta dia a dia (`addBusinessDays`): um prazo absurdo na resposta travaria o servidor.
 */
const MAX_DELIVERY_DAYS = 60

const isDays = (value: unknown): value is number =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) <= MAX_DELIVERY_DAYS

/**
 * Uma linha da resposta → serviço cotado; com `error` (trecho não atendido) →
 * `'refused'`; qualquer outra coisa fora do formato esperado → `'malformed'`.
 */
function toQuoted(
  entry: unknown,
  wanted: ShippingServiceKey[],
): QuotedService | 'refused' | 'malformed' {
  if (typeof entry !== 'object' || entry === null) return 'malformed'
  const { id, price, error, delivery_range: range } = entry as Record<string, unknown>
  if (error) return 'refused'
  const known = SHIPPING_SERVICES.find((s) => s.melhorEnvioId === id)
  if (!known || !wanted.includes(known.key)) return 'malformed'
  const priceCents = typeof price === 'string' ? priceToCents(price) : null
  const { min, max } = (range ?? {}) as Record<string, unknown>
  if (priceCents === null || !isDays(min) || !isDays(max)) return 'malformed'
  return { service: known.key, priceCents, minDays: min, maxDays: max }
}

/** Lista de linhas da resposta: com um serviço só, o Melhor Envio devolve o objeto, não a lista. */
function responseEntries(data: unknown): unknown[] | null {
  if (Array.isArray(data)) return data.length > 0 ? data : null
  const isService =
    typeof data === 'object' && data !== null && typeof (data as { id?: unknown }).id === 'number'
  return isService ? [data] : null
}

/**
 * Log de um serviço recusado (com `error`). Todo dígito do texto vira `*`: ele
 * pode trazer o CEP do cliente.
 */
function logRefused(entry: unknown): void {
  const { id, error } = entry as { id?: unknown; error?: unknown }
  const text = (typeof error === 'string' ? error : (JSON.stringify(error) ?? '')).replace(
    /\d/g,
    '*',
  )
  console.error(`Melhor Envio: serviço ${typeof id === 'number' ? id : '?'} recusado: ${text}`)
}

/**
 * Cota no Melhor Envio (`POST /api/v2/me/shipment/calculate`, cotação por
 * produtos: ele monta os volumes). Usa só `price` e `delivery_range`, nunca os
 * `custom_` do painel dele. Serviço com `error` (ex.: trecho não atendido) sai
 * da lista; se todos saírem assim ("não entregamos"), cada recusa vai ao log
 * sem dígitos. Linha fora do formato sai com log e, se nada válido sobrar, a
 * cotação fica indisponível. O token nunca vai para log nem erro.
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
      // Cm inteiros, para cima: a API encolhe a medida decimal (16,5 → 16) e o pacote
      // declarado menor cota abaixo do custo real.
      height: Math.ceil(item.heightCm),
      width: Math.ceil(item.widthCm),
      length: Math.ceil(item.lengthCm),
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
    // Só o nome e o código do erro (TimeoutError, TypeError, SyntaxError): nada da requisição.
    console.error('Melhor Envio: cotação falhou', safeErrorFields(error))
    return { ok: false, reason: 'unavailable' }
  }

  const entries = responseEntries(data)
  if (!entries) {
    console.error('Melhor Envio: resposta da cotação sem lista de serviços')
    return { ok: false, reason: 'unavailable' }
  }
  const services: QuotedService[] = []
  const refused: unknown[] = []
  let malformed = false
  for (const entry of entries) {
    const quoted = toQuoted(entry, input.services)
    if (quoted === 'refused') {
      refused.push(entry)
      continue
    }
    if (quoted === 'malformed') {
      malformed = true
      const id = (entry as { id?: unknown } | null)?.id
      console.error(`Melhor Envio: serviço ${String(id ?? '?')} com resposta fora do formato`)
      continue
    }
    services.push(quoted)
  }
  // Nada válido e algo fora do formato: "agora não", nunca um "sem entrega" falso.
  if (services.length === 0 && malformed) return { ok: false, reason: 'unavailable' }
  // "Não entregamos neste CEP" deixa rastro: por que cada serviço recusou.
  if (services.length === 0) refused.forEach(logRefused)
  return { ok: true, services }
}
