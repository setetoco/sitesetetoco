import type { PaymentAdapter } from '@payloadcms/plugin-ecommerce/types'
import type { PayloadRequest } from 'payload'

import { CARD_PAUSED, refusalKindOf } from '@/lib/checkout/cardMessages'
import { checkoutFingerprint } from '@/lib/checkout/fingerprint'
import { shippingDays, shippingForCharge } from '@/lib/checkout/shippingCharge'
import { PAYMENT } from '@/lib/payment'
import { safeErrorFields } from '@/lib/safeErrorFields'
import type { QuoteDeps } from '@/lib/shipping/quote'
import { consumeAccountLimit, TOO_MANY_REQUESTS } from '@/lib/rateLimit'
import {
  cardPaused,
  type CardReservation,
  finishCardAttempt,
  reserveCardAttempt,
} from '@/lib/rateLimit/cardRefusals'
import { clientAddress } from '@/lib/rateLimit/clientIp'
import { verifyTurnstile } from '@/lib/turnstile'
import type { Cart } from '@/payload-types'
import { kickPaymentQueue } from '@/payments/jobs/kick'
import { OTHER_PIX_TASK, PAYMENT_QUEUE } from '@/payments/jobs/names'
import { markPaymentWork, queuedPaymentWork } from '@/payments/jobs/queued'

import { cartCharge, chargeFor, PaymentError, PURCHASED } from './amount'
import { assertMercadoPagoAccount } from './account'
import type { MercadoPagoGateway, PaymentResponse } from './client'
import { setPaymentSource } from './history'
import { arrivalOf } from './initiateGuard'
import { buyerOf, createAttempt } from './initiate/attempt'
import { INVALID_INPUT, inputSchema, ROBOT } from './initiate/input'
import { mercadoPagoDate, orderBody } from './initiate/orderBody'
import {
  cancelPix,
  CONFIRMING,
  inProgress,
  settlePreviousAttempts,
  totalChanged,
} from './initiate/previousAttempts'
import { closedStatus, updatePending } from './settle'

type Initiate = PaymentAdapter['initiatePayment']

/**
 * O que o checkout usa de fora (rede, relógio, segredos), injetável nos testes:
 * Turnstile e cotação do frete (`shippingForCharge`). Montado a cada pedido.
 */
export type CheckoutDeps = {
  fetch: typeof fetch
  now: () => Date
  turnstileSecret: string
  quote: QuoteDeps
}

/**
 * Erro com resposta 4xx do MP (`status` numérico): o pedido foi recusado e nada foi
 * cobrado lá (o 402 é o cartão recusado cuja order o gateway não conseguiu ler). Fora da
 * regra: 409, 423 e 424, que vêm quando a repetição automática (mesma chave de
 * idempotência) encontra um pagamento já criado ou a chave travada; nesses casos o
 * pagamento pode existir. Erro com outro `status` (0, que o SDK dá à falha de rede e ao
 * tempo esgotado; 5xx) ou sem `status`: alguma chamada ficou sem resposta definitiva
 * (mesmo que a última tenha sido recusada: client.ts), e o pagamento também pode existir.
 * Nos dois casos a tentativa fica `pending` no banco: é essa linha que diz, a qualquer instância
 * da loja, que não se pode cobrar de novo sem antes conferir no MP.
 */
const MAYBE_CREATED = new Set([409, 423, 424])
function mercadoPagoRejected(error: unknown): boolean {
  const status = (error as { status?: unknown })?.status
  return typeof status === 'number' && status >= 400 && status < 500 && !MAYBE_CREATED.has(status)
}

/** O cartão pausado pelo teto de recusas (cardRefusals.ts): só Pix até passar a pausa. */
const cardPausedError = () => new PaymentError(CARD_PAUSED, 429, { code: 'cartao_pausado' })

/**
 * Inicia o pagamento: valida o pedido do navegador, confere o Turnstile (recusa
 * → 403 `turnstile`, sem tocar no carrinho nem no MP), calcula o valor pelo banco
 * (produtos do `cartCharge`, que têm de somar o total visto na tela, senão 409
 * `total_mudou` + frete recotado do `shippingForCharge`, gravados com
 * a entrega e o contato, este com o CPF do comprador), cria a transação `pending` com uma referência própria (UUID) e só então o
 * pagamento no MP, com essa referência como `external_reference` e chave de
 * idempotência. Antes, resolve as tentativas anteriores do mesmo carrinho e cria
 * a transação com o carrinho travado (sem cobrança em dobro). Erro esperado volta como dado
 * (`{ error: true, message }`, em PT-BR): o endpoint do plugin trocaria qualquer
 * exceção por uma mensagem genérica em inglês.
 */
