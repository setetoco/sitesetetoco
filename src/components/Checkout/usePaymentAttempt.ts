'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import { useRouter } from 'next/navigation'

import { cartSummary, type CartLineData } from '@/lib/cart/lines'
import { sameDeliveryChoice } from '@/lib/checkout/pendingValidity'
import { orderTotals } from '@/lib/payment'
import type { Cart } from '@/payload-types'

import { initiateCheckoutPayment, type InitiateInput, type InitiateOutcome } from './api'
import { markSent } from './attemptCheck'
import { sameShipping, useCheckoutState } from './CheckoutState'
import { BLOCKED, GENERIC, paymentRefusal, productsChangedMessage, ROBOT } from './paymentRefusal'
import { useAskLogin } from './useAskLogin'
import { useDeviceId } from './useDeviceId'
import { useTurnstile } from './useTurnstile'
import { TURNSTILE_ACTIONS } from '@/lib/turnstilePublic'

/**
 * O segredo do carrinho de convidado, que o provider do plugin grava no navegador (o
 * `useCart` não o expõe); o carrinho de conta não tem (`null`). Vai só ao `initiate`
 * (`InitiateInput.secret`).
 */
function cartSecret(): string | null {
  try {
    return localStorage.getItem('cart_secret')
  } catch {
    return null
  }
}

/**
 * O fim de uma tentativa de pagamento, igual para o Pix e o Cartão:
 * - `left`: a tela saiu para a Entrega (sem o CPF em memória, ou o servidor recusou a forma
 *   de envio, a Cidade ou a UF), ou o painel saiu da tela no meio da verificação anti-robô, ou a
 *   cliente trocou o frete enquanto o pedido ia (a recotação do frete antigo não vale mais).
 *   Nada foi cobrado e não há o que mostrar. Também o carrinho já comprado por uma compra da
 *   própria conta: a tela sai para a Confirmação dela;
 * - `answered`: o servidor criou o pagamento (o painel lê o `outcome`: o código do Pix, ou
 *   o status do cartão);
 * - `refused`: o que mostrar, e o passo (`step`) que o painel traduz no botão dele. Em
 *   `confirm`, o valor novo já está no resumo (o frete gravado, ou o carrinho lido de
 *   novo; `productsCents` é o total dos produtos que o servidor vai cobrar); em `cart`, o
 *   carrinho já foi lido de novo; em `wait`, a tela já espera pela tentativa em curso, se há
 *   uma (`watch.confirm`; `watched` diz se há essa espera); em `ongoing`, também, se o servidor a
 *   indicou (`watch.follow`; `watched` diz se há essa espera); em `lost`, a resposta se perdeu; em `paused`, o cartão
 *   está pausado pelo teto de recusas (D-0044); em `generating`, um Pix desta compra ainda sendo
 *   gerado (`pix_gerando`, P-1106): a tela confere a tentativa dele, se o servidor a indicou
 *   (paga → a Confirmação), sem que o fim dessa espera mude a mensagem; em `previous`, a tentativa
 *   anterior não confirmada (o 503 `conferindo_anterior`, P-1112): a tela já pergunta pelo
 *   pagamento anterior (`watch.awaitPrevious`), sem botão de pagar. Em `lost`, `wait` e
 *   `ongoing`, `click` é o código deste clique (o "Conferir" do Cartão pergunta por ele).
 */
export type AttemptEnd =
  | { kind: 'left' }
  | { kind: 'answered'; outcome: Extract<InitiateOutcome, { ok: true }> }
  | {
      kind: 'refused'
      step:
        | 'retry'
        | 'confirm'
        | 'cart'
        | 'wait'
        | 'ongoing'
        | 'generating'
        | 'lost'
        | 'paused'
        | 'previous'
      message: string
      productsCents?: number
      watched?: boolean
      click?: string
      /** Em `wait` e `ongoing`: a tentativa que o servidor indicou (a tela a espera). */
      reference?: string
      /**
       * Em `wait` e `ongoing`: a tentativa indicada é anterior a este clique (a recusa 409);
       * no 502 do cartão sem resposta, ela é a deste clique.
       */
      earlier?: boolean
    }

const retry = (message: string): AttemptEnd => ({ kind: 'refused', step: 'retry', message })

/** Quanto a tela espera o carrinho relido (o `refreshCart` do plugin não tem prazo). */
const REFRESH_TIMEOUT_MS = 10_000

