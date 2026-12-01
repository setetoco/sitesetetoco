'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useEffectEvent, useId, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { cartSummary, type CartLineData } from '@/lib/cart/lines'
import type { CheckoutStatus } from '@/lib/checkout/contract'
import { formatBRL, LOCALE, TIME_ZONE } from '@/lib/locale'
import { orderTotals, PAYMENT } from '@/lib/payment'
import type { Cart } from '@/payload-types'
import { cn } from '@/utilities/cn'

import {
  fetchCheckoutStatus,
  initiateCheckoutPayment,
  type CheckoutStatusResult,
  type InitiateOutcome,
} from './api'
import { useCheckoutState } from './CheckoutState'
import { BLOCKED, GENERIC, paymentRefusal, ROBOT } from './paymentRefusal'
import { useDeviceId } from './useDeviceId'
import { useTurnstile } from './useTurnstile'

type PixCode = NonNullable<Extract<InitiateOutcome, { ok: true }>['pix']>

/** O Pix na tela: a tentativa (a Confirmação a lê pela `reference`) e o código. */
type ShownPix = { reference: string; pix: PixCode }

/**
 * O que a tela faz com a recusa: confirmar o valor novo, tentar de novo, voltar ao
 * carrinho, gerar outro código (o anterior venceu, foi cancelado ou recusado) ou só
 * esperar (o pagamento anterior está sendo confirmado: nenhum botão).
 */
type Problem = {
  message: string
  action: 'confirm' | 'retry' | 'cart' | 'renew' | 'wait'
  /** No `confirm` do `total_mudou`: o total dos produtos que o servidor vai cobrar. */
  productsCents?: number
  /** A mensagem é a do pagamento "sendo confirmado": acabada a espera, o que houve entra no lugar. */
  confirming?: true
}

/** O código que saiu da tela: o motivo, em 1 linha. */
const ENDED = {
  expirado: 'Este código Pix venceu. Gere um novo para pagar.',
  cancelado: 'Este código Pix foi cancelado. Gere um novo para pagar.',
  recusado: 'O pagamento deste código Pix não foi aprovado. Gere um novo para pagar.',
} as const
/** A referência que o servidor não conhece (400/404): a espera para. */
export const UNCHECKED = 'Não foi possível conferir o pagamento. Tente de novo.'

/**
 * Como a espera de uma tentativa em curso acabou sem confirmação: o estado final dela, ou
 * não conferida (`unchecked`: referência desconhecida, sem resposta ou o minuto passou).
 */
type Unconfirmed = keyof typeof ENDED | 'unchecked'
/** A tentativa em curso: a mensagem do `confirmando` (o `em_andamento` não tem) e o fim da espera. */
type Ongoing = { reference: string; until: string; message: string | null; end: Unconfirmed | null }
/** A espera da tentativa em curso acabou sem confirmação. */
const finished = (end: Unconfirmed) => (ongoing: Ongoing | null) => ongoing && { ...ongoing, end }

/** O botão de gerar pelo que houve antes (`cart` é o link do carrinho; `wait` não tem botão). */
const GENERATE_LABEL = {
  first: 'Gerar código Pix',
  confirm: 'Confirmar',
  retry: 'Tentar de novo',
  renew: 'Gerar novo código',
} as const

/** A espera pelo estado da compra: uma consulta a cada 5 s com a aba à vista. */
const WATCH_MS = 5_000
/** Por quanto tempo a tela confere um pagamento "sendo confirmado" antes de deixar tentar de novo. */
const CONFIRMING_MS = 60_000
/** O fim da espera por uma tentativa em curso, contado de agora. */
const confirmUntil = () => new Date(Date.now() + CONFIRMING_MS).toISOString()
/** O prazo da última consulta, na hora em que o código vence. */
const LAST_CHECK_MS = 10_000
/** O maior prazo do `setTimeout` (acima dele, dispara na hora). */
const MAX_TIMEOUT_MS = 2 ** 31 - 1

