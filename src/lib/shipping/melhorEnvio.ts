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

/**
 * `unconfirmed`: serviços pedidos que vieram com `error` ou fora do formato. Não é "não atende o
 * CEP": a loja não sabe o motivo, e o pagamento não diz à cliente que a forma de envio acabou.
 * `limited`: o limite de chamadas da conta no Melhor Envio (HTTP 429).
 */
export type QuoteResult =
  | { ok: true; services: QuotedService[]; unconfirmed: ShippingServiceKey[] }
  | { ok: false; reason: 'unavailable' | 'unauthorized' | 'limited' }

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
 * Uma linha que não virou opção, e o serviço pedido a que ela se refere (se for um).
 * `stray`: a loja não sabe de que serviço a linha é (o id não é de nenhum que ela cota).
 */
type Dropped = {
  dropped: 'refused' | 'malformed'
  service: ShippingServiceKey | null
  stray: boolean
}

/**
 * Uma linha da resposta → serviço cotado; com `error` → `'refused'` (o texto do Melhor Envio
 * não diz se é o trecho ou uma falha dele); qualquer outra coisa fora do formato esperado →
 * `'malformed'`: serviço que a loja não pediu, preço que não é texto em reais, preço zero (a
 * loja não tem frete grátis, D-0066) e prazo fora de 0 a 60 dias ou com o mínimo acima do máximo.
 */
function toQuoted(entry: unknown, wanted: ShippingServiceKey[]): QuotedService | Dropped {
  if (typeof entry !== 'object' || entry === null) {
    return { dropped: 'malformed', service: null, stray: true }
  }
  const { id, price, error, delivery_range: range } = entry as Record<string, unknown>
  const known = SHIPPING_SERVICES.find((s) => s.melhorEnvioId === id)
  const service = known && wanted.includes(known.key) ? known.key : null
  const stray = !known
  if (error) return { dropped: 'refused', service, stray }
  if (service === null) return { dropped: 'malformed', service, stray }
  const priceCents = typeof price === 'string' ? priceToCents(price) : null
  const { min, max } = (range ?? {}) as Record<string, unknown>
  if (priceCents === null || priceCents === 0 || !isDays(min) || !isDays(max) || min > max) {
    return { dropped: 'malformed', service, stray }
  }
  return { service, priceCents, minDays: min, maxDays: max }
}

/** Lista de linhas da resposta: com um serviço só, o Melhor Envio devolve o objeto, não a lista. */
function responseEntries(data: unknown): unknown[] | null {
  if (Array.isArray(data)) return data.length > 0 ? data : null
  const isService =
    typeof data === 'object' && data !== null && typeof (data as { id?: unknown }).id === 'number'
  return isService ? [data] : null
}

/**
 * O id de uma linha, para o log: só um número inteiro curto (os ids de serviço do Melhor Envio).
 * O id vem da resposta: outro valor poderia trazer dado do cliente, e vira `?`.
 */
function idForLog(entry: unknown): string {
  const id = (entry as { id?: unknown } | null)?.id
  return typeof id === 'number' && Number.isInteger(id) && id >= 0 && id < 1000 ? String(id) : '?'
}

/** O quanto do aviso de um serviço recusado vai ao log. */
const MAX_REFUSAL_LOG = 200

/**
 * Log de um serviço recusado (com `error`). Todo dígito do texto vira `*` (ele pode trazer o
 * CEP do cliente), e o texto é cortado: vem da resposta, sem tamanho garantido.
 */
function logRefused(entry: unknown): void {
  const { error } = entry as { error?: unknown }
  const text = (typeof error === 'string' ? error : (JSON.stringify(error) ?? '')).replace(
    /\d/g,
    '*',
  )
  const shown = text.length > MAX_REFUSAL_LOG ? `${text.slice(0, MAX_REFUSAL_LOG)}…` : text
  console.error(`Melhor Envio: serviço ${idForLog(entry)} recusado: ${shown}`)
}

