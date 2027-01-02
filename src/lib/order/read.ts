import type { Payload, Where } from 'payload'

import {
  orderAmountsOf,
  orderDeliveryOf,
  paidTotalOf,
  type OrderDelivery,
} from '@/lib/order/amounts'
import { orderRefOf, parseOrderRef } from '@/lib/order/ref'
import { orderSituation, type Situation, type SituationKey } from '@/lib/order/situation'
import { idOf } from '@/lib/product/stock'
import type { IconName } from '@/components/ui/icon'
import { photoOf, variantDetails } from '@/lib/cart/lines'
import { categoryIcon } from '@/lib/categoryIcons'
import type { StoreImageData } from '@/lib/imageUsages'
import { productHref } from '@/lib/product/href'
import { cleanError, safeErrorFields } from '@/lib/safeErrorFields'
import type { Order, Product, Variant } from '@/payload-types'

/**
 * Leitura dos pedidos da cliente (parte 5 do checkout, passo 6): a única porta para Meus
 * pedidos e a tela do pedido (a desistência grava por `requestWithdrawal`, com o mesmo filtro).
 * Só no servidor. Lê com `overrideAccess`, mas sempre com o filtro pela conta, e só os campos
 * que a tela usa; devolve o dado pronto, com a situação já resolvida (`orderSituation`), nunca as
 * marcas internas, o CPF, o telefone, o e-mail, a chave antiga nem o id do banco. Pedido de outra conta = `null`, o mesmo de um que não existe (a tela
 * dá o mesmo 404). Erro do banco sobe: a tela mostra erro, nunca "sem pedidos" nem 404 (P-1142,
 * P-1315).
 */

export const ORDERS_PER_PAGE = 10

/** O cartão do pedido em Meus pedidos. */
export type MyOrderCard = {
  /** O código do pedido (`orderRefOf`): o que a cliente vê e o endereço da tela do pedido. */
  ref: string
  createdAt: string
  /** O total pago, com os juros do parcelamento, se houve (`paidTotalOf`, a regra da tela do pedido). */
  totalCents: number | null
  /** Quantas unidades a compra levou (a soma das quantidades). */
  itemCount: number
  /** O 1º item gravado, com a foto do produto de agora (`orderItemsOf`); pedido sem itens, `null`. */
  firstItem: Pick<MyOrderItem, 'title' | 'photo' | 'categoryIcon'> | null
  /** Quantas linhas (produtos ou variações) a compra tem além da 1ª. */
  otherLines: number
  situation: { key: SituationKey; label: string }
}

export type MyOrderPage = {
  pedidos: MyOrderCard[]
  page: number
  totalPages: number
  total: number
}

/** Uma linha do pedido como foi gravada na compra. Pedido antigo pode não ter tudo. */
export type MyOrderItem = {
  title: string | null
  variante: string | null
  quantity: number
  /** Preço de tabela na compra (o desconto do Pix fica na sua linha, em `valores`). */
  unitCents: number | null
  lineCents: number | null
  /**
   * A página do produto de agora, com a `?variacao` da variação comprada (P-1310); `null` com o
   * produto apagado, na lixeira ou fora do ar (a linha mostra o nome gravado).
   */
  href: string | null
  /** A foto da variação no produto de agora (`photoOf`, a mesma do carrinho); `null` sem produto ou sem foto. */
  photo: StoreImageData | null
  /** O desenho da 1ª categoria do produto, para o substituto da foto. */
  categoryIcon: IconName | null
}

export type MyOrder = {
  ref: string
  createdAt: string
  situation: Situation
  /** A desistência pedida pela loja: a data e a hora gravadas pelo servidor; `null` sem ela. */
  desistencia: { em: string } | null
  itens: MyOrderItem[]
  /** Subtotal, frete, desconto do Pix e total, pela regra da Confirmação; `null` sem o retrato completo. */
  valores: {
    itensCents: number
    freteCents: number
    descontoCents: number
    totalCents: number
  } | null
  /** O valor do pedido (sem os juros do cartão, se houve: esses estão em `pagamento.pagoCents`). */
  totalCents: number | null
  /**
   * O endereço gravado na compra, campo a campo (um campo novo do endereço não vem sozinho), sem
   * o CPF nem o telefone (que ficam no contato). `recipient`: quem recebe; sem ele gravado, quem
   * comprou (a tela sempre diz para quem é).
   */
  entrega: {
    postalCode: string | null
    street: string
    number: string | null
    complement: string | null
    district: string | null
    city: string
    state: string | null
    recipient: string | null
    reference: string | null
  } | null
  frete: { servico: 'pac' | 'sedex' | null; prazo: OrderDelivery | null }
  /** Da tentativa paga deste pedido: a forma, as parcelas e o total pago (com juros, se houve). */
  pagamento: { forma: 'pix' | 'card' | null; parcelas: number | null; pagoCents: number | null }
}

