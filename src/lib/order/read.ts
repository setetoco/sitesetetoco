import type { Payload, Where } from 'payload'

import { orderAmountsOf, orderDeliveryOf, type OrderDelivery } from '@/lib/order/amounts'
import { orderRefOf, parseOrderRef } from '@/lib/order/ref'
import { orderSituation, type Situation, type SituationKey } from '@/lib/order/situation'
import { idOf } from '@/lib/product/stock'
import type { Order } from '@/payload-types'

/**
 * Leitura dos pedidos da cliente (parte 5 do checkout, passo 6): a única porta para Meus
 * pedidos, a tela do pedido e a desistência. Só no servidor. Lê com `overrideAccess`, mas sempre
 * com o filtro pela conta, e só os campos que a tela usa; devolve o dado pronto, com a situação
 * já resolvida (`orderSituation`), nunca as marcas internas, o CPF, o telefone, o e-mail, a chave
 * antiga nem o id do banco. Pedido de outra conta = `null`, o mesmo de um que não existe (a tela
 * dá o mesmo 404). Erro do banco sobe: a tela mostra erro, nunca "sem pedidos" nem 404 (P-1303,
 * P-1315).
 */

export const ORDERS_PER_PAGE = 10

/** O cartão do pedido em Meus pedidos. */
export type MyOrderCard = {
  /** O código do pedido (`orderRefOf`): o que a cliente vê e o endereço da tela do pedido. */
  ref: string
  createdAt: string
  totalCents: number | null
  /** Quantas unidades a compra levou (a soma das quantidades). */
  itemCount: number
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
  /** Para o link e a foto do produto de agora (passo 8); `null` com o produto apagado. */
  productId: number | null
  variantId: number | null
}

type Delivery = NonNullable<Order['delivery']>

export type MyOrder = {
  ref: string
  createdAt: string
  situation: Situation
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
  /** O endereço gravado na compra, sem o CPF nem o telefone (que ficam no contato). */
  entrega:
    | {
        [K in keyof Omit<Delivery, 'id'>]-?: Exclude<Delivery[K], undefined>
      }
    | null
  frete: { servico: 'pac' | 'sedex' | null; prazo: OrderDelivery | null }
  /** Da tentativa paga deste pedido: a forma, as parcelas e o total pago (com juros, se houve). */
  pagamento: { forma: 'pix' | 'card' | null; parcelas: number | null; pagoCents: number | null }
}

/** O que a situação lê (as marcas): sai daqui só como a situação pronta. */
const SITUATION_FIELDS = { status: true, stockIssue: true, paymentIssue: true } as const

const mine = (userId: number, more: Where[] = []): Where => ({
  and: [{ customer: { equals: userId } }, ...more],
})

const validPage = (page: number) => (Number.isSafeInteger(page) && page >= 1 ? page : 1)

/** Os pedidos da conta, do mais novo para o mais antigo, `ORDERS_PER_PAGE` por página. */
export async function listMyOrders(
  payload: Payload,
  userId: number,
  page = 1,
): Promise<MyOrderPage> {
  const result = await payload.find({
    collection: 'orders',
    overrideAccess: true,
    depth: 0,
    where: mine(userId),
    // O id desempata dois pedidos do mesmo instante: a página não repete nem pula um.
    sort: ['-createdAt', '-id'],
    limit: ORDERS_PER_PAGE,
    page: validPage(page),
    select: {
      code: true,
      createdAt: true,
      amount: true,
      items: { quantity: true },
      ...SITUATION_FIELDS,
    },
  })
  return {
    pedidos: result.docs.map((order) => {
      const { key, label } = orderSituation(order)
      return {
        ref: orderRefOf(order),
        createdAt: order.createdAt,
        totalCents: order.amount ?? null,
        itemCount: (order.items ?? []).reduce((sum, item) => sum + item.quantity, 0),
        situation: { key, label },
      }
    }),
    page: result.page ?? 1,
    totalPages: Math.max(1, result.totalPages),
    total: result.totalDocs,
  }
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
      shipping: true,
      transactions: true,
      ...SITUATION_FIELDS,
    },
  })
  if (!order) return null

  const amounts = orderAmountsOf(order)
  return {
    ref: orderRefOf(order),
    createdAt: order.createdAt,
    situation: orderSituation(order),
    itens: (order.items ?? []).map((item) => ({
      title: item.title?.trim() || null,
      variante: item.variantTitle?.trim() || null,
      quantity: item.quantity,
      unitCents: item.unitPrice ?? null,
      lineCents: item.unitPrice == null ? null : item.unitPrice * item.quantity,
      productId: idOf(item.product) ?? null,
      variantId: idOf(item.variant) ?? null,
    })),
    valores: amounts.ok
      ? {
          itensCents: amounts.value.itensCents,
          freteCents: amounts.value.freteCents,
          descontoCents: amounts.value.descontoCents,
          totalCents: amounts.value.totalCents,
        }
      : null,
    totalCents: order.amount ?? null,
    entrega: deliveryOf(order.delivery),
    frete: { servico: order.shipping?.service ?? null, prazo: orderDeliveryOf(order) },
    pagamento: await paymentOf(payload, order),
  }
}

/** O endereço gravado; sem rua nem cidade (pedido anterior ao checkout), `null`. */
function deliveryOf(delivery: Order['delivery']): MyOrder['entrega'] {
  if (!delivery?.street || !delivery.city) return null
  return {
    postalCode: delivery.postalCode ?? null,
    street: delivery.street,
    number: delivery.number ?? null,
    complement: delivery.complement ?? null,
    district: delivery.district ?? null,
    city: delivery.city,
    state: delivery.state ?? null,
    recipient: delivery.recipient ?? null,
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
    select: { order: true, mercadopago: true },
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
