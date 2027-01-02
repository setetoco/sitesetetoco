import type { CollectionBeforeChangeHook } from 'payload'

import type { Order } from '@/payload-types'

/** Os campos do pedido que só o servidor grava e que podem mudar depois de ele nascer. */
const SERVER_MARKS = [
  'stockIssue',
  'paymentIssue',
  'chargebackOutcome',
  'withdrawalRequestedAt',
  'withdrawalReason',
  // O alerta de fraude do Mercado Pago e a liberação do dono, que só `releaseFraudAlert` grava.
  'fraudAlertAt',
  'fraudReleasedAt',
  'fraudReleasedBy',
  // A data da compra: o Payload aceita a que vier na API.
  'createdAt',
] as const satisfies readonly (keyof Order)[]

type Marks = Pick<Order, (typeof SERVER_MARKS)[number]>

/**
 * Salvar o pedido pela API ou pelo painel (com conta) nunca apaga uma marca do servidor. O
 * `update` do Payload lê o pedido sem trava e grava a linha inteira: o campo sem permissão de
 * escrita volta com o valor lido no início. Uma desistência ou um estorno gravados entre a leitura
 * e a gravação sumiriam. Aqui a linha é travada até o commit e as marcas são lidas de novo: quem
 * chega ao mesmo tempo espera e grava depois (a desistência confere a situação de novo). Código do
 * servidor sem conta (a liquidação, os testes) grava o que mandar, como no estoque
 * (`keepRealStock`). Salvar com conta sem achar a linha (não há caminho conhecido até aí) é recusado.
 */
export const keepServerMarks: CollectionBeforeChangeHook = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (operation !== 'update' || !req.user) return data
  const id = Number((originalDoc as { id?: unknown } | undefined)?.id)
  const row = Number.isInteger(id)
    ? ((await req.payload.db.updateOne({
        collection: 'orders',
        where: { id: { equals: id } },
        // Sem mudar nada, nem o `updatedAt`: só a trava da linha (o mesmo jeito de `lockStock`).
        data: { amount: { $inc: 0 }, updatedAt: null },
        options: { atomic: true },
        req,
      })) as Marks | null)
    : null
  // Sem a linha, não há marcas de verdade para pôr no lugar: recusar, nunca gravar as da tela.
  if (!row) throw new Error('Salvar o pedido sem achar a linha dele')
  const marks = Object.fromEntries(SERVER_MARKS.map((key) => [key, row[key] ?? null]))
  return { ...data, ...marks }
}