/** O que a situação lê (as marcas): sai daqui só como a situação pronta. */
const SITUATION_FIELDS = {
  status: true,
  stockIssue: true,
  paymentIssue: true,
  withdrawalRequestedAt: true,
  fraudAlertAt: true,
  fraudReleasedAt: true,
} as const

const mine = (userId: number, more: Where[] = []): Where => ({
  and: [{ customer: { equals: userId } }, ...more],
})

const LIST_FAILED = 'Meus pedidos: falha ao ler os pedidos da conta'
const ORDER_FAILED = 'Meus pedidos: falha ao ler o pedido'

/**
 * Erro do banco sobe limpo (`cleanError`): a mensagem dele repete os parâmetros da consulta e não
 * vai ao log do Next nem à tela de erro; ficam o nome e o código (P-1315).
 */
async function readOrFail<T>(msg: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  } catch (error) {
    throw cleanError(msg, error)
  }
}

const validPage = (page: number) => (Number.isSafeInteger(page) && page >= 1 ? page : 1)

/**
 * Os pedidos da conta, do mais novo para o mais antigo, `perPage` por página (`ORDERS_PER_PAGE`;
 * a Minha conta pede só os que mostra).
 */
export async function listMyOrders(
  payload: Payload,
  userId: number,
  page = 1,
  perPage = ORDERS_PER_PAGE,
): Promise<MyOrderPage> {
  return readOrFail(LIST_FAILED, () => listOrders(payload, userId, page, perPage))
}

async function listOrders(
  payload: Payload,
  userId: number,
  page: number,
  perPage: number,
): Promise<MyOrderPage> {
  const result = await payload.find({
    collection: 'orders',
    overrideAccess: true,
    depth: 0,
    where: mine(userId),
    // O id desempata dois pedidos do mesmo instante: a página não repete nem pula um.
    sort: ['-createdAt', '-id'],
    limit: perPage,
    page: validPage(page),
    select: {
      code: true,
      createdAt: true,
      amount: true,
      items: ORDER_ITEM_FIELDS,
      transactions: true,
      ...SITUATION_FIELDS,
    },
  })
  // O 1º item de cada pedido da página, numa leitura só dos produtos.
  const firstRows = result.docs.flatMap((order) => {
    const row = order.items?.[0]
    return row ? [{ id: order.id, row }] : []
  })
  const [paid, firsts] = await Promise.all([
    paidAmountsOf(payload, result.docs),
    firstItemsOf(
      payload,
      firstRows.map(({ row }) => row),
    ),
  ])
  const firstById = new Map(
    firstRows.map(({ id, row }, index) => [
      id,
      firsts?.[index] ?? { title: row.title?.trim() || null, photo: null, categoryIcon: null },
    ]),
  )
  return {
    pedidos: result.docs.map((order) => {
      const { key, label } = orderSituation(order)
      const items = order.items ?? []
      const item = firstById.get(order.id)
      return {
        ref: orderRefOf(order),
        createdAt: order.createdAt,
        totalCents: paidTotalOf(order.amount ?? null, paid.get(order.id) ?? null).totalCents,
        itemCount: items.reduce((sum, row) => sum + row.quantity, 0),
        firstItem: item
          ? { title: item.title, photo: item.photo, categoryIcon: item.categoryIcon }
          : null,
        otherLines: Math.max(0, items.length - 1),
        situation: { key, label },
      }
    }),
    page: result.page ?? 1,
    totalPages: Math.max(1, result.totalPages),
    total: result.totalDocs,
  }
}

/**
 * O 1º item de cada cartão, com a foto. A miniatura é decorativa: se a leitura dos produtos falha,
 * `null`, e os cartões seguem com o nome gravado (a lista não vira tela de erro por ela).
 */
