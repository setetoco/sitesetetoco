import type { PaymentAdapter } from '@payloadcms/plugin-ecommerce/types'
import { z } from 'zod'

import { brand } from '@/lib/brand'
import { cpfSchema } from '@/lib/brFields'
import { TIME_ZONE } from '@/lib/locale'
import { PAYMENT } from '@/lib/payment'

import { cartCharge, chargeFor, PaymentError } from './amount'
import type { MercadoPagoGateway, PaymentCreateRequest } from './client'

const emailSchema = z.email()

/** O que o navegador manda (etapa 11: Payment Brick) além do carrinho. */
const inputSchema = z.object({
  payment: z.discriminatedUnion(
    'method',
    [
      z.object({ method: z.literal('pix') }),
      z.object({
        method: z.literal('card'),
        token: z.string().min(1),
        paymentMethodID: z.string().min(1),
        issuerID: z.string().regex(/^\d+$/).optional(),
        installments: z.number(),
      }),
    ],
    { error: 'Forma de pagamento indisponível. Escolha Pix ou cartão.' },
  ),
  payer: z.object({ cpf: cpfSchema }),
})

/** Data no formato do Mercado Pago, no fuso da loja: 2026-11-03T15:00:00.000-03:00. */
function mercadoPagoDate(date: Date): string {
  const offset = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    timeZoneName: 'longOffset',
  })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName')!
    .value.replace('GMT', '')
  const sign = offset.startsWith('-') ? -1 : 1
  const [h = '0', m = '0'] = offset.slice(1).split(':')
  const local = new Date(date.getTime() + sign * (Number(h) * 60 + Number(m)) * 60_000)
  return local.toISOString().replace('Z', offset || '+00:00')
}

type Initiate = PaymentAdapter['initiatePayment']

/** Categoria do item na taxonomia do MP (artigos religiosos não têm categoria própria lá). */
const MP_CATEGORY = 'others'

/**
 * Erro com resposta 4xx do MP (`MercadoPagoError.status`): o pedido foi recusado,
 * nada foi criado lá. Fora da regra: 409, 423 e 424, que o SDK devolve quando a
 * repetição automática (mesma chave de idempotência) encontra um pagamento já
 * criado ou a chave travada; nesses casos o pagamento pode existir.
 */
const MAYBE_CREATED = new Set([409, 423, 424])
function mercadoPagoRejected(error: unknown): boolean {
  const status = (error as { status?: unknown })?.status
  return typeof status === 'number' && status >= 400 && status < 500 && !MAYBE_CREATED.has(status)
}

/**
 * Inicia o pagamento: valida o pedido do navegador, calcula o valor pelo banco,
 * cria a transação `pending` com uma referência própria (UUID) e só então o
 * pagamento no MP, com essa referência como `external_reference` e chave de
 * idempotência. Erro esperado volta como dado
 * (`{ error: true, message }`, em PT-BR): o endpoint do plugin trocaria qualquer
 * exceção por uma mensagem genérica em inglês.
 */