/** O carrinho relido; sem resposta no prazo, como a falha (o que chegar depois ainda vale). */
const refreshWithin = (refreshCart: () => Promise<unknown>) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, REFRESH_TIMEOUT_MS)
    refreshCart()
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer)
        resolve()
      })
  })

/**
 * Uma tentativa de pagamento com o que a tela mostra (spec "Telas" 15 e 16), a parte igual
 * do "Gerar código Pix" e do "Pagar" do Cartão: o CPF da compradora em memória (sem ele, a
 * Entrega com o foco no CPF), um token novo do Turnstile, o `initiate` com a Entrega, o
 * frete visto, o total dos produtos do resumo e a identificação do aparelho, e a recusa do
 * servidor pela `paymentRefusal`. `container` é o lugar do desafio da Cloudflare.
 */
export function usePaymentAttempt({
  lines,
  turnstileSiteKey,
  watch,
}: {
  lines: CartLineData[]
  turnstileSiteKey: string
  /** A espera pela tentativa em curso e pelo pagamento anterior (`usePixWatch`). */
  watch: {
    /** `true` se há uma tentativa a esperar (a indicada, ou o código que saiu desta tela). */
    confirm: (message: string, reference?: string) => boolean
    follow: (reference: string) => void
    awaitPrevious: (cartID: number, message: string) => void
    forgetPrevious: () => void
    /** A Confirmação de uma compra (a tela sai para ela). */
    leave: (reference: string) => void
  }
}) {
  const { email, cpf, contact, delivery, shipping, save, readLatest, requestFocus } =
    useCheckoutState()
  const { cart, refreshCart } = useCart()
  const cartID = (cart as Cart | undefined)?.id
  const router = useRouter()
  const askLogin = useAskLogin()
  const { getToken, container, interactive } = useTurnstile(
    turnstileSiteKey,
    TURNSTILE_ACTIONS.payment,
  )
  const readDeviceId = useDeviceId()
  /** O total dos produtos que o resumo mostra: é ele que vai ao servidor. */
  const productsCents = cartSummary(lines).subtotalCents

  /**
   * `beforeSend` roda logo antes do pedido ao servidor (nada roda se a tentativa para antes), com
   * o código do clique que vai nele.
   * `waitTurn`: a vez desta tentativa (um pagamento por vez na tela), esperada depois do token
   * do Turnstile, que é pedido com o painel ainda na tela.
   */
  async function attempt(
    payment: InitiateInput['payment'],
    beforeSend?: (click: string) => void,
    waitTurn?: () => Promise<void>,
  ): Promise<AttemptEnd> {
    if (!cpf) {
      requestFocus('cpf')
      router.push('/checkout/entrega')
      return { kind: 'left' }
    }
    // O carrinho mudou de novo depois da marca do total: o resumo já mostra outro total, que o
    // servidor confere (diferente do dele → outro `total_mudou`, com a marca nova).
    const productsMark = readLatest().productsConfirm
    if (productsMark && productsMark.cents !== productsCents) save({ productsConfirm: null })
    const unconfirmed = toConfirm(payment.method)
    if (unconfirmed) return unconfirmed
    const turnstile = await getToken()
    if (turnstile.token === null) {
      // O painel saiu da tela no meio da verificação: nada foi enviado, nada a dizer.
      if (turnstile.reason === 'left') return { kind: 'left' }
      return retry(turnstile.reason === 'blocked' ? BLOCKED : ROBOT)
    }
    await waitTurn?.()
    // Enquanto esta tentativa esperava a vez, a outra (o Pix) pode ter recebido um frete ou um
    // total novo.
    const changedMeanwhile = toConfirm(payment.method)
    if (changedMeanwhile) return changedMeanwhile
    if (cartID === undefined || !email || !contact || !delivery || !shipping) return retry(GENERIC)
    // Este pagamento vai ao servidor: a espera do pagamento anterior (P-1112) não fala por ele.
    watch.forgetPrevious()
    // Um código por clique (G10a-2): fica na tentativa, e o "Conferir" pergunta por ele.
    const click = crypto.randomUUID()
    beforeSend?.(click)
    markSent(click)
    const outcome = await initiateCheckoutPayment({
      cartID,
      secret: cartSecret(),
      currency: 'BRL',
      payment,
      payer: { cpf },
      contact,
      delivery,
      // Sempre o frete do clique, o que a cliente viu: o servidor recusa se ele não bate mais,
      // e nunca cobra um frete que ela não confirmou (decisão do dono, 07/12/2026).
      shipping: {
        service: shipping.service,
        seenCents: shipping.seenCents,
        seenMaxDays: shipping.maxDays,
        seenChegaAte: shipping.chegaAte,
      },
      seenProductsCents: productsCents,
      deviceId: readDeviceId(),
      turnstileToken: turnstile.token,
      click,
    })
    // A escolha da Entrega do clique (o CEP e o frete): a resposta fala dela, não da de agora se
    // a cliente trocou o CEP ou o frete enquanto o pedido ia (P-1113).
    const clicked = { postalCode: delivery.postalCode, shipping }
    const latestChoice = () => {
      const latest = readLatest()
      return latest.delivery && latest.shipping
        ? { postalCode: latest.delivery.postalCode, shipping: latest.shipping }
        : null
    }
    if (outcome.ok) {
      // O prazo gravado no Pix gerado (o servidor aceita um prazo menor sem aviso): a tela grava o
      // mesmo, como no Pix reaberto, se o frete gravado ainda é o do clique, no mesmo CEP; senão o
      // F5 mandaria o prazo maior ao Pix aberto, que cancelaria este Pix.
      const now = readLatest().shipping
      if (
        outcome.days &&
        now &&
        sameShipping(now, shipping) &&
        sameDeliveryChoice(clicked, latestChoice())
      ) {
        save({ shipping: { ...now, ...outcome.days } })
      }
      return { kind: 'answered', outcome }
    }
    const refused = paymentRefusal(outcome)
    const { message } = refused
    switch (refused.action) {
      case 'confirm':
        if (refused.changed === 'shipping') {
          // A tela decide pelo frete gravado agora (decisões do dono, 07/12/2026):
          // - ainda o do clique → grava a recotação e pede "Confirmar";
          // - já a mesma recotação (outra tentativa, o Pix que respondeu enquanto esta esperava a
          //   vez, a gravou) → só pede "Confirmar";
          // - outro frete, escolhido na Entrega enquanto o pedido ia → a escolha nova fica e não
          //   há o que confirmar; o próximo clique cota o frete de agora.
          const requoted = {
            ...shipping,
            seenCents: refused.cents,
            ...refused.days,
            confirmMessage: message,
          }
          const latest = readLatest().shipping
          // O mesmo frete (serviço e valor) no mesmo CEP: o prazo gravado pode ser o do Pix que
          // esta tentativa esperou (o servidor aceita um prazo menor), sem a cliente ter trocado
          // nada. Com o CEP trocado no meio do "Pagar", a recotação é a do endereço antigo
          // (P-1113): o frete do CEP novo fica.
          if (sameDeliveryChoice(clicked, latestChoice())) {
            save({ shipping: requoted })
            return { kind: 'refused', step: 'confirm', message }
          }
          // A mesma recotação, gravada por outra tentativa: o "Confirmar" só se ela ainda espera
          // confirmação (a mensagem da marca); já confirmada, nada a dizer.
          if (sameShipping(latest, requoted) && latest?.confirmMessage) {
            return { kind: 'refused', step: 'confirm', message: latest.confirmMessage }
          }
          return { kind: 'left' }
        }
        // Marcado até o "Confirmar" dele (sobrevive ao F5 e à troca entre Pix e Cartão). O
        // resumo refeito pelo carrinho de agora (mudado em outra aba, preço novo), antes de
        // pedir o "Confirmar". Se ele não chegar, o painel não mostra o "Confirmar".
        save({ productsConfirm: { cents: refused.cents, message } })
        await refreshWithin(refreshCart)
        return { kind: 'refused', step: 'confirm', message, productsCents: refused.cents }
      case 'delivery': {
        // A recusa fala da forma de envio ou do endereço do clique. Trocados na Entrega enquanto
        // o pedido ia, ela não vale mais: a escolha nova fica, sem a mensagem velha (P-1113).
        const now = readLatest().delivery
        const stillRefused =
          refused.target === 'shipping'
            ? sameDeliveryChoice(clicked, latestChoice())
            : now?.postalCode === delivery.postalCode &&
              now[refused.target] === delivery[refused.target]
        if (!stillRefused) return { kind: 'left' }
        requestFocus({ field: refused.target, message })
        router.push('/checkout/entrega')
        return { kind: 'left' }
      }
      case 'login':
        askLogin()
        return { kind: 'left' }
      case 'bought':
        // Comprado por uma compra da própria conta (o cartão noutra aba, o Pix pago com o aviso
        // atrasado): a Confirmação dela, que concilia; nunca o carrinho vazio sem o pedido.
        watch.leave(refused.reference)
        return { kind: 'left' }
      case 'cart':
        // O carrinho de agora: se já foi comprado, o vigia da loja o tira do navegador
        // (`PurchasedCartWatch`); se não chegar, a mensagem e o "Voltar ao carrinho".
        await refreshWithin(refreshCart)
        return { kind: 'refused', step: 'cart', message }
      case 'wait': {
        const watched = watch.confirm(message, refused.reference)
        return {
          kind: 'refused',
          step: 'wait',
          message,
          watched,
          click,
          reference: refused.reference,
          earlier: outcome.status === 409,
        }
      }
      case 'ongoing':
        // A tentativa anterior, se o servidor a indicou, também é conferida (paga → a
        // Confirmação).
        if (refused.reference) watch.follow(refused.reference)
        return {
          kind: 'refused',
          step: 'ongoing',
          message,
          watched: refused.reference !== undefined,
          click,
          reference: refused.reference,
          earlier: outcome.status === 409,
        }
      case 'generating':
        // O Pix desta compra sendo gerado (P-1106): nada cobra até o código chegar. A tela confere
        // a tentativa dele (paga → a Confirmação); a mensagem é a do servidor.
        if (refused.reference) watch.follow(refused.reference)
        return { kind: 'refused', step: 'generating', message }
      case 'previous':
        // O pagamento anterior não confirmado (P-1112): nada cobrado agora; a tela pergunta à rota
        // do pagamento anterior, sem botão de pagar, com a mensagem do servidor.
        watch.awaitPrevious(cartID, message)
        return { kind: 'refused', step: 'previous', message }
      case 'lost':
        return { kind: 'refused', step: 'lost', message, click }
      case 'paused':
        // O cartão pausado pelo teto de recusas (D-0044): nada foi ao MP; o Pix segue.
        return { kind: 'refused', step: 'paused', message }
      case 'retry':
        return retry(message)
    }
  }

  /**
   * O frete ou o total dos produtos ainda sem "Confirmar" (as marcas do estado do checkout, que
   * sobrevivem ao F5 e à troca entre Pix e Cartão): a mensagem e "Confirmar", sem ir ao
   * servidor. O frete primeiro.
   */
  function toConfirm(method: InitiateInput['payment']['method']): AttemptEnd | null {
    const { shipping: now, productsConfirm } = readLatest()
    if (now?.confirmMessage)
      return { kind: 'refused', step: 'confirm', message: now.confirmMessage }
    if (!productsConfirm) return null
    const { cents } = productsConfirm
    // A marca sem mensagem (a tela viu o total mudar): o aviso com o total desta forma.
    const message = productsConfirm.message ?? productsChangedMessage(totalOf(method, cents))
    return { kind: 'refused', step: 'confirm', message, productsCents: cents }
  }

  /** O total desta forma com os produtos `cents` e o frete gravado (o do resumo dela). */
  function totalOf(method: InitiateInput['payment']['method'], cents: number): number {
    const totals = orderTotals(cents, readLatest().shipping?.seenCents ?? null)
    return method === 'pix' ? totals.pixCents : totals.totalCents
  }

  /**
   * O "Confirmar" da cliente para a mensagem `shown`: a marca (do frete ou do total) sai só se é
   * dela que a mensagem fala. Um "Confirmar" de outra mensagem (um frete anterior, por exemplo)
   * não tira a marca: o próximo clique mostra a de agora.
   */
  function confirmShown(shown: string) {
    const { shipping: now, productsConfirm } = readLatest()
    if (now?.confirmMessage === shown) save({ shipping: { ...now, confirmMessage: undefined } })
    // A marca sem mensagem: o aviso que uma das formas mostrou (o total do Pix ou do cartão).
    const productsShown = !productsConfirm
      ? []
      : productsConfirm.message
        ? [productsConfirm.message]
        : (['pix', 'card'] as const).map((method) =>
            productsChangedMessage(totalOf(method, productsConfirm.cents)),
          )
    if (productsShown.includes(shown)) save({ productsConfirm: null })
  }

  return { attempt, container, interactive, productsCents, cartID, confirmShown }
}
