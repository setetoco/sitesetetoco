import { type PostgresAdapter, sql } from '@payloadcms/db-postgres'
import { createLocalReq, type Payload, type PayloadRequest } from 'payload'

import { lockCart } from '@/collections/Carts/lockCart'
import { idOf } from '@/lib/product/stock'
import { isComplete, readOptions } from '@/lib/product/variantLabel'
import type { Cart, Transaction, User } from '@/payload-types'

import { itemKey } from './itemUnits'
import {
  forSaleUnitCents,
  isValidQuantity,
  MAX_STOCK_IDS,
  type StockKey,
  stockKeyOf,
} from './rules'

/** Textos para a cliente da junção do carrinho. */
export const CART_MESSAGES = {
  notFound:
    'Não encontramos os itens escolhidos antes de entrar. O carrinho da sua conta continua como está.',
  refused:
    'Já há um pagamento registrado para estes itens, e eles não foram para o carrinho da sua conta.',
} as const

/**
 * Tentativas que recusam a junção: as que ainda podem cobrar (pendente, sendo liquidada, ou
 * `failed`, que o MP pode aprovar tarde) e a paga. A liquidação marca o carrinho comprado na
 * mesma transação em que a tentativa vira paga (D-0049); paga num carrinho aberto é estado que
 * não deveria existir, e juntar levaria à conta o que já foi pago.
 */
const REFUSING: Transaction['status'][] = ['pending', 'processing', 'failed', 'succeeded']

export type MergeResult =
  | { status: 'notFound' }
  | { status: 'refused' }
  | { status: 'ok'; cartID: number; adjusted: boolean }

type Line = { product: number; variant: number | null; quantity: number; id?: string | null }

const lineOf = (item: NonNullable<Cart['items']>[number]): Line | null => {
  const product = idOf(item.product)
  if (!product || !isValidQuantity(item.quantity)) return null
  return { product, variant: idOf(item.variant) ?? null, quantity: item.quantity, id: item.id }
}
const keyOf = (line: Line): StockKey =>
  stockKeyOf({ product: line.product, variant: line.variant ?? undefined })

/**
 * Quantas unidades do item a conta pode ter depois da junção, ou `null` se o item não está à
 * venda (a regra do pagamento: `forSaleUnitCents`, e a variação com uma opção para cada tipo).
 */
async function stockOf(req: PayloadRequest, line: Line): Promise<number | null> {
  const select = {
    _status: true,
    deletedAt: true,
    priceInBRLEnabled: true,
    priceInBRL: true,
    inventory: true,
  } as const
  const product = await req.payload.findByID({
    collection: 'products',
    id: line.product,
    depth: 0,
    select: { ...select, enableVariants: true, variantTypes: true },
    req,
    disableErrors: true,
  })
  const variant = line.variant
    ? await req.payload.findByID({
        collection: 'variants',
        id: line.variant,
        depth: 0,
        select: { ...select, product: true, options: true },
        req,
        disableErrors: true,
      })
    : null
  if (
    !product ||
    forSaleUnitCents(product, { id: line.variant ?? undefined, doc: variant }) === null
  )
    return null
  if (variant && !isComplete(product, variant, await readOptions(req, [variant]))) return null
  return (variant ?? product).inventory ?? 0
}

/**
 * As linhas da conta com as do convidado somadas (mesmo produto e variação). O que a conta já
 * tinha nunca diminui; o que vem do convidado para no estoque, fica de fora se o item não está à
 * venda, e não abre produto além do teto (`MAX_STOCK_IDS`; só conta produto que entra mesmo).
 * Linha da conta sem produto ou com quantidade que não vale (produto apagado de vez) sai: não dá
 * para comprar e travaria a gravação. `adjusted`: algo do convidado não entrou inteiro, ou uma
 * linha da conta saiu.
 */