export const initiatePayment =
  (gateway: () => MercadoPagoGateway): Initiate =>
  async ({ data, req, transactionsSlug }) => {
    const { payload } = req
    let transactionID: number | string | undefined
    let paymentCreated = false
    let method: 'pix' | 'card' | undefined
    try {
      const parsed = inputSchema.safeParse(req.data)
      if (!parsed.success)
        throw new PaymentError(parsed.error.issues[0]?.message ?? 'Dados de pagamento inválidos.')
      const { payment, payer } = parsed.data
      method = payment.method
      // E-mail do comprador (convidado): vai ao MP como `payer.email`; inválido lá vira 400 sem campo.
      if (!emailSchema.safeParse(data.customerEmail).success) {
        throw new PaymentError('Informe um e-mail válido para receber o pedido.')
      }

      const { items, totalCents } = await cartCharge(req, data.cart)
      const { amountCents, installments } = chargeFor(
        payment.method,
        totalCents,
        payment.method === 'card' ? payment.installments : 1,
      )
      const client = gateway() // sem Access Token: para aqui, antes de criar a transação

      // Referência da tentativa, não o id da transação: dev e o banco de teste usam as
      // mesmas credenciais do MP e geram os mesmos ids seriais.
      const reference = crypto.randomUUID()
      const transaction = await payload.create({
        collection: transactionsSlug as 'transactions',
        data: {
          ...(req.user ? { customer: req.user.id } : { customerEmail: data.customerEmail }),
          amount: amountCents,
          currency: 'BRL',
          cart: data.cart.id as number,
          items: items.map(({ product, variant, quantity }) => ({ product, variant, quantity })),
          paymentMethod: 'mercadopago',
          mercadopago: { reference },
          status: 'pending',
          billingAddress: data.billingAddress,
        },
        req,
      })
      transactionID = transaction.id

      const expiresAt =
        payment.method === 'pix'
          ? mercadoPagoDate(new Date(Date.now() + PAYMENT.pixExpirationMinutes * 60_000))
          : undefined
      const body: PaymentCreateRequest = {
        transaction_amount: amountCents / 100,
        description: `Compra na ${brand.name}`,
        external_reference: reference,
        // Qualidade do MP: nome na fatura (menos contestação) e itens (antifraude aprova mais).
        statement_descriptor: brand.statementDescriptor,
        additional_info: {
          items: items.map((i) => ({
            id: String(i.variant ?? i.product),
            title: i.title,
            quantity: i.quantity,
            unit_price: i.unitCents / 100,
            category_id: MP_CATEGORY,
          })),
        },
        installments,
        payer: { email: data.customerEmail, identification: { type: 'CPF', number: payer.cpf } },
        ...(payment.method === 'pix'
          ? { payment_method_id: 'pix', date_of_expiration: expiresAt }
          : {
              payment_method_id: payment.paymentMethodID,
              token: payment.token,
              ...(payment.issuerID ? { issuer_id: Number(payment.issuerID) } : {}),
            }),
      }
      // Chave de idempotência = referência: o SDK repete a mesma chamada com a mesma chave.
      const created = await client.createPayment(body, reference)
      paymentCreated = true // daqui em diante, erro (mesmo 4xx do Payload) não pode fechar a transação
      const paymentID = String(created.id)

      await payload.update({
        collection: transactionsSlug as 'transactions',
        id: transaction.id,
        data: {
          mercadopago: {
            reference,
            paymentId: paymentID,
            paymentMethodId: created.payment_method_id,
            statusDetail: created.status_detail,
          },
        },
        req,
      })

      const pix = created.point_of_interaction?.transaction_data
      return {
        message: 'Pagamento iniciado.',
        transactionID: transaction.id,
        paymentID,
        status: created.status,
        ...(payment.method === 'pix' && pix
          ? {
              pix: {
                qrCode: pix.qr_code,
                qrCodeBase64: pix.qr_code_base64,
                ticketUrl: pix.ticket_url,
                expiresAt: created.date_of_expiration ?? expiresAt,
              },
            }
          : {}),
      }
    } catch (error) {
      // O MP respondeu 4xx: não criou nada lá, a transação fecha. Sem resposta
      // (rede, tempo esgotado, 5xx) o pagamento pode existir: fica `pending` e o
      // webhook a encontra pela referência (`external_reference`, settle.ts).
      if (transactionID !== undefined && !paymentCreated && mercadoPagoRejected(error)) {
        try {
          await payload.update({
            collection: transactionsSlug as 'transactions',
            id: transactionID,
            data: { status: 'failed' },
            req,
          })
        } catch (updateError) {
          // Não esconde o erro original: a transação fica pending e o log guarda os dois.
          payload.logger.error({
            msg: 'Falha ao marcar a transação como failed',
            transactionID,
            errorName: (updateError as Error)?.name,
          })
        }
      }
      if (error instanceof PaymentError)
        return { error: true, status: error.status, message: error.message }
      // Sem dados do pagador nem detalhe do MP no log: só a transação e o tipo do erro.
      payload.logger.error({
        msg: paymentCreated
          ? 'Pagamento criado no Mercado Pago, mas não registrado na transação'
          : 'Falha ao criar pagamento no Mercado Pago',
        transactionID,
        errorName: (error as Error)?.name,
      })
      // Cartão já cobrado (ou em cobrança) no MP: "tente de novo" levaria a pagar 2×.
      // No Pix o cliente ainda não viu o QR, então pode tentar de novo sem risco.
      if (paymentCreated && method === 'card') {
        return {
          error: true,
          status: 502,
          transactionID,
          message:
            'Seu pagamento foi recebido pelo Mercado Pago, mas houve uma falha ao registrá-lo aqui. Não pague de novo: o pedido será confirmado em instantes.',
        }
      }
      return {
        error: true,
        status: 502,
        message: 'Não foi possível iniciar o pagamento. Tente de novo.',
      }
    }
  }
