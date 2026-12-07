import type { Payload } from 'payload'

import { PAYMENT_DEADLINE_MS } from '@/lib/checkout/deadline'
import { safeErrorFields } from '@/lib/safeErrorFields'

/**
 * A marca de "pagamento em andamento" do carrinho (G10a-2, decisões do dono de 07/12/2026):
 * gravada no começo do `initiate`, antes do anti-robô, do frete e de tudo no Mercado Pago,
 * com o código do clique e a validade do prazo da tela (`PAYMENT_DEADLINE_MS`). O "Conferir"
 * da tela a lê enquanto a tentativa ainda não existe (`/checkout/tentativa`).
 *
 * Fora de qualquer transação de banco do pedido (sem `req`): cada escrita vale na hora,
 * para os outros pedidos e para o "Conferir".
 */

/**
 * Toma a marca do carrinho para este clique, numa escrita só (`atomic`): livre, vencida ou já
 * deste clique. Marca válida de outro clique → `false` (condição 1 do dono: nunca
 * sobrescreve; o pedido responde "em andamento").
 */
export async function claimInFlight(
  payload: Payload,
  cartID: number | string,
  click: string,
): Promise<boolean> {
  const now = Date.now()
  const taken = await payload.db.updateOne({
    collection: 'carts',
    where: {
      and: [
        { id: { equals: cartID } },
        {
          or: [
            { 'checkoutInFlight.click': { exists: false } },
            { 'checkoutInFlight.until': { less_than_equal: new Date(now).toISOString() } },
            { 'checkoutInFlight.click': { equals: click } },
          ],
        },
      ],
    },
    data: {
      checkoutInFlight: { click, until: new Date(now + PAYMENT_DEADLINE_MS).toISOString() },
    },
    options: { atomic: true },
  })
  return taken !== null
}

/**
 * Apaga a marca no fim do pedido, só se ela ainda for deste clique (condição 2 do dono:
 * nunca a de outro). Falhou: fica no log e a marca vence sozinha.
 */
export async function releaseInFlight(
  payload: Payload,
  cartID: number | string,
  click: string,
): Promise<void> {
  try {
    await payload.db.updateOne({
      collection: 'carts',
      where: {
        and: [{ id: { equals: cartID } }, { 'checkoutInFlight.click': { equals: click } }],
      },
      data: { checkoutInFlight: { click: null, until: null } },
      options: { atomic: true },
    })
  } catch (error) {
    payload.logger.error({
      msg: 'Falha ao apagar a marca de pagamento em andamento do carrinho',
      cartID,
      ...safeErrorFields(error),
    })
  }
}