async function mergeLines(
  req: PayloadRequest,
  accountItems: Cart['items'],
  guestItems: Cart['items'],
): Promise<{ items: Line[]; adjusted: boolean }> {
  const items: Line[] = []
  let adjusted = false
  for (const item of accountItems ?? []) {
    const line = lineOf(item)
    if (line) items.push(line)
    else adjusted = true
  }
  const had = new Map<StockKey, number>()
  for (const line of items) had.set(keyOf(line), (had.get(keyOf(line)) ?? 0) + line.quantity)
  // O que vem do convidado, somado por produto e variação, na ordem em que aparece.
  const wanted = new Map<string, Line>()
  for (const item of guestItems ?? []) {
    const guest = lineOf(item)
    if (!guest) {
      adjusted = true
      continue
    }
    const key = itemKey(guest)
    const sum = wanted.get(key)
    if (sum) sum.quantity += guest.quantity
    else
      wanted.set(key, { product: guest.product, variant: guest.variant, quantity: guest.quantity })
  }
  let distinct = had.size
  for (const [key, guest] of wanted) {
    const before = had.get(keyOf(guest)) ?? 0
    // Produto novo além do teto: fica de fora antes de consultar o estoque dele.
    if (before === 0 && distinct >= MAX_STOCK_IDS) {
      adjusted = true
      continue
    }
    const stock = await stockOf(req, guest)
    // Só entra o que cabe no estoque além do que a conta já tinha (fora de venda: nada).
    const units = Math.min(guest.quantity, Math.max((stock ?? 0) - before, 0))
    if (units < guest.quantity) adjusted = true
    if (units === 0) continue
    const own = items.find((line) => itemKey(line) === key)
    if (own) {
      own.quantity += units
      continue
    }
    if (before === 0) distinct++
    items.push({ ...guest, quantity: units })
  }
  return { items, adjusted }
}

const toItems = (lines: Line[]) =>
  lines.map(({ id, product, variant, quantity }) => ({
    ...(id ? { id } : {}),
    product,
    ...(variant ? { variant } : {}),
    quantity,
  }))

/**
 * Trava a linha da conta até o commit: duas junções da mesma conta ao mesmo tempo (dois
 * aparelhos entrando juntos) vão uma depois da outra. Sem isto, as duas veriam a conta sem
 * carrinho aberto e passariam cada uma o seu convidado: dois carrinhos abertos, e o provider
 * mostraria só um. `for no key update`, e não `for update`: o pagamento trava o carrinho e depois
 * grava linhas que apontam para a conta (tentativa, pedido, sobra), e a chave estrangeira pede
 * `for key share` na conta, que o `for update` barraria (as duas transações se travariam). Vem
 * antes das travas dos carrinhos. Sem transação não há trava: erro, nunca uma junção sem ela.
 */
async function lockAccount(
  req: PayloadRequest,
  userID: User['id'],
  deadline: number,
): Promise<void> {
  const session = await sessionOf(req)
  await limitLockWait(req, deadline)
  await session.db.execute(sql`select id from users where id = ${userID} for no key update`)
}

/**
 * Quanto a junção espera, no máximo, por todas as travas juntas (a da conta, as dos carrinhos),
 * antes de desistir com erro (503 na rota). Menor que o prazo da tela (`JOIN_TIMEOUT_MS`, 10 s):
 * sem ele, a rota seguia esperando depois de a tela dizer "não conseguimos", com a conexão do
 * banco presa, e podia juntar depois (P-1169).
 */
export const JOIN_LOCK_TIMEOUT_MS = 7_000

/**
 * O prazo da junção inteira, das travas à gravação (P-1176): passado, ela desfaz tudo e dá erro
 * (503 na rota), em vez de gravar depois de a tela desistir. Menor que o prazo da tela
 * (`JOIN_TIMEOUT_MS`, 10 s), com folga para a rota e a rede.
 */
export const JOIN_SERVER_TIMEOUT_MS = 8_000