const timeFormatter = new Intl.DateTimeFormat(LOCALE, {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: TIME_ZONE,
})

/** "15:30" no fuso da loja; data fora do formato → `null` (a linha não aparece). */
function validUntil(expiresAt: string): string | null {
  const date = new Date(expiresAt)
  return Number.isNaN(date.getTime()) ? null : timeFormatter.format(date)
}

/** O segredo do carrinho de convidado (a chave que o plugin grava); carrinho de conta → `null`. */
export function cartSecret(): string | null {
  try {
    return localStorage.getItem('cart_secret')
  } catch {
    return null
  }
}

/**
 * O código gerado (`.pix-result` de checkout-pagamento.html): "Copiar código" com o
 * código num campo só leitura, o QR e a validade. No celular o botão vem antes do QR
 * (a pessoa paga no mesmo aparelho; é a ordem do DOM); a partir de `lg`, o QR antes.
 * Copiou: "Código copiado." à vista e anunciado. Sem área de transferência: o campo
 * recebe o foco com o código selecionado. Ao aparecer gerado agora, o foco vai ao
 * "Copiar código", que traz a validade como descrição.
 */
function PixResult({
  pix,
  pixCents,
  focusOnShow,
}: {
  pix: PixCode
  pixCents: number
  /** Só o código que o cliente acabou de gerar leva o foco (o reaberto ou o da volta à forma, não). */
  focusOnShow: boolean
}) {
  const id = useId()
  const copyRef = useRef<HTMLButtonElement>(null)
  const codeRef = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState('')
  const until = validUntil(pix.expiresAt)

  useEffect(() => {
    if (focusOnShow) copyRef.current?.focus()
  }, [focusOnShow])

  async function copy() {
    setCopied('')
    try {
      await navigator.clipboard.writeText(pix.qrCode)
      setCopied('Código copiado.')
    } catch {
      codeRef.current?.focus()
      codeRef.current?.select()
    }
  }

  return (
    <div data-slot="pix-result" className="flex flex-col items-start gap-3">
      <div className="w-full max-w-105">
        <div className="flex gap-2">
          <input
            ref={codeRef}
            type="text"
            readOnly
            value={pix.qrCode}
            aria-label="Código Pix copia e cola"
            className="min-h-11 min-w-0 flex-1 rounded-controle border border-borda-padrao bg-superficie-base px-3 text-xs text-texto-secundario"
          />
          <Button
            ref={copyRef}
            variant="primary"
            size="md"
            onClick={copy}
            aria-describedby={`${id}expire`}
            className="shrink-0 px-3.5 text-sm"
          >
            Copiar código
          </Button>
        </div>
        <p aria-live="polite" className="mt-1 min-h-[1lh] text-xs text-feedback-sucesso-texto">
          {copied}
        </p>
      </div>
      {/* `.pix-qr`: fundo branco e respiro, para o leitor do banco. O QR vem em base64 na
          resposta do pagamento: nada a otimizar (e o `StoreImage` é só para as fotos). */}
      {/* eslint-disable-next-line @next/next/no-img-element -- QR em base64 da resposta */}
      <img
        src={`data:image/png;base64,${pix.qrCodeBase64}`}
        alt={`QR Code do Pix de ${formatBRL(pixCents)}`}
        width={168}
        height={168}
        className="size-42 rounded-controle border border-borda-padrao bg-superficie-cartao p-2.5 lg:order-first"
      />
      <p id={`${id}expire`} className="text-xs text-texto-secundario">
        Este código vale por {PAYMENT.pixExpirationMinutes} minutos.
        {until ? ` Vale até ${until}` : null}
      </p>
    </div>
  )
}