async function firstItemsOf(payload: Payload, rows: OrderItemRow[]): Promise<MyOrderItem[] | null> {
  try {
    return await orderItemsOf(payload, rows)
  } catch (error) {
    payload.logger.error({
      msg: 'Meus pedidos: falha ao ler os produtos das miniaturas, cartões sem a foto',
      ...safeErrorFields(error),
    })
    return null
  }
}

/**
 * O total pago da tentativa de cada pedido da página, numa leitura só, conferido como em
 * `paymentOf`: a tentativa tem de apontar o pedido. Sem a tentativa ou sem o total, fora do mapa.
 */
async function paidAmountsOf(
  payload: Payload,
  orders: Pick<Order, 'id' | 'transactions'>[],
): Promise<Map<number, number>> {
  // A tentativa paga de cada pedido (a 1ª: cada pedido nasce de uma só) → o pedido.
  const orderOfTx = new Map<number, number>()
  for (const order of orders) {
    const txID = idOf(order.transactions?.[0])
    if (txID !== undefined) orderOfTx.set(txID, order.id)
  }
  const paid = new Map<number, number>()
  if (orderOfTx.size === 0) return paid
  const { docs } = await payload.find({
    collection: 'transactions',
    where: { id: { in: [...orderOfTx.keys()] } },
    overrideAccess: true,
    depth: 0,
    limit: orderOfTx.size,
    pagination: false,
    select: { order: true, mercadopago: { paidAmount: true } },
  })
  for (const tx of docs) {
    const orderID = orderOfTx.get(tx.id)
    const cents = tx.mercadopago?.paidAmount
    if (orderID !== undefined && idOf(tx.order) === orderID && cents != null) {
      paid.set(orderID, cents)
    }
  }
  return paid
}

/**
 * O pedido da conta pelo endereço da tela (`ref`): o código ou, só para pedido sem código, o id.
 * Endereço torto, pedido que não existe ou de outra conta: `null`.
 */
export async function getMyOrder(
  payload: Payload,
  userId: number,
  ref: string,
): Promise<MyOrder | null> {
  return readOrFail(ORDER_FAILED, () => readOrder(payload, userId, ref))
}

async function readOrder(payload: Payload, userId: number, ref: string): Promise<MyOrder | null> {
  const parsed = parseOrderRef(ref)
  if (!parsed) return null
  const {
    docs: [order],
  } = await payload.find({
    collection: 'orders',
    overrideAccess: true,
    depth: 0,
    limit: 1,
    pagination: false,
    where: mine(
      userId,
      'code' in parsed
        ? [{ code: { equals: parsed.code } }]
        : // Pedido com código só abre pelo código: o id do banco não é endereço da cliente.
          [{ id: { equals: parsed.id } }, { code: { exists: false } }],
    ),
    select: {
      code: true,
      createdAt: true,
      amount: true,
      items: true,
      delivery: true,
      contact: { name: true },
      shipping: true,
      transactions: true,
      ...SITUATION_FIELDS,
    },
  })
  if (!order) return null

  const amounts = orderAmountsOf(order)
  const [itens, pagamento] = await Promise.all([
    orderItemsOf(payload, order.items ?? []),
    paymentOf(payload, order),
  ])
  return {
    ref: orderRefOf(order),
    createdAt: order.createdAt,
    situation: orderSituation(order),
    desistencia: order.withdrawalRequestedAt ? { em: order.withdrawalRequestedAt } : null,
    itens,
    valores: amounts.ok
      ? {
          itensCents: amounts.value.itensCents,
          freteCents: amounts.value.freteCents,
          descontoCents: amounts.value.descontoCents,
          totalCents: amounts.value.totalCents,
        }
      : null,
    totalCents: order.amount ?? null,
    entrega: deliveryOf(order.delivery, order.contact?.name),
    frete: { servico: order.shipping?.service ?? null, prazo: orderDeliveryOf(order) },
    pagamento,
  }
}

/** O retrato gravado de cada linha do pedido que as telas leem (`orderItemsOf`): o `select` dele. */
export const ORDER_ITEM_FIELDS = {
  product: true,
  variant: true,
  title: true,
  variantTitle: true,
  quantity: true,
  unitPrice: true,
} as const

/** Uma linha gravada do pedido, como `ORDER_ITEM_FIELDS` a lê (o resto da linha não sai daqui). */
export type OrderItemRow = Pick<NonNullable<Order['items']>[number], keyof typeof ORDER_ITEM_FIELDS>

