import type { Payload, Where } from 'payload'

import { forSaleUnitCents } from '@/lib/cart/rules'
import { saoPauloDayKey } from '@/lib/locale'
import { addBusinessDays, deliveryWindow } from '@/lib/shipping/deliveryDate'
import type { MelhorEnvioEnv } from '@/lib/shipping/env'
import { getShippingSettings } from '@/lib/shipping/getShippingSettings'
import { quoteMelhorEnvio, type ShippingPackageItem } from '@/lib/shipping/melhorEnvio'
import { SHIPPING_SERVICES, type ShippingServiceKey } from '@/lib/shipping/services'
import { lookupCep } from '@/lib/shipping/viaCep'

type KnownService = (typeof SHIPPING_SERVICES)[number]

/** Uma linha do carrinho na cotação: só ids e quantidade (preço e peso vêm do banco). */
export type QuoteItem = { produto: number; variacao?: number; quantidade: number }

/** Uma opção de entrega para o cliente, com o prazo já somado aos dias para postar. */
type ShippingOption = {
  servico: ShippingServiceKey
  transportadora: KnownService['carrier']
  nome: KnownService['name']
  precoCentavos: number
  prazoMin: number
  prazoMax: number
  /** Dia de chegada no calendário de São Paulo, `YYYY-MM-DD`. */
  chegaAte: string
}

type QuoteBody = {
  local: { cidade: string; uf: string } | null
  diasPostagem: number
  opcoes: ShippingOption[]
}

type QuoteResult =
  { ok: true; body: QuoteBody } | { ok: false; erro: 'itens' | 'naoEncontrado' | 'indisponivel' }

type QuoteDeps = {
  fetch: typeof fetch
  melhorEnvio: MelhorEnvioEnv
  viaCepBaseUrl: string
  /** "Agora", de onde conta o "chega até" (fixo nos testes). */
  now: Date
}

/** Os campos de envio, iguais no produto e na variação (src/fields/shippingData.ts). */
type Sized = {
  weight?: number | null
  height?: number | null
  width?: number | null
  length?: number | null
}

/** Como o público lê: rascunho nunca entra, lixeira fica de fora (padrão do `find`). */
const asThePublicReads = {
  draft: false,
  overrideAccess: false,
  pagination: false,
  depth: 0,
} as const

const publishedIn = (ids: number[]): Where => ({
  and: [{ id: { in: ids } }, { _status: { equals: 'published' } }],
})

const priceAndStock = {
  _status: true,
  deletedAt: true,
  priceInBRLEnabled: true,
  priceInBRL: true,
  inventory: true,
  weight: true,
  height: true,
  width: true,
  length: true,
} as const

const isPositive = (value: number | null | undefined): value is number =>
  typeof value === 'number' && value > 0

/**
 * Linhas vendáveis do pedido, com preço, peso e medidas do banco: só publicadas,
 * fora da lixeira, com preço vendável (`forSaleUnitCents`) e estoque para a
 * quantidade somada (linhas iguais somam). O resto fica fora calado: o carrinho
 * já trava a compra delas. Item vendável sem peso ou medidas → `'semMedidas'`
 * (o painel precisa de conserto; log com o id).
 */