/**
 * Espera pelo pagamento de uma tentativa (spec "Telas" 15; Servidor 7): o estado da
 * compra pela `reference`, a cada 5 s (a 1ª consulta já na hora com `now`), só com a
 * aba à vista (escondida, para; ao voltar, confere na hora), uma consulta por vez
 * (sair ou pausar aborta a que está no ar). Para em estado final:
 * - `pago`/`em_analise` → `paid`;
 * - `expirado`/`cancelado`/`recusado` → `ended` com o estado;
 * - 400/404 (referência que o servidor não conhece) → `lost`;
 * - sem conexão ou 503: segue no próximo ciclo, sem aviso.
 * No `until` a espera para e o estado é conferido uma última vez, com prazo de
 * 10 s: o Pix pago no último instante vai ao `paid`; expirado, cancelado ou recusado, ao
 * `ended` com o estado; qualquer outra resposta, ou nenhuma, ao `ended` sem estado
 * (`null`: o prazo passou).
 * Um `round` novo recomeça a espera (depois do `lost`) já com uma consulta.
 */
function useStatusWatch(
  watch: { reference: string; until: string; now: boolean } | null,
  round: number,
  on: {
    paid: (reference: string) => void
    ended: (state: keyof typeof ENDED | null) => void
    lost: () => void
  },
) {
  const paid = useEffectEvent((reference: string) => on.paid(reference))
  const ended = useEffectEvent((state: keyof typeof ENDED | null) => on.ended(state))
  const lost = useEffectEvent(() => on.lost())
  const reference = watch?.reference
  const until = watch?.until
  const now = round > 0 || watch?.now

  useEffect(() => {
    if (!reference || !until) return
    let controller: AbortController | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let clock: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const visible = () => document.visibilityState === 'visible'
    const pause = () => {
      clearTimeout(timer)
      controller?.abort()
    }
    const onVisibility = () => (visible() ? void check() : pause())
    const stop = () => {
      stopped = true
      pause()
      clearTimeout(clock)
      document.removeEventListener('visibilitychange', onVisibility)
    }

    const check = async () => {
      if (stopped) return
      pause()
      const current = (controller = new AbortController())
      let result: CheckoutStatusResult
      try {
        result = await fetchCheckoutStatus(reference, current.signal)
      } catch {
        return // abortada: quem abortou decide o próximo passo
      }
      if (stopped) return
      if (result.ok) {
        const { estado } = result.status
        if (estado === 'pago' || estado === 'em_analise') {
          stop()
          return paid(reference)
        }
        if (estado !== 'aguardando') {
          stop()
          return ended(estado)
        }
      } else if (result.httpStatus === 400 || result.httpStatus === 404) {
        stop()
        return lost()
      }
      if (visible()) timer = setTimeout(() => void check(), WATCH_MS)
    }

    // O relógio da espera: na hora marcada, a última consulta (aba à vista ou não).
    const expire = async () => {
      stop()
      const current = (controller = new AbortController())
      let estado: CheckoutStatus['estado'] | undefined
      const answered = fetchCheckoutStatus(reference, current.signal).then(
        (result) => {
          if (result.ok) estado = result.status.estado
        },
        () => undefined, // abortada
      )
      const deadline = new Promise<void>((resolve) => {
        clock = setTimeout(resolve, LAST_CHECK_MS)
      })
      await Promise.race([answered, deadline])
      clearTimeout(clock)
      // Abortada antes do prazo: a tela saiu, e a última consulta não decide mais nada.
      if (current.signal.aborted) return
      current.abort()
      if (estado === 'pago' || estado === 'em_analise') return paid(reference)
      ended(
        estado === 'expirado' || estado === 'cancelado' || estado === 'recusado' ? estado : null,
      )
    }
    const left = Date.parse(until) - Date.now()
    if (left <= MAX_TIMEOUT_MS) clock = setTimeout(() => void expire(), Math.max(0, left))

    document.addEventListener('visibilitychange', onVisibility)
    if (now) void check()
    else if (visible()) timer = setTimeout(() => void check(), WATCH_MS)
    return stop
  }, [reference, until, round, now])
}