/**
 * As linhas do pedido pelo retrato gravado (nome, variação, preço), com o link e a foto do produto
 * de agora: só o que a vitrine mostra (publicado, fora da lixeira), lido como visitante. Na ordem
 * das linhas recebidas. A mesma regra na tela do pedido, no cartão de Meus pedidos e no resumo da
 * Confirmação (`summaryOf`, em src/lib/checkout/status.ts).
 */
export async function orderItemsOf(payload: Payload, rows: OrderItemRow[]): Promise<MyOrderItem[]> {
  const productIds = [...new Set(rows.flatMap((row) => idOf(row.product) ?? []))]
  const variantIds = [...new Set(rows.flatMap((row) => idOf(row.variant) ?? []))]
  const [products, variants] = await Promise.all([
    productIds.length
      ? payload.find({
          collection: 'products',
          where: { id: { in: productIds } },
          overrideAccess: false,
          depth: 1,
          limit: productIds.length,
          pagination: false,
          select: { slug: true, gallery: true, variantTypes: true, categories: true },
        })
      : null,
    variantIds.length
      ? payload.find({
          collection: 'variants',
          where: { id: { in: variantIds } },
          overrideAccess: false,
          depth: 1,
          limit: variantIds.length,
          pagination: false,
          select: { options: true },
        })
      : null,
  ])
  const productById = new Map((products?.docs ?? []).map((p) => [p.id, p as Product]))
  const variantById = new Map((variants?.docs ?? []).map((v) => [v.id, v as Variant]))

  return rows.map((row) => {
    const product = productById.get(idOf(row.product) ?? -1)
    const variantId = idOf(row.variant)
    const variant = variantId === undefined ? null : (variantById.get(variantId) ?? null)
    const details = product && variant ? variantDetails(product, variant) : null
    const category = product?.categories?.[0]
    return {
      title: row.title?.trim() || null,
      variante: row.variantTitle?.trim() || null,
      quantity: row.quantity,
      unitCents: row.unitPrice ?? null,
      lineCents: row.unitPrice == null ? null : row.unitPrice * row.quantity,
      href: product?.slug ? productHref(product.slug, details?.value) : null,
      photo: product ? photoOf(product, variant) : null,
      categoryIcon: category && typeof category === 'object' ? categoryIcon(category.icon) : null,
    }
  })
}

/**
 * O endereço gravado, com quem recebe (ou quem comprou, se a Entrega não disse outro); sem rua nem
 * cidade (pedido anterior ao checkout), `null`.
 */
function deliveryOf(
  delivery: Order['delivery'],
  buyerName: string | null | undefined,
): MyOrder['entrega'] {
  if (!delivery?.street || !delivery.city) return null
  return {
    postalCode: delivery.postalCode ?? null,
    street: delivery.street,
    number: delivery.number ?? null,
    complement: delivery.complement ?? null,
    district: delivery.district ?? null,
    city: delivery.city,
    state: delivery.state ?? null,
    recipient: delivery.recipient?.trim() || buyerName?.trim() || null,
    reference: delivery.reference ?? null,
  }
}

const NO_PAYMENT: MyOrder['pagamento'] = { forma: null, parcelas: null, pagoCents: null }

/**
 * A tentativa paga do pedido (cada pedido nasce de uma só: `approve` em settle.ts), conferida:
 * ela tem de apontar este pedido. Só a forma (Pix ou cartão, nunca a bandeira), as parcelas e o
 * total pago.
 */
async function paymentOf(
  payload: Payload,
  order: Pick<Order, 'id' | 'transactions'>,
): Promise<MyOrder['pagamento']> {
  const txID = idOf(order.transactions?.[0])
  if (txID === undefined) return NO_PAYMENT
  const tx = await payload.findByID({
    collection: 'transactions',
    id: txID,
    overrideAccess: true,
    depth: 0,
    disableErrors: true,
    select: {
      order: true,
      mercadopago: { paymentMethodId: true, installments: true, paidAmount: true },
    },
  })
  if (!tx || idOf(tx.order) !== order.id) return NO_PAYMENT
  const method = tx.mercadopago?.paymentMethodId
  const forma = method ? (method === 'pix' ? 'pix' : 'card') : null
  return {
    forma,
    parcelas: forma === 'card' ? (tx.mercadopago?.installments ?? null) : null,
    pagoCents: tx.mercadopago?.paidAmount ?? null,
  }
}