export const initiatePayment =
  (gateway: () => MercadoPagoGateway, checkoutDeps: () => CheckoutDeps): Initiate =>
  async ({ data, req }) => {
    const { payload } = req
    // O que este pedido mudar nas tentativas entra no histórico com esta origem.
    setPaymentSource(req, 'pagamento')
    // A chegada do pedido, marcada pelo envelope (initiateGuard.ts) antes de ler o corpo: a
    // tentativa só é criada até `ATTEMPT_CUTOFF_MS` depois dela.
    const receivedAt = arrivalOf(req, Date.now())
    // Referência da tentativa, não o id da transação: dev e o banco de teste usam as
    // mesmas credenciais do MP e geram os mesmos ids seriais.
    const reference = crypto.randomUUID()
    let transactionID: number | undefined
    let paymentSent = false // createPayment chamado: daqui em diante o pagamento pode existir
    let paymentCreated = false
    // A resposta da criação: se a gravação dela falhar, a resposta à tela ainda sai por ela.
    let created: PaymentResponse | undefined
    let method: 'pix' | 'card' | undefined
    // A recusa reservada no teto do cartão: fecha uma vez só, como recusa ou devolvida.
    let reservation: CardReservation | undefined
    // O desafio do 3DS (D-0039) sem uma URL do Mercado Pago que a tela possa abrir: a cliente
    // não o vê. Vai ao log, só com o id da tentativa.
    const alertNoChallengePage = (id: number | undefined) =>
      payload.logger.error({
        msg: 'ALERTA: desafio do 3DS sem URL do Mercado Pago: a cliente não o vê',
        transactionID: id,
      })
    const finishCard = async (refused: boolean): Promise<boolean> => {
      const open = reservation
      reservation = undefined
      return open === undefined ? false : finishCardAttempt(payload, open, refused)
    }
    try {
      const buyer = await buyerOf(req, data.cart.id)
      // O limite do pagamento também pela conta (o do IP fica no envelope, initiateGuard.ts).
      const accountLimit = await consumeAccountLimit(payload, 'paymentAccount', buyer.id)
      if (!accountLimit.ok) {
        // Como o do IP: o `Retry-After` e nada de cache (P-1195). O endpoint do plugin responde
        // 200 com o erro no corpo; o Payload junta estes cabeçalhos à resposta.
        req.responseHeaders ??= new Headers()
        req.responseHeaders.set('Retry-After', String(accountLimit.retryAfter))
        req.responseHeaders.set('Cache-Control', 'no-store')
        throw new PaymentError(TOO_MANY_REQUESTS, 429)
      }
      // Mensagem padrão só desta validação (o locale global do zod fica como está).
      const parsed = inputSchema.safeParse(req.data, { error: () => INVALID_INPUT })
      if (!parsed.success) throw new PaymentError(parsed.error.issues[0]?.message ?? INVALID_INPUT)
      const { payment, payer, contact, delivery } = parsed.data
      method = payment.method
      // Teto de recusas do cartão: pausado, nem o Turnstile nem o MP. O Pix segue.
      if (method === 'card' && !(await cardPaused(payload, req.headers, buyer.id)).ok) {
        throw cardPausedError()
      }
      // Turnstile antes de ler o carrinho e de falar com o MP: robô não gasta nada além disso.
      const deps = checkoutDeps()
      const human = await verifyTurnstile(parsed.data.turnstileToken, clientAddress(req.headers), {
        fetch: deps.fetch,
        secretKey: deps.turnstileSecret,
      })
      if (!human) throw new PaymentError(ROBOT, 403, { code: 'turnstile' })

      const { items, totalCents } = await cartCharge(req, data.cart)
      // Carrinho mudado em outra aba ou preço mudado no painel: a tela mostra o total novo
      // e pede para confirmar (como o `frete_mudou`), antes do frete e de mexer em qualquer Pix.
      if (totalCents !== parsed.data.seenProductsCents) {
        throw totalChanged(totalCents)
      }
      // Frete recotado com o CEP da entrega e todos os itens cobrados; recusado = nada gravado.
      const shipping = await shippingForCharge(
        req,
        {
          delivery,
          shipping: parsed.data.shipping,
          items: items.map(({ product, variant, quantity }) => ({
            produto: product,
            ...(variant ? { variacao: variant } : {}),
            quantidade: quantity,
          })),
        },
        deps.quote,
      )
      const { amountCents, installments, maxInstallments } = chargeFor(
        payment.method,
        totalCents,
        shipping.cents,
        payment.method === 'card' ? payment.installments : 1,
      )
      const client = gateway() // sem Access Token: para aqui, antes de criar a transação
      // Na loja no ar, a conta do MP conferida (não a de teste) antes de qualquer cobrança.
      await assertMercadoPagoAccount(payload, client)
      // A recusa reservada antes de qualquer cartão ir ao MP: pagamentos ao mesmo tempo não
      // passam do teto. O excesso só de pagamentos em curso pede para esperar (409).
      if (method === 'card') {
        const reserved = await reserveCardAttempt(payload, req.headers, buyer.id)
        if (!reserved.ok) throw reserved.paused ? cardPausedError() : inProgress(null)
        reservation = reserved.reservation
      }
      // Depois do frete (recusado não cancela o Pix que o cliente ainda pode pagar).
      const settled = await settlePreviousAttempts(req, data.cart.id, client)

      const transaction = await createAttempt(req, data.cart.id, settled, receivedAt, {
        customer: buyer.id,
        amount: amountCents,
        currency: 'BRL',
        cart: data.cart.id as number,
        // Retrato da compra: nome, variação e preço unitário de agora (editar o produto depois não muda).
        items: items.map(({ product, variant, quantity, title, variantTitle, unitCents }) => ({
          product,
          variant,
          quantity,
          title,
          variantTitle,
          unitPrice: unitCents,
        })),
        paymentMethod: 'mercadopago',
        // O meio pedido já na criação: se a resposta do MP não for gravada, a próxima
        // tentativa ainda sabe que esta era cartão (`isCard`). A resposta grava o do MP.
        mercadopago: {
          reference,
          paymentMethodId: payment.method === 'pix' ? 'pix' : payment.paymentMethodID,
          installments,
        },
        status: 'pending',
        // O `billingAddress` do plugin não é gravado: viria do navegador sem conferência, e o
        // checkout não o usa (o endereço conferido é o `delivery`).
        delivery,
        shipping,
        // Com o CPF do comprador (nota fiscal e etiqueta; só o admin o lê): no cartão, ao MP
        // vai o do titular, que pode ser outra pessoa.
        contact: { ...contact, cpf: payer.cpf },
        // O "Conferir" da tela acha esta tentativa pelo clique (`/checkout/tentativa`).
        checkoutClick: parsed.data.click,
        // Sem CPF: reabrir o Pix pendente (`/checkout/pix-aberto`) só com o mesmo checkout.
        checkoutFingerprint: checkoutFingerprint({
          contact,
          delivery,
          shipping,
          items,
        }),
      })
      transactionID = transaction.id

      const expiresAt =
        payment.method === 'pix'
          ? mercadoPagoDate(new Date(Date.now() + PAYMENT.pixExpirationMinutes * 60_000))
          : undefined
      const body = orderBody({
        reference,
        amountCents,
        installments,
        maxInstallments,
        items,
        shipping,
        contact,
        delivery,
        email: buyer.email,
        payment,
        payerCpf: payer.cpf,
      })
      // Chave de idempotência = referência: o SDK repete a mesma chamada com a mesma chave.
      paymentSent = true
      created = await client.createPayment(body, reference, {
        meliSessionId: parsed.data.deviceId,
      })
      paymentCreated = true // daqui em diante, erro (mesmo 4xx do Payload) não pode fechar a transação
      // Só se a identificação do aparelho chegou (ausente, vazia ou inválida = false; vazia
      // não vira cabeçalho, client.ts), nunca o valor: se a tela parar de mandá-la, o log mostra.
      const deviceIdSent = Boolean(parsed.data.deviceId)
      payload.logger.info({
        msg: 'Pagamento criado no Mercado Pago',
        transactionID: transaction.id,
        deviceId: deviceIdSent,
      })
      const paymentID = String(created.id)
      // Recusado ou cancelado já na resposta é final no MP: a transação fecha agora,
      // senão a próxima tentativa no carrinho a veria como cartão em análise.
      const closedAs = closedStatus(created)
      // Cartão recusado pelo MP: a reserva fica como a recusa; a que atinge o teto avisa da
      // pausa. O resto devolve a reserva.
      const pausedNow = await finishCard(closedAs === 'failed')

      // Só se ainda `pending`: se o webhook já pegou a transação, ele gravou o id e o
      // status dela; regravar aqui os desfaria.
      await updatePending(
        req,
        transaction.id,
        {
          ...(closedAs ? { status: closedAs } : {}),
          mercadopago: {
            paymentId: paymentID,
            paymentMethodId: created.payment_method_id,
            statusDetail: created.status_detail,
            ...(created.installments ? { installments: created.installments } : {}),
          },
        },
        created.status,
      )
      // O carrinho foi comprado por outra tentativa enquanto o MP criava este Pix (P-1155): a
      // fila daquela compra só cancela Pix com id gravado, e este ainda não tinha. O QR não vai
      // para a tela: cancelado aqui, "se der". Comprado por ESTA tentativa (o Pix pago e liquidado
      // pelo aviso antes de a criação voltar, item 1.9): aprovado, e a tela vai à Confirmação.
      if (
        payment.method === 'pix' &&
        !closedAs &&
        (await cartPurchased(req, data.cart.id as number, transaction.id))
      ) {
        if (await paidHere(req, transaction.id)) {
          return {
            message: 'Pagamento iniciado.',
            transactionID: transaction.id,
            paymentID,
            reference,
            status: 'approved',
          }
        }
        await cancelPurchasedPix(req, client, transaction.id, data.cart.id as number, created)
        throw new PaymentError(PURCHASED, 409)
      }

      // O Pix criado sem código ainda (P-1106): o MP o gera depois. A tela espera por ele pelo
      // estado da compra (a referência), com o prazo deste Pix; a resposta não traz QR.
      const pixGenerating = payment.method === 'pix' && created.awaiting_code === true
      if (pixGenerating) {
        payload.logger.info({ msg: 'Pix criado sem código', transactionID: transaction.id })
      }

      // O desafio do 3DS (D-0039) sem uma URL do Mercado Pago que a tela possa abrir: a cliente
      // não o vê, e a order vence em 40 min sem cobrar. Vai ao log, só com o id da tentativa, e
      // à tela sem a página (`desafio: {}`): ela não espera por ele (P-1190). A tentativa fica
      // aberta com o motivo: o próximo pagamento do carrinho cancela o desafio antes de cobrar.
      // A tradução só dá a URL com a order à espera do desafio (`fromOrder`).
      const challenge = challengeOf(created, () => alertNoChallengePage(transaction.id))

      const pix = created.point_of_interaction?.transaction_data
      return {
        message: 'Pagamento iniciado.',
        transactionID: transaction.id,
        paymentID,
        // A tela consulta o estado da compra por ela (`GET /checkout/estado?ref=`).
        reference,
        status: created.status,
        // Recusado: só a categoria do motivo (P-1132); a tela escolhe o texto por ela
        // (`refusalMessage`). O `status_detail` cru fica na tentativa.
        ...(closedAs ? { recusa: refusalKindOf(created.status_detail) } : {}),
        // Esta recusa pausou o cartão: a tela tira o formulário do cartão e oferece o Pix.
        ...(pausedNow ? { cartaoPausado: true } : {}),
        // O banco pede a confirmação da compra (3DS): a tela abre a página do desafio (sem
        // ela, `{}`: a tela não espera pelo desafio).
        ...(challenge ? { desafio: challenge } : {}),
        ...(pixGenerating ? { pixGerando: true, days: shippingDays(shipping) } : {}),
        ...(payment.method === 'pix' && pix
          ? {
              pix: {
                qrCode: pix.qr_code,
                qrCodeBase64: pix.qr_code_base64,
                ticketUrl: pix.ticket_url,
                expiresAt: created.date_of_expiration ?? expiresAt,
                // O valor que este Pix cobra: o QR o mostra, não o resumo da tela, que pode mudar
                // com o código ainda à vista (decisão do dono, 07/12/2026).
                totalCents: amountCents,
              },
              // O prazo gravado neste Pix (o da recotação, que pode ser menor que o visto): a tela
              // o grava, como no Pix reaberto, e o F5 confere com ele (nunca o cancela à toa).
              days: shippingDays(shipping),
            }
          : {}),
      }
    } catch (error) {
      // O MP recusou o pedido (`mercadoPagoRejected`): nada foi cobrado lá, a transação
      // fecha. Sem resposta definitiva (rede, tempo esgotado, 5xx, chave travada) o
      // pagamento pode existir: fica `pending` e o webhook a encontra pela referência
      // (`external_reference`, settle.ts).
      if (transactionID !== undefined && !paymentCreated && mercadoPagoRejected(error)) {
        try {
          // Só se ainda `pending` (P-1153): o webhook ou a conferência podem tê-la fechado.
          await updatePending(req, transactionID, { status: 'failed' })
        } catch (updateError) {
          // Não esconde o erro original: a transação fica pending e o log guarda os dois.
          payload.logger.error({
            msg: 'Falha ao marcar a transação como failed',
            transactionID,
            ...safeErrorFields(updateError),
          })
        }
      }
      // O 402 que o gateway não leu é o cartão recusado (client.ts): a reserva fica como a
      // recusa, e a que atinge o teto já responde a pausa.
      const known =
        paymentSent &&
        !paymentCreated &&
        (error as { status?: unknown })?.status === 402 &&
        (await finishCard(true))
          ? cardPausedError()
          : error
      if (known instanceof PaymentError) {
        const { status, message, code, details } = known
        return {
          error: true,
          status,
          message,
          ...(code ? { code } : {}),
          ...(details ? { details } : {}),
        }
      }
      // Sem dados do pagador nem detalhe do MP no log: só a transação, o nome e o código do erro.
      payload.logger.error({
        msg: paymentCreated
          ? 'Pagamento criado no Mercado Pago, mas não registrado na transação'
          : 'Falha ao criar pagamento no Mercado Pago',
        transactionID,
        ...safeErrorFields(error),
      })
      // Cartão criado no MP e a resposta não gravada aqui: a tentativa segue `pending`, sem o
      // id, e o estado da compra a acha pela referência. "Tente de novo" levaria a pagar 2×.
      // No Pix o cliente ainda não viu o QR, então pode tentar de novo sem risco.
      if (paymentCreated && method === 'card') {
        // O banco pediu o desafio do 3DS (nada cobrado ainda): a resposta de sempre, com a página
        // dele, para a cliente o concluir. Sem a página, nunca `desafio: {}` aqui: a tentativa
        // não gravou o id nem o motivo, e o próximo pagamento não cancelaria o desafio (a tela
        // espera, com "sendo confirmado", nunca "recebido").
        const challenge =
          created && !closedStatus(created)
            ? challengeOf(created, () => alertNoChallengePage(transactionID))
            : undefined
        if (created && challenge && 'url' in challenge) {
          return {
            message: 'Pagamento iniciado.',
            transactionID,
            paymentID: String(created.id),
            reference,
            status: created.status,
            desafio: challenge,
          }
        }
        // A tela espera por esta tentativa (`confirmando` + referência), como na recusa 409.
        // Recusado ou cancelado na resposta, nada foi cobrado: "sendo confirmado" (a tela mostra
        // a recusa quando o estado da compra a ler), nunca "recebido".
        return {
          error: true,
          status: 502,
          code: 'confirmando',
          details: { reference },
          transactionID,
          message:
            created && (closedStatus(created) || challenge)
              ? CONFIRMING
              : 'Seu pagamento foi recebido pelo Mercado Pago, mas houve uma falha ao registrá-lo aqui. Não pague de novo: o pedido será confirmado em instantes.',
        }
      }
      // Cartão sem resposta definitiva do MP: pode ter cobrado. Nunca "tente de novo"
      // (decisão do dono, 07/12/2026): "sendo confirmado", e a tela espera esta tentativa.
      if (method === 'card' && paymentSent && !mercadoPagoRejected(error)) {
        return {
          error: true,
          status: 502,
          message: CONFIRMING,
          code: 'confirmando',
          details: { reference },
        }
      }
      // O resto: Pix sem resposta do MP (o pagamento pode existir, mas o QR nunca foi visto;
      // repetir é seguro porque a próxima tentativa resolve esta antes de cobrar,
      // settlePreviousAttempts), a recusa do MP na criação (nada cobrado) e o erro antes de
      // chamar o MP (banco), que não deixou nada lá.
      return {
        error: true,
        status: 502,
        message:
          paymentSent && !paymentCreated && !mercadoPagoRejected(error)
            ? 'Não foi possível confirmar o pagamento. Aguarde um instante e tente de novo.'
            : 'Não foi possível iniciar o pagamento. Tente de novo.',
      }
    } finally {
      // A reserva que não virou recusa (erro antes do MP, sem resposta definitiva, aprovado) volta.
      await finishCard(false)
      // Cancelamento de Pix ou aviso ao dono que este pedido pôs na fila: sai logo depois da
      // resposta, como no webhook e no estado da compra (o agendador é a garantia).
      if (queuedPaymentWork(req)) kickPaymentQueue(payload)
    }
  }