/**
 * O Pix da tela do Pagamento e a espera pelo pagamento dele, para quem monta a tela
 * (a `PaymentStep`): a espera roda enquanto houver um código pagável, qualquer que
 * seja a forma marcada (o `PixPanel` só existe com o Pix marcado, e o código segue
 * valendo com o Cartão). Pago ou em análise → a Confirmação. Vencido, cancelado ou
 * recusado → o código sai e fica o motivo (`ended`), até outro código. Referência
 * desconhecida → a espera para (`lost`) até o `watchAgain`.
 *
 * A tentativa em curso (a recusa de uma tentativa nova, do Pix ou do Cartão) tem a
 * espera dela, na hora e a cada 5 s, por até 1 min. As duas esperas são independentes:
 * o código na tela segue conferido e vence pelo relógio dele, com ou sem tentativa em
 * curso. Da tentativa só vale o estado: o `pix` que o estado traga nunca entra na tela
 * (o QR de outra aba pode cobrar outro frete ou endereço). Confirmada → a Confirmação
 * dela; senão (outro estado final, referência desconhecida, o minuto passou) a espera
 * dela acaba, com o que houve em `unconfirmed` (até outra espera ou outro código), e o
 * painel deixa tentar de novo. Se ela é a do código na tela, uma consulta só: enquanto a
 * espera do código roda, é ela que a confere, no ritmo dele, e a da tentativa só conta o
 * minuto; o código saiu ou a espera dele parou, a da tentativa segue.
 * - `confirm(message, reference?)`, o `confirmando` ("sendo confirmado"): espera a
 *   `reference` do servidor ou, sem ela, a do código que saiu desta tela (o Pix pago no
 *   último instante; sem nenhum, nada a esperar), com a mensagem em `confirming` (os
 *   painéis a mostram sem nenhum botão de pagar). Acabada sem confirmação, o painel que
 *   guardou a mensagem a troca pelo que houve (`unconfirmed`);
 * - `follow(reference)`, o `em_andamento` (a tentativa anterior ainda sem resposta): a
 *   mesma espera, sem mensagem (o painel segue com a dele e "Tentar de novo").
 */
export function usePixWatch() {
  const router = useRouter()
  const [shown, setShown] = useState<ShownPix | null>(null)
  const [ended, setEnded] = useState<{ reference: string; message: string } | null>(null)
  const [ongoing, setOngoing] = useState<Ongoing | null>(null)
  const [lost, setLost] = useState(false)
  const [round, setRound] = useState(0)
  /** O código saiu com o foco no painel: o foco vai ao "Gerar novo código". */
  const endFocusRef = useRef(false)

  const paid = (reference: string) =>
    router.replace(`/checkout/confirmacao/${encodeURIComponent(reference)}`)
  /** A tentativa em curso com a espera ainda rodando. */
  const awaited = ongoing?.end ? null : ongoing
  /** A tentativa em curso é a do código na tela, e a espera dele, rodando, já a confere. */
  const covered = awaited !== null && awaited.reference === shown?.reference && !lost
  const coveredUntil = covered ? awaited.until : null

  // O código na tela.
  useStatusWatch(
    shown ? { reference: shown.reference, until: shown.pix.expiresAt, now: false } : null,
    round,
    {
      paid,
      // Sem estado final no vencimento (o servidor ainda diz "aguardando", ou nada): venceu.
      ended: (state) => {
        if (!shown) return
        endFocusRef.current = document.activeElement?.closest('[data-slot="pix-panel"]') != null
        setShown(null)
        setLost(false)
        setEnded({ reference: shown.reference, message: ENDED[state ?? 'expirado'] })
      },
      lost: () => setLost(true),
    },
  )
  // A tentativa em curso.
  useStatusWatch(
    awaited && !covered ? { reference: awaited.reference, until: awaited.until, now: true } : null,
    0,
    {
      paid,
      ended: (state) => setOngoing(finished(state ?? 'unchecked')),
      lost: () => setOngoing(finished('unchecked')),
    },
  )
  // A tentativa em curso conferida pela espera do código: aqui só o minuto dela.
  useEffect(() => {
    if (!coveredUntil) return
    const timer = setTimeout(
      () => setOngoing(finished('unchecked')),
      Date.parse(coveredUntil) - Date.now(),
    )
    return () => clearTimeout(timer)
  }, [coveredUntil])

  /** O código gerado ou reaberto entra na tela. */
  const show = useCallback((pix: ShownPix) => {
    setShown(pix)
    setEnded(null)
    setOngoing(null)
    setLost(false)
  }, [])
  const lastReference = ended?.reference
  const confirm = useCallback(
    (message: string, reference?: string) => {
      const target = reference ?? lastReference
      if (target) setOngoing({ reference: target, message, until: confirmUntil(), end: null })
      // Nada a esperar: a espera anterior, se já acabou, não fala por esta mensagem.
      else setOngoing((current) => (current?.end ? null : current))
    },
    [lastReference],
  )
  const follow = useCallback((reference: string) => {
    setOngoing({ reference, message: null, until: confirmUntil(), end: null })
  }, [])
  const watchAgain = useCallback(() => {
    setLost(false)
    setRound((value) => value + 1)
  }, [])
  /** O foco pedido pelo código que saiu, lido uma vez só. */
  const takeEndFocus = useCallback(() => {
    const focus = endFocusRef.current
    endFocusRef.current = false
    return focus
  }, [])

  return {
    shown,
    ended: ended?.message ?? null,
    confirming: awaited?.message ?? null,
    unconfirmed: ongoing?.end ?? null,
    lost,
    show,
    confirm,
    follow,
    watchAgain,
    takeEndFocus,
  }
}

