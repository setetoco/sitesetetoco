import type { Payload } from 'payload'

import { asThePublicReads, publishedIn } from '@/lib/cart/publicRead'
import { forSaleUnitCents, type StockKey, stockKeyOf, totalsByStockKey } from '@/lib/cart/rules'
import { saoPauloDayKey } from '@/lib/locale'
import type { QuoteBody, QuoteItem, ShippingOption } from '@/lib/shipping/contract'
import { alarmShipping } from '@/lib/shipping/alarm'
import { addBusinessDays, deliveryWindow } from '@/lib/shipping/deliveryDate'
import type { MelhorEnvioEnv } from '@/lib/shipping/env'
import { getShippingSettings } from '@/lib/shipping/getShippingSettings'
import {
  quoteMelhorEnvio,
  type QuoteResult as MelhorEnvioResult,
  type ShippingPackageItem,
} from '@/lib/shipping/melhorEnvio'
import { SHIPPING_SERVICES, type ShippingServiceKey } from '@/lib/shipping/services'
import { lookupCep } from '@/lib/shipping/viaCep'

export type { QuoteItem }

/**
 * `unconfirmed`: os serviços do painel que o Melhor Envio devolveu com aviso de erro ou fora do
 * formato (`quoteMelhorEnvio`). Fica fora do `body`: a rota não o manda ao navegador; quem o lê
 * é o pagamento (`shippingForCharge`).
 */
type QuoteResult =
  | { ok: true; body: QuoteBody; unconfirmed: ShippingServiceKey[] }
  | { ok: false; erro: 'naoEncontrado'; unconfirmed: ShippingServiceKey[] }
  | { ok: false; erro: 'itens' }
  | { ok: false; erro: 'indisponivel' }