/**
 * O desafio do 3DS da resposta (D-0039): a URL só vem com a order à espera dele, e só se for uma
 * página do Mercado Pago (`fromOrder`). À espera do desafio sem essa página, `{}` (a tela não
 * espera por ele, P-1190), e `noPage` avisa.
 */
const challengeOf = (
  created: PaymentResponse,
  noPage: () => void,
): { url: string } | Record<string, never> | undefined => {
  if (created.challenge_url) return { url: created.challenge_url }
  if (created.status_detail !== 'pending_challenge') return undefined
  noPage()
  return {}
}

/**
 * O carrinho já foi comprado (`purchasedAt`, gravado com a tentativa paga). Lido do banco agora.
 * A leitura falhou: segue como antes (o QR vai para a tela; se os 2 forem pagos, a liquidação
 * marca o pedido em dobro), com o erro no log.
 */
async function cartPurchased(
  req: PayloadRequest,
  cartID: number,
  transactionID: number,
): Promise<boolean> {
  try {
    const cart = await req.payload.db.findOne<Cart>({
      collection: 'carts',
      where: { id: { equals: cartID } },
      req,
    })
    return !cart || Boolean(cart.purchasedAt)
  } catch (error) {
    req.payload.logger.error({
      msg: 'Falha ao reler o carrinho depois de criar o Pix',
      transactionID,
      ...safeErrorFields(error),
    })
    return false
  }
}