/**
 * O painel do Pix na tela do Pagamento (spec "Telas" 15 e 16; `.pay-panel` do Pix em
 * checkout-pagamento.html):
 * - "Gerar código Pix" pede um token novo ao Turnstile e inicia o pagamento com o que a
 *   tela mostra (frete visto e total dos produtos sem o desconto) e a identificação do
 *   aparelho, se o script de segurança já a criou (`useDeviceId`); durante o envio o
 *   botão fica `aria-disabled` e um 2º clique não chama de novo. Sem o CPF em memória
 *   (o Pix reaberto não o pede): volta à Entrega com o foco no CPF;
 * - gerado: o código, o QR e a validade (`PixResult`), guardados por quem usa, com a
 *   espera pelo pagamento (`pix`, do `usePixWatch`: trocar de forma e voltar mostra o
 *   mesmo código). Vencido, cancelado ou recusado → o código sai, com o motivo em 1
 *   linha (anunciado uma vez) e "Gerar novo código" (o foco vai a ele se estava no
 *   painel); referência desconhecida → a espera para, com "Tentar de novo";
 * - recusa: a mensagem perto do botão, com o foco nela, e o que fazer:
 *   - `frete_mudou`/`total_mudou`: o resumo já mostra o valor novo (frete gravado no
 *     estado; carrinho lido de novo) e "Confirmar" gera de novo com ele, nunca antes. O
 *     total dos produtos que vai ao servidor é sempre o do resumo: se o carrinho não pôde
 *     ser lido de novo, ou não soma o total do servidor, não há "Confirmar" (mensagem de
 *     erro com "Tentar de novo");
 *   - `frete_indisponivel`/`endereco_cep`: volta à Entrega com a mensagem no CEP;
 *   - `itens` ou 409 sem `code` (estoque, preço, carrinho já comprado): "Voltar ao carrinho";
 *   - `confirmando` (o pagamento anterior está sendo confirmado): a mensagem, sem botão
 *     de gerar nem código, enquanto a tela confere a tentativa (`pix.confirming`, também
 *     a do Cartão); sem confirmação, o que houve no lugar da mensagem (o motivo do
 *     `ENDED`, ou o "não conferido"), anunciado sem mexer no foco, com "Tentar de novo";
 *   - `em_andamento` (a tentativa anterior ainda sem resposta): "Tentar de novo", e a
 *     tela também confere a tentativa, se o servidor a indicou;
 *   - Turnstile sem token (a verificação que nem carregou tem texto próprio, que diz o
 *     que fazer) ou recusado, `frete_fora`, `pix_cancelamento`, 503, sem conexão e o
 *     resto: "Tentar de novo".
 */