export type QuoteDeps = {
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

type Measured = { weight: number; height: number; width: number; length: number }

/** O item tem peso e as 3 medidas, todos acima de zero. */
const hasSize = <T extends Sized>(item: T): item is T & Measured =>
  isPositive(item.weight) &&
  isPositive(item.height) &&
  isPositive(item.width) &&
  isPositive(item.length)

/**
 * Linhas vendáveis do pedido, com preço, peso e medidas do banco: só publicadas,
 * fora da lixeira, com preço vendável (`forSaleUnitCents`) e estoque para a
 * quantidade somada por item de estoque (`stockKeyOf`, a regra do carrinho e do
 * `cartCharge`); o mesmo item em várias linhas vira um pacote só. O resto fica
 * fora calado (o carrinho já trava a compra delas), menos com `strict` (o
 * pagamento): qualquer linha fora → `'itens'`, para nunca cobrar item que o
 * frete não cotou. Item vendável sem peso ou medidas → `'semMedidas'` (o painel
 * precisa de conserto; log com o id).
 */
async function sellableItems(
  payload: Payload,
  itens: QuoteItem[],
  strict: boolean,
): Promise<ShippingPackageItem[] | 'semMedidas' | 'itens'> {
  const variantIds = [...new Set(itens.flatMap(({ variacao }) => variacao ?? []))]
  const [products, variants] = await Promise.all([
    payload.find({
      collection: 'products',
      where: publishedIn([...new Set(itens.map(({ produto }) => produto))]),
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

  // Preço de cada linha; a que não tem preço vendável não conta no estoque somado.
  const priced = itens.flatMap(({ produto, variacao, quantidade }) => {
    const product = productById.get(produto)
    const variant = variacao ? (variantById.get(variacao) ?? null) : null
    const unitCents = product ? forSaleUnitCents(product, { id: variacao, doc: variant }) : null
    const stocked: (Sized & { inventory?: number | null }) | undefined = variant ?? product
    if (unitCents === null || !stocked) return []
    const key = stockKeyOf({ product: produto, variant: variacao })
    return [{ key, stocked, unitCents, product: produto, variant: variacao, quantity: quantidade }]
  })
  if (strict && priced.length < itens.length) return 'itens'
  const wanted = totalsByStockKey(priced)

  // Uma linha por item de estoque: linhas do mesmo item têm o mesmo preço e as mesmas medidas.
  const packed = new Map<StockKey, ShippingPackageItem>()
  for (const { key, stocked, unitCents, product, variant } of priced) {
    const quantity = wanted.get(key) ?? 0
    if ((stocked.inventory ?? 0) < quantity) {
      if (strict) return 'itens'
      continue
    }
    if (packed.has(key)) continue
    if (!hasSize(stocked)) {
      // Todos os itens sem medidas do carrinho vão ao log e ao aviso, não só este: o dono os
      // conserta de uma vez.
      const told = new Set<StockKey>()
      for (const item of priced) {
        if (told.has(item.key) || hasSize(item.stocked)) continue
        told.add(item.key)
        console.error(
          `Frete: ${item.variant ? `variação ${item.variant}` : `produto ${item.product}`} sem peso ou medidas`,
        )
        await alarmShipping(payload, {
          cause: 'medidas',
          product: item.product,
          variant: item.variant,
        })
      }
      return 'semMedidas'
    }
    const { weight, height, width, length } = stocked
    packed.set(key, {
      weightGrams: weight,
      heightCm: height,
      widthCm: width,
      lengthCm: length,
      unitCents,
      quantity,
    })
  }
  return [...packed.values()]
}

/** O aviso ao dono de cada motivo do Melhor Envio fora; `null`: a queda passageira não avisa. */
const ALARM_CAUSE: Record<
  Extract<MelhorEnvioResult, { ok: false }>['reason'],
  'token' | 'limite' | null
> = { unauthorized: 'token', limited: 'limite', unavailable: null }

/**
 * Cotação do frete do carrinho (`POST /carrinho/frete`) e do pagamento
 * (`shippingForCharge`, com `strict`: toda linha precisa ser cotável): CEP de
 * origem, dias para postar e serviços do painel "Frete"; preço, peso e medidas
 * do banco; cidade (e rua e bairro, se houver) pelo ViaCEP e preço/prazo pelo
 * Melhor Envio, em paralelo. ViaCEP fora ou sem o CEP (CEP novo) = segue sem a
 * cidade; sem o CEP e sem opção na resposta do Melhor Envio = `naoEncontrado`; o
 * Melhor Envio fora (também o token recusado e o limite da conta) é sempre `indisponivel`. Opções por preço; lista
 * vazia = "não entregamos neste CEP". O CEP (dado do cliente) nunca vai para
 * log. `input.cep` já validado (8 números).
 */
export async function quoteCart(
  payload: Payload,
  input: { cep: string; itens: QuoteItem[] },
  deps: QuoteDeps,
  opts: { strict?: boolean } = {},
): Promise<QuoteResult> {
  const settings = await getShippingSettings(payload)
  if (!settings.originCep) {
    console.error('Frete: CEP de origem não configurado no painel')
    await alarmShipping(payload, { cause: 'origem' })
    return { ok: false, erro: 'indisponivel' }
  }
  const items = await sellableItems(payload, input.itens, opts.strict === true)
  if (items === 'semMedidas') return { ok: false, erro: 'indisponivel' }
  if (items === 'itens' || items.length === 0) return { ok: false, erro: 'itens' }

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
  // O Melhor Envio fora é sempre "agora não", no carrinho, na Entrega e no pagamento: sem a
  // resposta dele não dá para dizer que o CEP não existe (o ViaCEP também não acha CEP novo),
  // e o cliente tenta de novo em vez de trocar um CEP certo (decisão do dono, 03/12/2026).
  if (!quote.ok) {
    // As duas causas que pedem o dono avisam; a queda passageira, não. Motivo novo reprova o `tsc`.
    const cause = ALARM_CAUSE[quote.reason]
    if (cause) await alarmShipping(payload, { cause })
    return { ok: false, erro: 'indisponivel' }
  }
  // Ele respondeu: o ViaCEP sem o CEP e nenhuma opção é "CEP não encontrado" (o cliente
  // consegue corrigir). Com opção, é CEP novo fora da base do ViaCEP: a venda segue sem a
  // cidade.
  const notFound = !place.ok && place.reason === 'notFound'

  const opcoes = quote.services
    .map((quoted): ShippingOption => {
      // A chave do serviço cotado saiu desta lista (`toQuoted`): a linha sempre existe.
      const known = SHIPPING_SERVICES.find(({ key }) => key === quoted.service)!
      const { minDays, maxDays } = deliveryWindow(quoted, settings.handlingDays)
      return {
        servico: known.key,
        transportadora: known.carrier,
        nome: known.name,
        precoCentavos: quoted.priceCents,
        prazoMin: minDays,
        prazoMax: maxDays,
        chegaAte: saoPauloDayKey(addBusinessDays(deps.now, maxDays)),
      }
    })
    .sort((a, b) => a.precoCentavos - b.precoCentavos)
  if (notFound && opcoes.length === 0) {
    return { ok: false, erro: 'naoEncontrado', unconfirmed: quote.unconfirmed }
  }

  return {
    ok: true,
    unconfirmed: quote.unconfirmed,
    body: {
      local: place.ok
        ? {
            cidade: place.city,
            uf: place.uf,
            ...(place.street ? { rua: place.street } : {}),
            ...(place.district ? { bairro: place.district } : {}),
          }
        : null,
      diasPostagem: settings.handlingDays,
      opcoes,
    },
  }
}
