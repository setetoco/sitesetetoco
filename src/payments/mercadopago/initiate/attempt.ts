import {
  commitTransaction,
  initTransaction,
  killTransaction,
  type PayloadRequest,
  type RequiredDataFromCollectionSlug,
} from 'payload'

import { checkRole } from '@/access/utilities'
import { lockCart } from '@/collections/Carts/lockCart'
import { unitsByItem } from '@/lib/cart/itemUnits'
import { ATTEMPT_CUTOFF_MS } from '@/lib/checkout/deadline'
import { cartOfUser } from '@/lib/checkout/ownedCart'
import { isReleasedMoney, isUnsettledMoney, mustBeReleased } from '@/lib/checkout/purchase'
import { idOf } from '@/lib/product/stock'
import type { Cart, Transaction, User } from '@/payload-types'

import { PaymentError, PURCHASED } from '../amount'
import {
  attemptsOf,
  confirming,
  inProgress,
  isCard,
  purchasedOrChanged,
  type SettledAttempts,
  unconfirmedPrevious,
} from './previousAttempts'

/** Compra só com conta (D-0036): sem login. Texto da D-0051, no "Entrar ou cadastrar" do topo. */
export const LOGIN = 'Entre ou cadastre-se para finalizar a compra.'
/**
 * Carrinho de outra pessoa ou de convidado, ou conta sem o papel de cliente (D-0051). Atualizar
 * a página abre o carrinho da conta (o de convidado já foi juntado a ele no login).
 */
const NOT_YOURS = 'Este carrinho não é o da sua conta. Atualize a página para continuar.'

/** O carrinho tem exatamente o que vai ser cobrado (mesmos itens, mesmas quantidades). */
const sameItems = (
  a: readonly { product?: unknown; variant?: unknown; quantity: number }[],
  b: readonly { product?: unknown; variant?: unknown; quantity: number }[],
) => {
  const [x, y] = [unitsByItem(a), unitsByItem(b)]
  return x.size === y.size && [...x].every(([key, units]) => y.get(key) === units)
}

/** O prazo do servidor para criar a tentativa passou (`ATTEMPT_CUTOFF_MS`): nada é cobrado. */
const LATE = 'Não foi possível iniciar o pagamento. Tente de novo.'

/**
 * Compra só com conta (D-0036, R1): quem paga é a cliente logada (papel `customer`), e o
 * carrinho é o da conta dela. Sem login ou com o e-mail por confirmar → 401 `login`; conta sem o papel de cliente (o admin)
 * ou carrinho de outra pessoa ou de convidado (o plugin acha o de convidado pelo segredo) → 403
 * `conta`. Antes do anti-robô, do frete e do Mercado Pago. Devolve a cliente.
 */
export async function buyerOf(req: PayloadRequest, cartID: number | string): Promise<User> {
  const user = req.user as User | null | undefined
  // A conta com o e-mail por confirmar não entra (D-0047); se uma sessão escapasse, nem paga.
  if (!user || user.emailUnconfirmed) throw new PaymentError(LOGIN, 401, { code: 'login' })
  if (!checkRole(['customer'], user)) throw new PaymentError(NOT_YOURS, 403, { code: 'conta' })
  if (!(await cartOfUser(req.payload, user.id, cartID, req)))
    throw new PaymentError(NOT_YOURS, 403, { code: 'conta' })
  return user
}