export function PixPanel({
  lines,
  turnstileSiteKey,
  pix,
}: {
  lines: CartLineData[]
  turnstileSiteKey: string
  /** O Pix na tela (gerado ou reaberto) e a espera dele, guardados por quem usa. */
  pix: ReturnType<typeof usePixWatch>
}) {
  const { shown, ended, lost, takeEndFocus } = pix
  const { email, cpf, contact, delivery, shipping, save, requestFocus } = useCheckoutState()
  const { cart, refreshCart } = useCart()
  const cartID = (cart as Cart | undefined)?.id
  const router = useRouter()
  const { getToken, container } = useTurnstile(turnstileSiteKey)
  const readDeviceId = useDeviceId()

  /** O total dos produtos que o resumo mostra: é ele que vai ao servidor. */
  const productsCents = cartSummary(lines).subtotalCents
  const { pixCents } = orderTotals(productsCents, shipping?.seenCents ?? null)

  const sendingRef = useRef(false)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  /** O código foi gerado neste painel agora (só ele leva o foco ao aparecer). */
  const [fresh, setFresh] = useState(false)
  const messageRef = useRef<HTMLParagraphElement>(null)
  const actionRef = useRef<HTMLButtonElement>(null)

  // A recusa leva o foco à mensagem.
  useEffect(() => {
    if (problem) messageRef.current?.focus()
  }, [problem])
  // O código saiu com o foco no painel: o foco vai ao "Gerar novo código".
  useEffect(() => {
    if (ended && takeEndFocus()) actionRef.current?.focus()
  }, [ended, takeEndFocus])

  /** Uma tentativa: o resultado é o código gerado ou a recusa a mostrar. */
  async function attempt(): Promise<Problem | null> {
    if (!cpf) {
      requestFocus('cpf')
      router.push('/checkout/entrega')
      return null
    }
    const turnstile = await getToken()
    if (turnstile.token === null) {
      return { message: turnstile.reason === 'blocked' ? BLOCKED : ROBOT, action: 'retry' }
    }
    if (cartID === undefined || !email || !contact || !delivery || !shipping) {
      return { message: GENERIC, action: 'retry' }
    }
    const outcome = await initiateCheckoutPayment({
      cartID,
      secret: cartSecret(),
      currency: 'BRL',
      customerEmail: email,
      payment: { method: 'pix' },
      payer: { cpf },
      contact,
      delivery,
      shipping: { service: shipping.service, seenCents: shipping.seenCents },
      seenProductsCents: productsCents,
      deviceId: readDeviceId(),
      turnstileToken: turnstile.token,
    })
    if (outcome.ok) {
      if (!outcome.pix) return { message: GENERIC, action: 'retry' }
      pix.show({ reference: outcome.reference, pix: outcome.pix })
      setFresh(true)
      return null
    }
    const refused = paymentRefusal(outcome)
    const { message } = refused
    switch (refused.action) {
      case 'confirm':
        if (refused.changed === 'shipping') {
          save({ shipping: { ...shipping, seenCents: refused.cents } })
          return { message, action: 'confirm' }
        }
        // O resumo refeito pelo carrinho de agora (mudado em outra aba, preço novo), antes
        // de pedir o "Confirmar". Se ele não chegar, não há "Confirmar" (ver `refusal`).
        await refreshCart().catch(() => undefined)
        return { message, action: 'confirm', productsCents: refused.cents }
      case 'delivery':
        requestFocus({ field: 'postalCode', message })
        router.push('/checkout/entrega')
        return null
      case 'cart':
        return { message, action: 'cart' }
      case 'wait':
        // Enquanto a tela confere o pagamento anterior, o "Tentar de novo" não aparece.
        pix.confirm(message, refused.reference)
        return { message, action: 'retry', confirming: true }
      case 'ongoing':
        // A tentativa anterior, se o servidor a indicou, também é conferida (paga → a
        // Confirmação), com o "Tentar de novo" à vista.
        if (refused.reference) pix.follow(refused.reference)
        return { message, action: 'retry' }
      case 'retry':
        return { message, action: 'retry' }
    }
  }

  async function generate() {
    if (sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    try {
      setProblem(await attempt())
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  /** A espera do "sendo confirmado" deste painel acabou sem confirmação: o que houve. */
  const unconfirmed =
    problem?.confirming && pix.unconfirmed
      ? pix.unconfirmed === 'unchecked'
        ? UNCHECKED
        : ENDED[pix.unconfirmed]
      : null
  /**
   * O que há a dizer sem código na tela: o pagamento sendo confirmado, a recusa (a do
   * "sendo confirmado", acabada a espera, com o que houve no lugar da mensagem), ou o
   * motivo do código que saiu. O "Confirmar" do `total_mudou` só aparece com o resumo já
   * no total que o servidor vai cobrar; com outro, "Tentar de novo" (que manda o do
   * resumo, e o servidor confere outra vez).
   */
  const refusal: Problem | null =
    problem?.productsCents !== undefined && problem.productsCents !== productsCents
      ? { message: GENERIC, action: 'retry' }
      : problem && unconfirmed
        ? { ...problem, message: unconfirmed }
        : problem
  const view: Problem | null = pix.confirming
    ? { message: pix.confirming, action: 'wait' }
    : (refusal ?? (ended ? { message: ended, action: 'renew' } : null))
  const label =
    view?.action === 'cart' || view?.action === 'wait'
      ? null
      : GENERATE_LABEL[view?.action ?? 'first']
  /**
   * O que o leitor ouve sem o foco mudar (a espera que parou, o código que saiu, o fim da
   * espera do "sendo confirmado"): só o que está à vista, nada enquanto a mensagem da
   * tentativa sendo confirmada o cobre.
   */
  const said = shown ? (lost ? UNCHECKED : '') : (unconfirmed ?? ended ?? '')
  const notice = pix.confirming ? '' : said

  return (
    <div data-slot="pix-panel" className="grid justify-items-start gap-3.5">
      {/* Uma tentativa sendo confirmada (a do Cartão, por exemplo): a mensagem no lugar do código. */}
      {shown && !pix.confirming ? (
        <>
          <PixResult
            key={shown.reference}
            pix={shown.pix}
            pixCents={pixCents}
            focusOnShow={fresh}
          />
          {lost ? (
            <div className="grid justify-items-start gap-2">
              <p className="flex items-start gap-1.5 text-sm text-pretty text-feedback-erro-texto">
                <Icon name="alert" className="mt-0.5 shrink-0" />
                <span>{UNCHECKED}</span>
              </p>
              <Button variant="secondary" size="md" onClick={pix.watchAgain}>
                Tentar de novo
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <>
          {view ? (
            <p
              ref={messageRef}
              tabIndex={-1}
              className={cn(
                'flex items-start gap-1.5 text-sm text-pretty',
                view.action === 'confirm' || view.action === 'wait'
                  ? 'text-feedback-aviso-texto'
                  : 'text-feedback-erro-texto',
              )}
            >
              <Icon name="alert" className="mt-0.5 shrink-0" />
              <span>{view.message}</span>
            </p>
          ) : null}
          {view?.action === 'cart' ? (
            <Button asChild variant="secondary" size="md">
              <Link href="/carrinho">Voltar ao carrinho</Link>
            </Button>
          ) : label ? (
            <Button
              ref={actionRef}
              variant="highlight"
              size="lg"
              pending={sending}
              onClick={generate}
              className="w-full sm:w-auto"
            >
              {label}
            </Button>
          ) : null}
        </>
      )}
      {/* Desde o 1º desenho, para o anúncio sair (docs/design.md, Formulários 6). */}
      <p data-slot="pix-notice" aria-live="polite" className="sr-only">
        {notice}
      </p>
      {/* O desafio da Cloudflare, se ela pedir interação (sem ela, nada aparece). */}
      <div ref={container} className="empty:hidden" />
    </div>
  )
}
