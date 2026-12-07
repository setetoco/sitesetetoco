'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useId, useRef, useState } from 'react'

import { openCartFresh } from '@/components/Cart/purchasedCart'
import { Button } from '@/components/ui/button'
import type { CartLineData } from '@/lib/cart/lines'
import { formatBRL, LOCALE, TIME_ZONE } from '@/lib/locale'
import { orderTotals, PAYMENT } from '@/lib/payment'

import type { InitiateOutcome } from './api'
import { CardAlert } from './CardAlert'
import { useCheckoutState } from './CheckoutState'
import {
  CARD_SENDING,
  CONFIRMING_WAIT_MS,
  EARLIER_NOT_DONE_PIX,
  GENERIC,
  LOST,
  NOT_CHARGED,
  SLOW_SEND_MS,
  STILL_PROCESSING,
} from './paymentRefusal'
import { usePaymentAttempt } from './usePaymentAttempt'
import { useStatusWatch } from './useStatusWatch'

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
  /** A tela espera uma tentativa por esta mensagem: acabada a espera, o que houve entra no lugar. */
  awaited?: true
  /**
   * A tentativa esperada é uma anterior que o servidor indicou (409 com referência), não o código
   * que saiu desta tela: o fim dela sem cobrar não é de nenhum código Pix daqui.
   */
  earlier?: true
}

/** O código que saiu da tela: o motivo, em 1 linha. */
const ENDED = {
  expirado: 'Este código Pix venceu. Gere um novo para pagar.',
  cancelado: 'Este código Pix foi cancelado. Gere um novo para pagar.',
  recusado: 'O pagamento deste código Pix não foi aprovado. Gere um novo para pagar.',
  // fechada sem nada no Mercado Pago: não é recusa (texto do dono, 07/12/2026)
  sem_cobranca: NOT_CHARGED,
} as const
/** A referência que o servidor não conhece (400/404): a espera para. */
const UNCHECKED = 'Não foi possível conferir o pagamento. Tente de novo.'

/**
 * Como a espera de uma tentativa em curso acabou sem confirmação: o estado final dela, ou
 * não conferida (`unchecked`: referência desconhecida, sem resposta ou a espera passou).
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

/** O fim da espera por uma tentativa em curso, contado de agora (`CONFIRMING_WAIT_MS`). */
const confirmUntil = () => new Date(Date.now() + CONFIRMING_WAIT_MS).toISOString()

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
    <div data-slot="pix-result" className="flex w-full min-w-0 flex-col items-start gap-3">
      <div className="w-full max-w-105">
        <div className="flex gap-2">
          <input
            ref={codeRef}
            type="text"
            readOnly
            value={pix.qrCode}
            aria-label="Código Pix copia e cola"
            className="min-h-11 min-w-0 flex-1 rounded-controle border border-borda-enfase bg-superficie-base px-3 text-xs text-texto-secundario"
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
 * Espera pelo pagamento de uma tentativa (spec "Telas" 15; Servidor 7), pelo
 * `useStatusWatch`. Para em estado final:
 * - `pago`/`em_analise` → `paid`;
 * - `expirado`/`cancelado`/`recusado`/`sem_cobranca` → `ended` com o estado;
 * - 400/404 (referência que o servidor não conhece) → `lost`.
 * No `until`, a última consulta: o Pix pago no último instante vai ao `paid`; expirado,
 * cancelado, recusado ou sem cobrança, ao `ended` com o estado; qualquer outra resposta, ou nenhuma,
 * ao `ended` sem estado (`null`: o prazo passou).
 */
