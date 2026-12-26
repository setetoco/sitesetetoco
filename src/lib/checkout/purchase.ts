import type { Payload, PayloadRequest } from 'payload'

import { DISPUTE_DETAILS, DOUBLE_PAYMENT, isMoneyIssue, REFUNDED_DETAIL } from '@/lib/orderIssue'
import { idOf } from '@/lib/product/stock'
import type { Cart, Transaction } from '@/payload-types'

/**
 * A referência da tentativa que comprou o carrinho: a 1ª paga (`succeeded`) que não é pagamento em
 * dobro (no empate, o menor id); sem ela, `null`. O `purchasedAt` e a tentativa paga são gravados
 * juntos (`settlePayment`, uma transação de banco), e só uma tentativa compra o carrinho (D-0049).
 * A Confirmação que vale para a tela do carrinho já comprado (o "Conferir" e o pagamento anterior).
 */
export async function purchaseReference(payload: Payload, cartID: number): Promise<string | null> {
  const { docs } = await payload.find({
    collection: 'transactions',
    depth: 0,
    limit: 1,
    pagination: false,
    select: { mercadopago: true },
    sort: ['createdAt', 'id'],
    where: {
      and: [
        { cart: { equals: cartID } },
        { status: { equals: 'succeeded' } },
        // No adaptador do Postgres, o `not_equals` inclui o vazio (o pedido sem problema).
        { 'order.stockIssue': { not_equals: DOUBLE_PAYMENT } },
      ],
    },
  })
  return docs[0]?.mercadopago?.reference ?? null
}

/**
 * O carrinho já foi comprado (`purchasedAt`, gravado junto com a tentativa paga, D-0049), ou nem
 * existe mais. Lido do banco agora; com `req`, dentro da transação dele. O erro do banco sobe.
 */
export async function cartPurchased(
  payload: Payload,
  cartID: number,
  req?: PayloadRequest,
): Promise<boolean> {
  const cart = await payload.db.findOne<Cart>({
    collection: 'carts',
    where: { id: { equals: cartID } },
    ...(req ? { req } : {}),
  })
  return !cart || Boolean(cart.purchasedAt)
}

/**
 * A tentativa com dinheiro recebido e sem pedido (aprovada depois de encerrada, já com
 * estorno parcial, ou com valor diferente): enquanto ela existir, o carrinho não aceita cobrança
 * nova. O campo "Pedido" preenchido no painel não muda isso (D-0099).
 */
export const isUnsettledMoney = (tx: Pick<Transaction, 'status' | 'paymentIssue'>): boolean =>
  isMoneyIssue(tx.paymentIssue) && tx.status !== 'succeeded'

/**
 * A tentativa ainda não paga cujo campo "Pedido" o dono preencheu no painel: a loja só a liga ao pedido
 * quando lê a aprovação no MP e a cliente e o valor conferem (`settlePayment`).
 */
export const hasFilledOrder = (tx: Pick<Transaction, 'status' | 'order'>): boolean =>
  tx.status !== 'succeeded' && tx.status !== 'processing' && idOf(tx.order) !== undefined

/**
 * A tentativa que só deixa cobrar de novo depois de lida no MP, em qualquer idade: a com dinheiro sem
 * pedido, e a encerrada com o "Pedido" preenchido (o dono pode tê-lo posto porque viu o pagamento lá).
 */
export const mustBeReleased = (
  tx: Pick<Transaction, 'status' | 'order' | 'paymentIssue'>,
): boolean => isUnsettledMoney(tx) || (hasFilledOrder(tx) && tx.status !== 'pending')

/**
 * A tentativa com marca de dinheiro cujo dinheiro já não está com a loja, pela última leitura
 * gravada: reembolsada inteira, ou contestada pela cliente. A contestada nunca fica `pending`
 * (quem lê a contestação a fecha): numa pendente, o `in_process` é do Pix sendo gerado. Se o MP volta
 * a aprovar, o detalhe gravado muda e ela barra de novo (`markAttempt`). É só o que a tela e o painel
 * sabem; quem cobra lê todos os pagamentos da tentativa no MP (`allGaveBack`).
 */
export const isReleasedMoney = (tx: Pick<Transaction, 'status' | 'mercadopago'>): boolean => {
  const detail = tx.mercadopago?.statusDetail ?? ''
  return detail === REFUNDED_DETAIL || (tx.status !== 'pending' && DISPUTE_DETAILS.includes(detail))
}

/**
 * O carrinho tem dinheiro recebido sem pedido, ainda com a loja (`isReleasedMoney`): a tela não mostra
 * outro QR dele. Só lê o banco (a tela pergunta a cada 5 s); quem cobra lê o Mercado Pago
 * (`settlePreviousAttempts`). `except`: a tentativa que a tela já acompanha.
 */
export async function moneyOnHold(
  payload: Payload,
  cartID: number,
  except: number,
): Promise<boolean> {
  const { docs } = await payload.find({
    collection: 'transactions',
    depth: 0,
    pagination: false,
    select: { paymentIssue: true, mercadopago: true, status: true },
    where: {
      and: [
        { cart: { equals: cartID } },
        { id: { not_equals: except } },
        { paymentIssue: { exists: true } },
      ],
    },
    overrideAccess: true,
  })
  return docs.some((tx) => isUnsettledMoney(tx) && !isReleasedMoney(tx))
}