async function sellableItems(
  payload: Payload,
  itens: QuoteItem[],
): Promise<ShippingPackageItem[] | 'semMedidas'> {
  const wanted = new Map<string, QuoteItem>()
  for (const item of itens) {
    const key = `${item.produto}:${item.variacao ?? ''}`
    const seen = wanted.get(key)
    wanted.set(key, { ...item, quantidade: (seen?.quantidade ?? 0) + item.quantidade })
  }
  const lines = [...wanted.values()]
  const variantIds = [...new Set(lines.flatMap(({ variacao }) => variacao ?? []))]
  const [products, variants] = await Promise.all([
    payload.find({
      collection: 'products',
      where: publishedIn([...new Set(lines.map(({ produto }) => produto))]),
      ...asThePublicReads,
      select: { ...priceAndStock, enableVariants: true },
    }),
    variantIds.length === 0
      ? { docs: [] }
      : payload.find({
          collection: 'variants',
          where: publishedIn(variantIds),
          ...asThePublicReads,
          select: { ...priceAndStock, product: true },
        }),
  ])
  const productById = new Map(products.docs.map((doc) => [doc.id, doc]))
  const variantById = new Map(variants.docs.map((doc) => [doc.id, doc]))

  const items: ShippingPackageItem[] = []
  for (const { produto, variacao, quantidade } of lines) {
    const product = productById.get(produto)
    const variant = variacao ? (variantById.get(variacao) ?? null) : null
    const unitCents = product ? forSaleUnitCents(product, { id: variacao, doc: variant }) : null
    const stocked: (Sized & { inventory?: number | null }) | undefined = variant ?? product
    if (unitCents === null || !stocked || (stocked.inventory ?? 0) < quantidade) continue
    const { weight, height, width, length } = stocked
    if (!isPositive(weight) || !isPositive(height) || !isPositive(width) || !isPositive(length)) {
      console.error(
        `Frete: ${variant ? `variação ${variacao}` : `produto ${produto}`} sem peso ou medidas`,
      )
      return 'semMedidas'
    }
    items.push({
      weightGrams: weight,
      heightCm: height,
      widthCm: width,
      lengthCm: length,
      unitCents,
      quantity: quantidade,
    })
  }
  return items
}

/**
 * Cotação do frete do carrinho (`POST /carrinho/frete`): CEP de origem, dias
 * para postar e serviços do painel "Frete"; preço, peso e medidas do banco;
 * cidade pelo ViaCEP e preço/prazo pelo Melhor Envio, em paralelo. ViaCEP fora
 * ou sem o CEP (CEP novo) = segue sem a cidade; sem o CEP e sem opção =
 * `naoEncontrado`. Opções por preço; lista vazia = "não entregamos neste CEP". O CEP (dado do cliente) nunca vai para log. `input.cep` já validado
 * (8 números).
 */
export async function quoteCart(
  payload: Payload,
  input: { cep: string; itens: QuoteItem[] },
  deps: QuoteDeps,
): Promise<QuoteResult> {
  const settings = await getShippingSettings(payload)
  if (!settings.originCep) {
    console.error('Frete: CEP de origem não configurado no painel')
    return { ok: false, erro: 'indisponivel' }
  }
  const items = await sellableItems(payload, input.itens)
  if (items === 'semMedidas') return { ok: false, erro: 'indisponivel' }
  if (items.length === 0) return { ok: false, erro: 'itens' }

  const [place, quote] = await Promise.all([
    lookupCep(input.cep, { fetch: deps.fetch, baseUrl: deps.viaCepBaseUrl }),
    quoteMelhorEnvio(
      {
        fromCep: settings.originCep,
        toCep: input.cep,
        items,
        services: settings.services,
      },
      { fetch: deps.fetch, env: deps.melhorEnvio },
    ),
  ])
  // ViaCEP sem o CEP e nenhuma opção: "CEP não encontrado" vale mais que "agora
  // não" (o cliente consegue corrigir). Com opção, é CEP novo fora da base do
  // ViaCEP: a venda segue sem a cidade.
  const notFound = !place.ok && place.reason === 'notFound'
  if (!quote.ok) return { ok: false, erro: notFound ? 'naoEncontrado' : 'indisponivel' }

  const opcoes = quote.services
    .flatMap((quoted): ShippingOption[] => {
      const known = SHIPPING_SERVICES.find(({ key }) => key === quoted.service)
      if (!known) return []
      const { minDays, maxDays } = deliveryWindow(quoted, settings.handlingDays)
      return [
        {
          servico: known.key,
          transportadora: known.carrier,
          nome: known.name,
          precoCentavos: quoted.priceCents,
          prazoMin: minDays,
          prazoMax: maxDays,
          chegaAte: saoPauloDayKey(addBusinessDays(deps.now, maxDays)),
        },
      ]
    })
    .sort((a, b) => a.precoCentavos - b.precoCentavos)
  if (notFound && opcoes.length === 0) return { ok: false, erro: 'naoEncontrado' }

  return {
    ok: true,
    body: {
      local: place.ok ? { cidade: place.city, uf: place.uf } : null,
      diasPostagem: settings.handlingDays,
      opcoes,
    },
  }
}