function usePaymentWatch(
  watch: { reference: string; until: string; now: boolean } | null,
  round: number,
  on: {
    paid: (reference: string) => void
    ended: (state: keyof typeof ENDED | null) => void
    lost: () => void
  },
) {
  useStatusWatch(watch, round, {
    status: ({ estado }, reference) => {
      if (estado === 'pago' || estado === 'em_analise') {
        on.paid(reference)
        return true
      }
      if (estado === 'aguardando') return false
      on.ended(estado)
      return true
    },
    expired: (status, reference) => {
      const estado = status?.estado
      if (estado === 'pago' || estado === 'em_analise') return on.paid(reference)
      on.ended(
        estado === 'expirado' ||
          estado === 'cancelado' ||
          estado === 'recusado' ||
          estado === 'sem_cobranca'
          ? estado
          : null,
      )
    },
    lost: on.lost,
  })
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
 * espera dela, na hora e a cada 5 s, por até 2 min 30 s (`CONFIRMING_WAIT_MS`). As duas esperas são independentes:
 * o código na tela segue conferido e vence pelo relógio dele, com ou sem tentativa em
 * curso. Da tentativa só vale o estado: o `pix` que o estado traga nunca entra na tela
 * (o QR de outra aba pode cobrar outro frete ou endereço). Confirmada → a Confirmação
 * dela; senão (outro estado final, referência desconhecida, a espera passou) a espera
 * dela acaba, com o que houve em `unconfirmed` (até outra espera ou outro código): o Pix
 * deixa tentar de novo; o Cartão, com uma recusa de verdade, também, e sem notícia mostra a
 * resposta perdida e "Conferir". Se ela é a do código na tela, uma consulta só: enquanto a
 * espera do código roda, é ela que a confere, no ritmo dele, e a da tentativa só conta o
 * prazo; o código saiu ou a espera dele parou, a da tentativa segue.
 * - `confirm(message, reference?)`, o `confirmando` ("sendo confirmado"): espera a
 *   `reference` do servidor ou, sem ela, a do código que saiu desta tela (o Pix pago no
 *   último instante; sem nenhum, nada a esperar), com a mensagem em `confirming` (os
 *   painéis a mostram sem nenhum botão de pagar). Acabada sem confirmação, o painel que
 *   guardou a mensagem a troca pelo que houve (`unconfirmed`);
 * - `follow(reference)`, o `em_andamento` (a tentativa anterior ainda sem resposta): a
 *   mesma espera, sem mensagem (o painel segue com a dele: no Pix, "Tentar de novo"; no
 *   Cartão, nenhum botão enquanto ela é conferida).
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
  /** O "Gerar" em voo: com ele, outro "Gerar" não roda, e o "Pagar" do Cartão espera por ele (`idle`). */
  const sendingRef = useRef<Promise<void> | null>(null)
  const [sending, setSending] = useState(false)
  /** O "Gerar" sem resposta passou de `SLOW_SEND_MS` ("Ainda processando"). */
  const [slow, setSlow] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  /** A recusa ainda não levou o foco (chegou agora, ou com o painel fora da tela). */
  const problemFocusRef = useRef(false)

  const paid = (reference: string) =>
    router.replace(`/checkout/confirmacao/${encodeURIComponent(reference)}`)
  /** A tentativa em curso com a espera ainda rodando. */
  const awaited = ongoing?.end ? null : ongoing
  /** A tentativa em curso é a do código na tela, e a espera dele, rodando, já a confere. */
  const covered = awaited !== null && awaited.reference === shown?.reference && !lost
  const coveredUntil = covered ? awaited.until : null

  // O código na tela.
  usePaymentWatch(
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
  usePaymentWatch(
    awaited && !covered ? { reference: awaited.reference, until: awaited.until, now: true } : null,
    0,
    {
      paid,
      ended: (state) => setOngoing(finished(state ?? 'unchecked')),
      lost: () => setOngoing(finished('unchecked')),
    },
  )
  // A tentativa em curso conferida pela espera do código: aqui só o prazo dela.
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
  /**
   * Um envio por vez: com outro em voo (também o de um painel que já saiu da tela), nada
   * roda. A recusa que ele der fica aqui (`problem`), para o painel que estiver na tela.
   */
  const send = useCallback(async (run: () => Promise<Problem | null>) => {
    if (sendingRef.current) return
    setSending(true)
    const slowTimer = setTimeout(() => setSlow(true), SLOW_SEND_MS)
    const sending = (async () => {
      try {
        const found = await run()
        problemFocusRef.current = found !== null
        setProblem(found)
      } finally {
        clearTimeout(slowTimer)
        sendingRef.current = null
        setSending(false)
        setSlow(false)
      }
    })()
    sendingRef.current = sending
    await sending
  }, [])
  /** Resolve quando nenhum "Gerar" estiver em voo (na hora, se não há): o "Pagar" espera por ele. */
  const idle = useCallback(
    () => sendingRef.current?.catch(() => undefined) ?? Promise.resolve(),
    [],
  )
  /** Outra tentativa começou (o "Pagar" do Cartão): a recusa guardada do Pix já não fala por agora. */
  const forgetProblem = useCallback(() => setProblem(null), [])
  /** O foco pedido pela recusa que ninguém viu ainda, lido uma vez só. */
  const takeProblemFocus = useCallback(() => {
    const focus = problemFocusRef.current
    problemFocusRef.current = false
    return focus
  }, [])
  /** O foco pedido pelo código que saiu, lido uma vez só. */
  const takeEndFocus = useCallback(() => {
    const focus = endFocusRef.current
    endFocusRef.current = false
    return focus
  }, [])

  return {
    shown,
    /** Alguma espera roda: o código na tela, conferido, ou a tentativa em curso. */
    watching: (shown !== null && !lost) || awaited !== null,
    ended: ended?.message ?? null,
    confirming: awaited?.message ?? null,
    unconfirmed: ongoing?.end ?? null,
    lost,
    /** O "Gerar" em envio, e a recusa do último (o painel sai da tela com o Cartão marcado). */
    sending,
    slow,
    problem,
    forgetProblem,
    send,
    idle,
    show,
    confirm,
    follow,
    watchAgain,
    takeProblemFocus,
    takeEndFocus,
  }
}

/**
 * O painel do Pix na tela do Pagamento (spec "Telas" 15 e 16; `.pay-panel` do Pix em
 * checkout-pagamento.html):
 * - "Gerar código Pix" pede um token novo ao Turnstile e inicia o pagamento com o que a
 *   tela mostra (frete visto e total dos produtos sem o desconto) e a identificação do
 *   aparelho, se o script de segurança já a criou (`useDeviceId`); durante o envio o
 *   botão fica `aria-disabled` e um 2º clique não chama de novo, também depois de trocar
 *   de forma e voltar: o envio e a recusa dele são guardados com o Pix (`pix.send`,
 *   `pix.problem`), e a recusa segue à vista na volta, sem levar o foco de novo (a que
 *   chegou com o painel fora da tela leva o foco na volta). Sem o CPF em memória
 *   (o Pix reaberto não o pede): volta à Entrega com o foco no CPF;
 * - com o "Pagar" do Cartão em envio (um pagamento por vez na tela): o aviso do envio no
 *   lugar do botão e do código, até a resposta dele;
 * - gerado: o código, o QR e a validade (`PixResult`), guardados por quem usa, com a
 *   espera pelo pagamento (`pix`, do `usePixWatch`: trocar de forma e voltar mostra o
 *   mesmo código). Vencido, cancelado, recusado ou sem cobrança → o código sai, com o motivo em 1
 *   linha (anunciado uma vez) e "Gerar novo código" (o foco vai a ele se estava no
 *   painel); referência desconhecida → a espera para, com "Tentar de novo";
 * - recusa: a mensagem perto do botão, com o foco nela, e o que fazer:
 *   - `frete_mudou`/`total_mudou`: o resumo já mostra o valor novo (frete gravado no
 *     estado, com o prazo da cotação nova quando o servidor o manda; carrinho lido de novo) e "Confirmar" gera de novo com ele, nunca antes. O
 *     total dos produtos que vai ao servidor é sempre o do resumo: se o carrinho não pôde
 *     ser lido de novo, ou não soma o total do servidor, não há "Confirmar" (mensagem de
 *     erro com "Tentar de novo");
 *   - `frete_indisponivel`/`endereco_cep`: volta à Entrega com a mensagem no CEP;
 *   - `itens` ou 409 sem `code` (estoque, preço, carrinho já comprado): o carrinho é lido
 *     de novo (comprado, a guarda o tira do navegador e abre o `/carrinho` vazio, com o
 *     aviso) e fica "Voltar ao carrinho";
 *   - `confirmando` (o pagamento anterior está sendo confirmado): a mensagem, sem botão
 *     de gerar nem código, enquanto a tela confere a tentativa (`pix.confirming`, também
 *     a do Cartão); sem confirmação, o que houve no lugar da mensagem (o motivo do
 *     `ENDED`, ou o "não conferido"), anunciado sem mexer no foco, com "Tentar de novo";
 *   - `em_andamento` (a tentativa anterior ainda sem resposta): "Tentar de novo", e a
 *     tela também confere a tentativa, se o servidor a indicou (sem confirmação, o que
 *     houve no lugar da mensagem, como no `confirmando`);
 *   - Turnstile sem token (a verificação que nem carregou tem texto próprio, que diz o
 *     que fazer) ou recusado, `frete_fora`, `pix_cancelamento`, 503, sem conexão e o
 *     resto: "Tentar de novo".
 */
export function PixPanel({
  lines,
  turnstileSiteKey,
  pix,
  card,
}: {
  lines: CartLineData[]
  turnstileSiteKey: string
  /** O Pix na tela (gerado ou reaberto) e a espera dele, guardados por quem usa. */
  pix: ReturnType<typeof usePixWatch>
  /**
   * O envio do Cartão (`useCardSend`): a recusa que ele guarda sai quando o Pix vai ao
   * servidor; com ele em voo (`paying`), o Pix não gera nem mostra código; com a resposta
   * dele perdida (`lost`, até o "Conferir" concluir), a mesma mensagem do Cartão.
   */
  card: { forget: () => void; paying: boolean; lost: boolean }
}) {
  const { shown, ended, lost, problem, takeProblemFocus, takeEndFocus } = pix
  const { shipping } = useCheckoutState()
  const { attempt, container, productsCents } = usePaymentAttempt({
    lines,
    turnstileSiteKey,
    watch: pix,
  })
  const { pixCents } = orderTotals(productsCents, shipping?.seenCents ?? null)

  /** O código foi gerado neste painel agora (só ele leva o foco ao aparecer). */
  const [fresh, setFresh] = useState(false)
  const messageRef = useRef<HTMLParagraphElement>(null)
  const actionRef = useRef<HTMLButtonElement>(null)

  // A recusa leva o foco à mensagem uma vez: ao chegar ou, se chegou com o painel fora da
  // tela, quando ele volta; a que o cliente já viu, não. Com o Cartão em envio, a mensagem à
  // vista é o aviso dele: o foco espera a recusa aparecer.
  const cardPaying = card.paying
  useEffect(() => {
    if (problem && !cardPaying && takeProblemFocus()) messageRef.current?.focus()
  }, [problem, cardPaying, takeProblemFocus])
  // O código saiu com o foco no painel: o foco vai ao "Gerar novo código".
  useEffect(() => {
    if (ended && takeEndFocus()) actionRef.current?.focus()
  }, [ended, takeEndFocus])

  /** Uma tentativa (`usePaymentAttempt`): o resultado é o código gerado ou a recusa a mostrar. */
  async function generateOnce(): Promise<Problem | null> {
    // A recusa que o Cartão guardou é de antes desta tentativa, que vai ao servidor agora.
    const end = await attempt({ method: 'pix' }, card.forget)
    if (end.kind === 'left') return null
    if (end.kind === 'answered') {
      const { reference, pix: code } = end.outcome
      if (!code) return { message: GENERIC, action: 'retry' }
      pix.show({ reference, pix: code })
      setFresh(true)
      return null
    }
    const { message, productsCents: cents } = end
    switch (end.step) {
      case 'confirm':
        return {
          message,
          action: 'confirm',
          ...(cents === undefined ? {} : { productsCents: cents }),
        }
      case 'cart':
        return { message, action: 'cart' }
      case 'wait':
        // Enquanto a tela confere o pagamento anterior, o "Tentar de novo" não aparece. Sem a
        // referência do servidor, a espera é do código que saiu desta tela (não é anterior).
        return {
          message,
          action: 'retry',
          awaited: true,
          ...(end.earlier && end.reference ? { earlier: true } : {}),
        }
      case 'ongoing':
        // A tentativa anterior, se o servidor a indicou, também é conferida, com o "Tentar
        // de novo" à vista; acabada sem confirmação, o que houve entra no lugar da mensagem.
        return {
          message,
          action: 'retry',
          ...(end.watched ? { awaited: true } : {}),
          ...(end.watched && end.earlier ? { earlier: true } : {}),
        }
      // Resposta perdida: o QR nunca foi visto, então tentar de novo não paga 2 vezes (o
      // servidor confere a tentativa anterior antes de cobrar).
      case 'lost':
      case 'retry':
        return { message, action: 'retry' }
    }
  }

  const generate = () => pix.send(generateOnce)

  /** A espera pela tentativa em curso deste painel acabou sem confirmação: o que houve. */
  const unconfirmed =
    problem?.awaited && pix.unconfirmed
      ? pix.unconfirmed === 'unchecked'
        ? UNCHECKED
        : // a anterior acabou sem cobrar: nenhum código Pix daqui (dono, 07/12/2026); o "sem
          // cobrança" tem o texto dele
          problem.earlier && pix.unconfirmed !== 'sem_cobranca'
          ? EARLIER_NOT_DONE_PIX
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
    : card.paying
      ? { message: card.lost ? LOST : CARD_SENDING, action: 'wait' }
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
  const notice = pix.confirming || card.paying ? '' : said

  return (
    <div data-slot="pix-panel" className="grid justify-items-start gap-3.5">
      {/* Uma tentativa sendo confirmada (a do Cartão, por exemplo) ou o Cartão em envio: a mensagem no lugar do código. */}
      {shown && !pix.confirming && !card.paying ? (
        <>
          <PixResult
            key={shown.reference}
            pix={shown.pix}
            pixCents={pixCents}
            focusOnShow={fresh}
          />
          {lost ? (
            <div className="grid justify-items-start gap-2">
              <CardAlert className="text-pretty">{UNCHECKED}</CardAlert>
              <Button variant="secondary" size="md" onClick={pix.watchAgain}>
                Tentar de novo
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <>
          {view ? (
            <CardAlert
              ref={messageRef}
              focusable
              tone={
                // o "sem cobrança" e o fim da tentativa anterior nunca têm cara de recusa (dono,
                // 07/12/2026)
                view.action === 'confirm' ||
                view.action === 'wait' ||
                view.message === NOT_CHARGED ||
                view.message === EARLIER_NOT_DONE_PIX
                  ? 'warning'
                  : 'error'
              }
              className="text-pretty"
            >
              {view.message}
            </CardAlert>
          ) : null}
          {view?.action === 'cart' ? (
            <Button asChild variant="secondary" size="md">
              <Link href="/carrinho" onClick={openCartFresh}>
                Voltar ao carrinho
              </Link>
            </Button>
          ) : label ? (
            <Button
              ref={actionRef}
              variant="highlight"
              size="lg"
              pending={pix.sending}
              onClick={generate}
              className="w-full sm:w-auto"
            >
              {label}
            </Button>
          ) : null}
        </>
      )}
      {/* O envio que passa de 10 s: o cliente não fecha a página no meio (texto do dono). A
          região existe desde o 1º desenho, vazia e fora da vista (`sr-only`, nunca `hidden`, que a
          tiraria da árvore de acessibilidade), para o anúncio sair (Formulários 6). */}
      <p
        data-slot="pix-slow"
        role="status"
        className="text-sm text-pretty text-texto-secundario empty:sr-only"
      >
        {pix.slow ? STILL_PROCESSING : ''}
      </p>
      {/* Desde o 1º desenho, para o anúncio sair (docs/design.md, Formulários 6). */}
      <p data-slot="pix-notice" aria-live="polite" className="sr-only">
        {notice}
      </p>
      {/* O desafio da Cloudflare, se ela pedir interação (sem ela, nada aparece). */}
      <div ref={container} className="empty:hidden" />
    </div>
  )
}