/** A sessão da transação do `req`. Sem transação não há trava: erro, nunca junção sem ela. */
async function sessionOf(req: PayloadRequest) {
  const adapter = req.payload.db as unknown as PostgresAdapter
  const session = req.transactionID ? adapter.sessions?.[await req.transactionID] : undefined
  if (!session) throw new Error('Junção do carrinho sem transação do banco')
  return session
}

/**
 * Antes de cada trava: o `lock_timeout` desta transação vira o que sobra do prazo da junção.
 * O `lock_timeout` vale por trava; sem refazer, 3 travas esperariam até 3 vezes o prazo.
 */
async function limitLockWait(req: PayloadRequest, deadline: number): Promise<void> {
  const left = Math.ceil(deadline - Date.now())
  if (left <= 0) throw new Error('Junção do carrinho: prazo das travas acabou')
  const session = await sessionOf(req)
  await session.db.execute(sql.raw(`set local lock_timeout = ${left}`))
}

/** O carrinho aberto mais novo da conta (o que o provider mostra), ou nenhum. */
async function openAccountCart(req: PayloadRequest, userID: User['id']) {
  const { docs } = await req.payload.find({
    collection: 'carts',
    where: { and: [{ customer: { equals: userID } }, { purchasedAt: { exists: false } }] },
    sort: '-createdAt',
    limit: 1,
    depth: 0,
    pagination: false,
    overrideAccess: true,
    req,
  })
  return docs[0]
}

/** Trava o carrinho (`lockCart`) e o lê inteiro, ou `null` se ele não existe ou já foi comprado. */
async function lockAndRead(
  req: PayloadRequest,
  id: number,
  deadline: number,
): Promise<Cart | null> {
  await limitLockWait(req, deadline)
  if (!(await lockCart(req, id))) return null
  return req.payload.db.findOne<Cart>({ collection: 'carts', where: { id: { equals: id } }, req })
}

/**
 * A junção dentro da transação do `req`: os dois carrinhos travados (`lockCart`, na ordem do id,
 * para dois pedidos ao mesmo tempo não se travarem um ao outro), e tudo lido de novo depois da
 * trava.
 */
async function mergeLocked(
  req: PayloadRequest,
  userID: User['id'],
  guestID: number,
  secret: string,
  deadline: number,
): Promise<MergeResult> {
  const { payload } = req
  const guest = await payload.db.findOne<Cart>({
    collection: 'carts',
    where: {
      and: [
        { id: { equals: guestID } },
        { secret: { equals: secret } },
        { customer: { exists: false } },
      ],
    },
    req,
  })
  if (!guest) return { status: 'notFound' }
  await lockAccount(req, userID, deadline)
  const account = await openAccountCart(req, userID)
  // A trava devolve só a linha do carrinho (sem os itens): depois dela, a leitura inteira, já com
  // o que outro pedido gravou antes de soltar a trava.
  const locked = new Map<number, Cart | null>()
  for (const id of [guest.id, account?.id].filter((id) => id !== undefined).sort((a, b) => a - b))
    locked.set(id, await lockAndRead(req, id, deadline))
  let lockedAccount = account ? locked.get(account.id) : null
  // O carrinho da conta foi comprado (ou apagado) enquanto esperava a trava: a liquidação pode ter
  // aberto outro com a sobra (`moveLeftover`). A junção vai para o aberto de agora, nunca deixa a
  // conta com dois. Este já sai da ordem do id: quem o travaria junto com o convidado é outra
  // junção da mesma conta, e essa espera a trava da conta.
  for (let tries = 0; account && !lockedAccount; tries++) {
    if (tries === 3) throw new Error('Junção do carrinho: o carrinho da conta mudou 3 vezes')
    const now = await openAccountCart(req, userID)
    if (!now) break
    lockedAccount = await lockAndRead(req, now.id, deadline)
  }

  const lockedGuest = locked.get(guest.id)
  // Mudou enquanto esperava a trava: comprado, apagado ou juntado por outro pedido.
  if (!lockedGuest || lockedGuest.customer || lockedGuest.secret !== secret) {
    const now = await payload.db.findOne<Cart>({
      collection: 'carts',
      where: { id: { equals: guest.id } },
      req,
    })
    return now?.purchasedAt && !now.customer ? { status: 'refused' } : { status: 'notFound' }
  }
  const refusing = await payload.count({
    collection: 'transactions',
    where: { and: [{ cart: { equals: guest.id } }, { status: { in: REFUSING } }] },
    overrideAccess: true,
    req,
  })
  if (refusing.totalDocs > 0) return { status: 'refused' }

  if (!lockedAccount) {
    // A conta não tem carrinho aberto: o de convidado passa para ela, com as mesmas regras do
    // estoque e da venda da junção, e o segredo sai (gravação direta: o campo do plugin não
    // aceita a troca pela API, P-1145).
    const { items, adjusted } = await mergeLines(req, [], lockedGuest.items)
    if (adjusted)
      await payload.update({
        collection: 'carts',
        id: guest.id,
        data: { items: toItems(items) },
        depth: 0,
        overrideAccess: true,
        req,
      })
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: guest.id } },
      data: { customer: userID, secret: null },
      req,
    })
    return { status: 'ok', cartID: guest.id, adjusted }
  }

  const { items, adjusted } = await mergeLines(req, lockedAccount.items, lockedGuest.items)
  await payload.update({
    collection: 'carts',
    id: lockedAccount.id,
    data: { items: toItems(items) },
    depth: 0,
    overrideAccess: true,
    req,
  })
  const history = await payload.count({
    collection: 'transactions',
    where: { cart: { equals: guest.id } },
    overrideAccess: true,
    req,
  })
  if (history.totalDocs > 0) {
    // Carrinho com tentativas encerradas não é apagado (o histórico fica): só esvazia.
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: guest.id } },
      data: { items: [], subtotal: 0 },
      req,
    })
  } else {
    await payload.delete({ collection: 'carts', id: guest.id, overrideAccess: true, req })
  }
  return { status: 'ok', cartID: lockedAccount.id, adjusted }
}

