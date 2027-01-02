import {
  APIError,
  commitTransaction,
  type CollectionAfterChangeHook,
  type CollectionBeforeDeleteHook,
  initTransaction,
  isolateObjectProperty,
  killTransaction,
  type PayloadRequest,
  type Where,
} from 'payload'

import { checkRole } from '@/access/utilities'
import type { Transaction } from '@/payload-types'

/**
 * Histórico do pagamento (P-1130, R27): cada mudança de uma tentativa (criação, resposta do
 * MP, fechamento, liquidação) grava um evento só de acréscimo, na mesma
 * transação do banco que a mudança: se o evento falha, a mudança é desfeita. O evento leva só
 * o que não é pessoal (D-0046): de onde veio, o status da tentativa, o status e o detalhe do
 * MP e o id do pagamento. Nunca a referência da tentativa (ela abre o estado da compra).
 */

/** De onde veio a mudança: quem a fez na loja. */
export const PAYMENT_SOURCES = [
  { value: 'pagamento', label: 'Pagamento (checkout)' },
  { value: 'webhook', label: 'Aviso do Mercado Pago' },
  { value: 'estado', label: 'Conferência do estado da compra' },
  { value: 'pix-aberto', label: 'Pix aberto' },
  { value: 'painel', label: 'Painel' },
  { value: 'fila', label: 'Fila do pagamento' },
  { value: 'conferencia', label: 'Conferência periódica' },
  { value: 'sistema', label: 'Sistema (seed, script)' },
] as const
export type PaymentSource = (typeof PAYMENT_SOURCES)[number]['value']

const SOURCE_KEY = 'paymentSource'

/** O contexto de um pedido feito por essa origem (`createLocalReq({ context })`). */
export const sourceContext = (source: PaymentSource) => ({ [SOURCE_KEY]: source })

/** Marca a origem no pedido que entrou (o endpoint do plugin já criou o `req`). */
export function setPaymentSource(req: PayloadRequest, source: PaymentSource): void {
  req.context[SOURCE_KEY] = source
}

/**
 * O `req` de uma tarefa da fila, com contexto próprio e a origem dela. O Payload roda as tarefas
 * de uma rodada em paralelo com o mesmo `req` (isola só o `transactionID`): marcar a origem nele
 * trocaria a origem dos eventos da outra tarefa.
 */
export function jobRequest(req: PayloadRequest, source: PaymentSource): PayloadRequest {
  const own = isolateObjectProperty(req, 'context')
  own.context = { ...req.context, [SOURCE_KEY]: source }
  return own
}

/**
 * A origem marcada no pedido. Sem marca: `sistema` (seed, script). O `painel` só existe em evento antigo: a
 * tentativa não se muda mais por lá (D-0100). As
 * entradas de pagamento (initiate, webhook, estado, Pix aberto) sempre marcam: os testes de
 * cada uma conferem.
 */
function sourceOf(req: PayloadRequest): PaymentSource {
  const marked = req.context?.[SOURCE_KEY]
  if (PAYMENT_SOURCES.some(({ value }) => value === marked)) return marked as PaymentSource
  return checkRole(['admin'], req.user) ? 'painel' : 'sistema'
}

/**
 * Grava o evento da tentativa como ela ficou. `mpStatus`: o status do MP que a mudou;
 * `changes`: o nome dos campos gravados (só o nome, nunca o valor: pode ser pessoal).
 */
async function recordEvent(
  req: PayloadRequest,
  tx: Transaction,
  { mpStatus, changes = [] }: { mpStatus?: string; changes?: string[] } = {},
): Promise<void> {
  await req.payload.create({
    collection: 'paymentEvents',
    data: {
      transaction: tx.id,
      source: sourceOf(req),
      status: tx.status,
      ...(mpStatus ? { mpStatus } : {}),
      ...(changes.length > 0 ? { changes: changes.join(', ') } : {}),
      ...(tx.mercadopago?.statusDetail ? { statusDetail: tx.mercadopago.statusDetail } : {}),
      ...(tx.mercadopago?.paymentId ? { paymentId: tx.mercadopago.paymentId } : {}),
    },
    req,
  })
}

/**
 * A troca da marca do pedido da tentativa (`paymentIssue`, C4), no histórico dela: o evento com o
 * nome do campo, como os outros. Na transação de quem chama.
 */
export async function recordOrderMark(
  req: PayloadRequest,
  tx: Transaction,
  mpStatus?: string,
): Promise<void> {
  await recordEvent(req, tx, { mpStatus, changes: ['order.paymentIssue'] })
}

export type TransactionWrite = {
  status?: Transaction['status']
  order?: number
  paymentIssue?: Transaction['paymentIssue']
  mercadopago?: Partial<NonNullable<Transaction['mercadopago']>>
  /** O alerta de fraude do Mercado Pago (`runFraudAlert`): gravado uma vez, nunca apagado. */
  fraudAlertAt?: string
  /** Os casos de contestação lidos na API de contestações (`followCases`, chargebackNotice.ts). */
  chargebackCases?: Record<string, unknown>[]
  chargebackCasesRevision?: number
}

