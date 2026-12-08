'use server'

import configPromise from '@payload-config'
import { headers } from 'next/headers'
import { getPayload } from 'payload'

import { MAX_DB_ID } from '@/lib/cart/rules'
import { consumeLimit, TOO_MANY_REQUESTS } from '@/lib/rateLimit'
import { safeErrorFields, safeOrderID } from '@/lib/safeErrorFields'
import { getServerSideURL } from '@/utilities/getURL'

type SendOrderAccessEmailArgs = {
  email: string
  orderID: string
}

type SendOrderAccessEmailResult = {
  success: boolean
  error?: string
}

/** O número do pedido como id do banco: só dígitos, de 1 ao maior id da coluna. Senão, `null`. */
function orderIdOf(orderID: unknown): number | null {
  if (typeof orderID !== 'string' || !/^[1-9]\d{0,9}$/.test(orderID)) return null
  const id = Number(orderID)
  return id <= MAX_DB_ID ? id : null
}

/** O e-mail como a loja compara: sem espaço nas pontas e sem diferença de maiúscula. */
const comparableEmail = (email: string) => email.trim().toLowerCase()

/**
 * "Acompanhar pedido" do convidado: manda o link de acesso ao pedido (`/orders/<id>?email=…
 * &accessToken=…`) só para o e-mail gravado no pedido, quando o digitado bate com ele (sem
 * diferença de maiúscula nem espaço nas pontas). O link leva o e-mail como está gravado: a
 * tela do pedido compara com ele. Número que não é id do banco nem vai ao banco. A resposta
 * é sempre `success: true` (não diz se o pedido existe nem se o e-mail bate), menos quando o
 * IP passou do limite; a falha vai para o log só com o passo, o número seguro e o código do erro.
 */
export async function sendOrderAccessEmail({
  email,
  orderID,
}: SendOrderAccessEmailArgs): Promise<SendOrderAccessEmailResult> {
  const payload = await getPayload({ config: configPromise })
  // Limite por IP antes de tudo: cada envio manda e-mail à cliente (src/lib/rateLimit/).
  const limit = await consumeLimit(payload, 'orderAccess', await headers())
  if (!limit.ok) return { success: false, error: TOO_MANY_REQUESTS }

  const id = orderIdOf(orderID)
  const typedEmail = typeof email === 'string' ? comparableEmail(email) : ''
  if (id === null || typedEmail === '') return { success: true }

  /** Em que passo a falha aconteceu: vai para o log. */
  let step: 'find' | 'link' | 'send' = 'find'

  try {
    // Acesso de servidor de propósito: o visitante não lê pedidos; só o e-mail gravado recebe o link.
    const { docs: orders } = await payload.find({
      collection: 'orders',
      where: { id: { equals: id } },
      overrideAccess: true,
      limit: 1,
      depth: 0,
      select: { customerEmail: true, accessToken: true },
    })

    const order = orders[0]
    const storedEmail = order?.customerEmail
    if (!order?.accessToken || !storedEmail || comparableEmail(storedEmail) !== typedEmail) {
      return { success: true }
    }

    step = 'link'
    const serverURL = getServerSideURL()
    const orderURL = `${serverURL}/orders/${order.id}?email=${encodeURIComponent(storedEmail)}&accessToken=${order.accessToken}`

    const emailBody = `
        <h1>View Your Order</h1>
        <p>Click the link below to view your order details:</p>
        <p><a href="${orderURL}">View Order #${order.id}</a></p>
        <p>Or copy and paste this URL into your browser:</p>
        <p>${orderURL}</p>
        <p>This link will give you access to view your order details.</p>
      `

    step = 'send'
    await payload.sendEmail({
      to: storedEmail,
      subject: `Access your order #${order.id}`,
      html: emailBody,
    })

    return { success: true }
  } catch (err) {
    payload.logger.error({
      msg: 'Falha ao enviar o acesso ao pedido',
      orderID: safeOrderID(orderID),
      step,
      ...safeErrorFields(err),
    })
    return { success: true }
  }
}