/**
 * Cria a transação da tentativa com o carrinho travado (`lockCart`, até o commit):
 * duas tentativas do mesmo carrinho ao mesmo tempo passam uma por vez, e a 2ª vê
 * a 1ª. Recusa se o carrinho já foi comprado (o webhook pode ter aprovado outra
 * tentativa agora há pouco; D-0049: comprado é só o `purchasedAt`), se ele mudou desde
 * a cobrança calculada (`purchasedOrChanged`), se passou o prazo do pedido
 * (`ATTEMPT_CUTOFF_MS`: a tela pode ter desistido) ou se há tentativa em andamento:
 * sendo liquidada ou cartão enviado ao MP (em análise, ou ainda sem resposta
 * gravada) → 409 "sendo confirmado"; Pix sem resposta do MP (a tentativa pendente é a
 * marca de "em andamento") → 409 "em andamento". Pix com QR mostrado que o
 * `settlePreviousAttempts` já olhou (vencido que o MP não cancelou) não impede; um que ele
 * não viu (outra aba o criou depois da leitura) ainda pode ser pago → 409 "em andamento":
 * nunca dois Pix pagáveis. Dinheiro recebido sem pedido que o MP não confirmou fora da loja
 * (`releasedOf`) → 503.
 */
export async function createAttempt(
  req: PayloadRequest,
  cartID: number | string,
  { settled, released }: SettledAttempts,
  receivedAt: number,
  data: RequiredDataFromCollectionSlug<'transactions'>,
): Promise<Transaction> {
  const { payload } = req
  const shouldCommit = await initTransaction(req)
  try {
    const current = await lockCart(req, cartID)
    if (!current) throw new PaymentError(PURCHASED, 409)
    // O dono conferido em `buyerOf` segue o mesmo com a linha travada.
    const owner = idOf(current.customer)
    if (owner === undefined || owner !== idOf(data.customer)) {
      throw new PaymentError(NOT_YOURS, 403, { code: 'conta' })
    }
    // Com a linha travada, o carrinho ainda é o que vai ser cobrado (outra aba pode tê-lo
    // mudado depois da conta)? Lido de novo: o da trava pode vir sem os itens.
    const items = (
      await payload.db.findOne<Cart>({
        collection: 'carts',
        where: { id: { equals: cartID } },
        req,
      })
    )?.items
    if (!sameItems(items ?? [], data.items ?? [])) {
      throw await purchasedOrChanged(req, cartID)
    }
    const all = await attemptsOf(req, cartID, [
      'pending',
      'processing',
      'succeeded',
      'failed',
      'cancelled',
      'expired',
      'refunded',
    ])
    // Defesa: a tentativa paga e o `purchasedAt` são gravados juntos (`settlePayment`); paga com
    // o carrinho aberto seria um estado quebrado, e na dúvida não se cobra de novo.
    if (all.some((tx) => tx.status === 'succeeded')) throw new PaymentError(PURCHASED, 409)
    // Dinheiro recebido sem pedido, também o que o aviso do MP marcou, ou voltou a aprovar, depois da
    // conferência: a liberada lá tem de seguir liberada no banco. A encerrada sem marca cujo "Pedido" o
    // dono preencheu depois dela também barra: ninguém a leu no MP.
    const held = (tx: Transaction) =>
      isUnsettledMoney(tx)
        ? !(released.has(tx.id) && isReleasedMoney(tx))
        : mustBeReleased(tx) && !released.has(tx.id) && !settled.has(tx.id)
    if (all.some(held)) throw unconfirmedPrevious()
    const open = all.filter((tx) => tx.status === 'processing' || tx.status === 'pending')
    // A recusa aponta para a tentativa que a causou.
    const confirmingTx = open.find((tx) => tx.status === 'processing' || isCard(tx))
    if (confirmingTx) throw confirming(confirmingTx.mercadopago?.reference)
    const ongoingTx = open.find((tx) => !tx.mercadopago?.paymentId || !settled.has(tx.id))
    if (ongoingTx) throw inProgress(ongoingTx.mercadopago?.reference)
    if (Date.now() - receivedAt > ATTEMPT_CUTOFF_MS) throw new PaymentError(LATE, 503)

    const transaction = await payload.create({ collection: 'transactions', data, req })
    if (shouldCommit) await commitTransaction(req)
    return transaction
  } catch (error) {
    if (shouldCommit) await killTransaction(req)
    throw error
  }
}