/**
 * O `initTransaction` do Payload, sem deixar rastro quando o banco não abre a transação: ele guarda no
 * `req` a promessa que falhou, e tudo o que viesse depois com o mesmo `req` (a outra tentativa do
 * carrinho, a próxima da conferência periódica) falharia igual.
 */
export async function openTransaction(req: PayloadRequest): Promise<boolean> {
  try {
    return await initTransaction(req)
  } catch (error) {
    if (req.transactionID instanceof Promise) delete req.transactionID
    throw error
  }
}

/**
 * Grava na tentativa só as colunas passadas, numa troca atômica que só vale se a linha ainda
 * bate com `where`, e, se gravou, o evento do histórico, os dois na mesma transação do banco.
 * Direto no banco: sem os hooks da coleção (o evento é gravado aqui). Devolve a linha gravada,
 * ou `null` se nada bateu.
 */
export async function writeAttempt(
  req: PayloadRequest,
  where: Where,
  data: TransactionWrite,
  mpStatus?: string,
): Promise<Transaction | null> {
  const shouldCommit = await openTransaction(req)
  try {
    const written = (await req.payload.db.updateOne({
      collection: 'transactions',
      where,
      data,
      options: { atomic: true },
      req,
    })) as Transaction | null
    if (written) await recordEvent(req, written, { mpStatus, changes: fieldNames(data) })
    if (shouldCommit) await commitTransaction(req)
    return written
  } catch (error) {
    if (shouldCommit) await killTransaction(req)
    throw error
  }
}

/**
 * Campos que não são da compra: mudam a cada gravação, ou são só leitura (`history`, a junção
 * com os eventos desta coleção, em src/plugins/index.ts: muda a cada evento gravado).
 */
const NOT_TRACKED = new Set(['id', 'createdAt', 'updatedAt', 'history'])
const isGroup = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * O nome dos campos de uma gravação; o grupo vira `grupo.campo`. Campo `undefined` fica fora:
 * o banco o pula (ex.: o `status_detail` que o MP não mandou).
 */
function fieldNames(data: Record<string, unknown>): string[] {
  return Object.entries(data)
    .filter(([key, value]) => !NOT_TRACKED.has(key) && value !== undefined)
    .flatMap(([key, value]) =>
      isGroup(value)
        ? Object.entries(value)
            .filter(([, inner]) => inner !== undefined)
            .map(([inner]) => `${key}.${inner}`)
        : [key],
    )
    .sort()
}

/**
 * Documento de outra coleção (relação lida com profundidade, como no `doc` do hook) vira o id
 * dele: a mesma relação, lida rasa ou funda, não conta como mudança. No Postgres o id de
 * documento é número; o de linha de lista (`items[].id`) é texto e fica.
 */
function shallow(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(shallow)
  if (!isGroup(value)) return value
  if (typeof value.id === 'number') return value.id
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shallow(v)]))
}

/** O nome dos campos que mudaram de `before` para `after`; o grupo vira `grupo.campo`. */
function changedFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  prefix = '',
): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  return [...keys]
    .filter((key) => !NOT_TRACKED.has(key))
    .flatMap((key) => {
      const [a, b] = [shallow(before[key]), shallow(after[key])]
      if (!prefix && (isGroup(a) || isGroup(b))) {
        return changedFields(isGroup(a) ? a : {}, isGroup(b) ? b : {}, `${key}.`)
      }
      return JSON.stringify(a ?? null) === JSON.stringify(b ?? null) ? [] : [`${prefix}${key}`]
    })
    .sort()
}

/**
 * Tentativa criada ou mudada pela API do Payload no servidor (o initiatePayment a cria): o
 * evento sai aqui, dentro da operação, com o nome dos campos que mudaram. Salvar sem mudar
 * nada não grava.
 */
export const recordTransactionChange: CollectionAfterChangeHook<Transaction> = async ({
  doc,
  previousDoc,
  operation,
  req,
}) => {
  if (operation === 'create') {
    await recordEvent(req, doc)
    return doc
  }
  const changes = changedFields(
    (previousDoc ?? {}) as unknown as Record<string, unknown>,
    doc as unknown as Record<string, unknown>,
  )
  if (changes.length > 0) await recordEvent(req, doc, { changes })
  return doc
}

/** Tentativa com histórico não pode ser apagada: ele é guardado por 5 anos (D-0046). */
export const refuseDeleteWithHistory: CollectionBeforeDeleteHook = async ({ id, req }) => {
  const { totalDocs } = await req.payload.count({
    collection: 'paymentEvents',
    where: { transaction: { equals: id } },
    req,
  })
  if (totalDocs > 0) {
    throw new APIError('Esta tentativa tem histórico de pagamento e não pode ser apagada.', 409)
  }
}