/**
 * Os campos do corpo da cotação que a loja manda. Do 422, só estes nomes vão ao log: o nome
 * de um campo vem da resposta, e um desconhecido poderia trazer dado da cliente.
 */
const QUOTE_FIELDS = new Set([
  'from.postal_code',
  'to.postal_code',
  'products',
  'products.id',
  'products.weight',
  'products.height',
  'products.width',
  'products.length',
  'products.insurance_value',
  'products.quantity',
  'services',
])

/**
 * Log do 422 (dado recusado): os campos recusados, sem o índice do produto, e quantos nomes
 * ficaram fora da lista. Nunca a mensagem nem o valor, que podem trazer o CEP. Corpo ilegível
 * = só o status.
 */
async function logInvalid(response: Response): Promise<void> {
  let errors: unknown
  try {
    errors = ((await response.json()) as { errors?: unknown } | null)?.errors
  } catch {
    // Corpo vazio ou que não é JSON: o log sai sem os campos.
  }
  const names =
    typeof errors === 'object' && errors !== null && !Array.isArray(errors)
      ? Object.keys(errors).map((name) => name.replace(/\.\d+(?=\.|$)/g, ''))
      : []
  const known = [...new Set(names.filter((name) => QUOTE_FIELDS.has(name)))]
  const unknown = names.filter((name) => !QUOTE_FIELDS.has(name)).length
  const parts = [
    ...(known.length > 0 ? [known.join(', ')] : []),
    ...(unknown > 0 ? [`${unknown} ${unknown === 1 ? 'campo' : 'campos'} fora da lista`] : []),
  ]
  console.error(
    `Melhor Envio: cotação recusada (HTTP 422)${parts.length > 0 ? `: ${parts.join(' e ')}` : ''}`,
  )
}

/**
 * Cota no Melhor Envio (`POST /api/v2/me/shipment/calculate`, cotação por
 * produtos: ele monta os volumes). Usa só `price` e `delivery_range`, nunca os
 * `custom_` do painel dele. Serviço com `error` sai da lista, e a recusa vai ao
 * log sem dígitos; todos assim = lista vazia ("não entregamos"). Linha fora do
 * formato sai com log e, se nada válido sobrar, a cotação fica indisponível. O
 * serviço pedido que saiu de um jeito ou de outro fica em `unconfirmed`; com uma
 * linha que a loja não sabe de que serviço é, também o pedido que não veio (pode
 * ser ela). O token nunca vai para log nem erro.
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
    if (response.status === 429) {
      console.error('Melhor Envio: limite de cotações da conta atingido (HTTP 429)')
      return { ok: false, reason: 'limited' }
    }
    if (response.status === 422) {
      await logInvalid(response)
      return { ok: false, reason: 'unavailable' }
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
  const unconfirmed = new Set<ShippingServiceKey>()
  let malformed = false
  let stray = false
  for (const entry of entries) {
    const quoted = toQuoted(entry, input.services)
    if (!('dropped' in quoted)) {
      services.push(quoted)
      continue
    }
    if (quoted.service) unconfirmed.add(quoted.service)
    stray ||= quoted.stray
    // Toda recusa deixa rastro, também a de um serviço só: é o que explica um "não entregamos"
    // ou uma forma de envio que o pagamento não confirmou.
    if (quoted.dropped === 'refused') {
      logRefused(entry)
      continue
    }
    malformed = true
    console.error(`Melhor Envio: serviço ${idForLog(entry)} com resposta fora do formato`)
  }
  // Nada válido e algo fora do formato: "agora não", nunca um "sem entrega" falso.
  if (services.length === 0 && malformed) return { ok: false, reason: 'unavailable' }
  if (stray) {
    const quoted = new Set(services.map(({ service }) => service))
    for (const key of input.services) if (!quoted.has(key)) unconfirmed.add(key)
  }
  return { ok: true, services, unconfirmed: [...unconfirmed] }
}