/**
 * A tentativa foi paga e liquidada aqui (o aviso do MP chegou antes de a criação voltar). A
 * leitura falhou: não (segue o caminho do carrinho comprado, que não cobra de novo).
 */
async function paidHere(req: PayloadRequest, transactionID: number): Promise<boolean> {
  try {
    const tx = await req.payload.findByID({
      collection: 'transactions',
      id: transactionID,
      depth: 0,
      req,
    })
    return tx.status === 'succeeded'
  } catch (error) {
    req.payload.logger.error({
      msg: 'Falha ao reler a tentativa depois de criar o Pix',
      transactionID,
      ...safeErrorFields(error),
    })
    return false
  }
}

/**
 * Cancela no MP o Pix recém-criado num carrinho já comprado (o cliente nunca viu o QR). O
 * `cancelPix` aplica a resposta e manda ao log o que ficar aberto. Ficou aberto, ainda sendo
 * gerado (`created` sem código, P-1106: a API não o cancela agora) ou o banco falhou: a fila
 * tenta de novo (a tarefa `outrosPix` do carrinho, que lê este Pix pelo id já gravado). A
 * resposta não muda: o carrinho está comprado de qualquer jeito.
 */
async function cancelPurchasedPix(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  transactionID: number,
  cartID: number,
  created: PaymentResponse,
): Promise<void> {
  const { payload } = req
  try {
    const tx = await payload.findByID({
      collection: 'transactions',
      id: transactionID,
      depth: 0,
      req,
    })
    const result = await cancelPix(req, client, tx, created)
    if (result !== 'open' && result !== 'unsettled' && result !== 'generating') return
  } catch (error) {
    payload.logger.error({
      msg: 'Falha ao cancelar o Pix de um carrinho já comprado',
      transactionID,
      ...safeErrorFields(error),
    })
  }
  try {
    await payload.jobs.queue({
      task: OTHER_PIX_TASK,
      queue: PAYMENT_QUEUE,
      input: { cart: cartID, paid: transactionID },
    })
    markPaymentWork(req)
  } catch (error) {
    payload.logger.error({
      msg: 'ALERTA: Pix de um carrinho já comprado ficou aberto e não entrou na fila',
      transactionID,
      ...safeErrorFields(error),
    })
  }
}