/**
 * Junta o carrinho de convidado deste aparelho (id e segredo) ao da conta, no login (P-1305,
 * P-1307, P-1308, P-1717, P-1145), numa transação só: ou tudo muda, ou nada.
 * - Convidado comprado, ou com tentativa que ainda cobra ou paga: `refused`, nada muda.
 * - Conta sem carrinho aberto: o de convidado passa para a conta.
 * - Conta com carrinho aberto (o mais novo): as linhas somam (`mergeLines`), e o de convidado
 *   some (ou fica vazio, se tem histórico de pagamento).
 * - Id, segredo errado, ou carrinho que já é de uma conta: `notFound`, o mesmo para todos.
 */
export async function mergeGuestCart(
  payload: Payload,
  user: Pick<User, 'id'>,
  guestID: number,
  secret: string,
): Promise<MergeResult> {
  const req = await createLocalReq({}, payload)
  const started = Date.now()
  const deadline = started + JOIN_LOCK_TIMEOUT_MS
  const transactionID = (await payload.db.beginTransaction()) ?? undefined
  req.transactionID = transactionID
  try {
    // Nenhum comando da junção passa do prazo dela (o banco lento depois das travas).
    await (
      await sessionOf(req)
    ).db.execute(sql.raw(`set local statement_timeout = ${JOIN_SERVER_TIMEOUT_MS}`))
    const result = await mergeLocked(req, user.id, guestID, secret, deadline)
    // Passou do prazo do servidor: a tela pode já ter desistido; nada é gravado (P-1176).
    if (result.status === 'ok' && Date.now() - started > JOIN_SERVER_TIMEOUT_MS) {
      throw new Error('Junção do carrinho: passou do prazo')
    }
    if (transactionID !== undefined) {
      if (result.status === 'ok') await payload.db.commitTransaction(transactionID)
      else await payload.db.rollbackTransaction(transactionID)
    }
    return result
  } catch (error) {
    if (transactionID !== undefined) await payload.db.rollbackTransaction(transactionID)
    throw error
  }
}
