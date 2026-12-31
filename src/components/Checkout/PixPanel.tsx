'use client'

import { TurnstileSlot } from '@/components/Turnstile/TurnstileSlot'
import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'

import { openCartFresh } from '@/components/Cart/purchasedCart'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { cartSummary, type CartLineData } from '@/lib/cart/lines'
import { orderTotals, PIX_EXPIRY_MARGIN_MS } from '@/lib/payment'
import { CARD_PAUSE_SECONDS, type RefusalKind } from '@/lib/checkout/cardMessages'
import type { CheckoutStatus } from '@/lib/checkout/contract'
import { UNANSWERED_RECHECK_MS } from '@/lib/checkout/deadline'
import type { Cart } from '@/payload-types'
import { useAuth } from '@/providers/Auth'
import { usePageBusy, useWatchedPurchase } from '@/providers/Auth/pageBusy'

import { fetchOpenPix, fetchSignedInID, type InitiateOutcome } from './api'
import { CardAlert } from './CardAlert'
import { openConfirmation, reopenConfirmation } from './openConfirmation'
import {
  CARD_SENDING,
  CONFIRMING_WAIT_MS,
  EARLIER_NOT_DONE_PIX,
  GENERIC,
  LOST,
  NOT_CHARGED,
  productsChangedMessage,
  SLOW_SEND_MS,
  STILL_PROCESSING,
  UNFOCUSED_SAY_MS,
} from './paymentRefusal'
import { PixResult } from './PixResult'
import { useCheckoutState } from './CheckoutState'
import { usePaymentAttempt } from './usePaymentAttempt'
import { useAskLogin } from './useAskLogin'
import { usePreviousWatch } from './usePreviousWatch'
import { useStatusWatch } from './useStatusWatch'

type PixCode = NonNullable<Extract<InitiateOutcome, { ok: true }>['pix']>

/**
 * O Pix na tela: a tentativa (a Confirmação a lê pela `reference`) e o código. `created`: o
 * código que a resposta do "Gerar" trouxe agora (só ele diz a duração cheia; o reaberto e o que
 * chegou depois, não: item 2.5 da auditoria). `arrived`: o código do Pix que a tela viu sendo
 * gerado, chegado pelo estado da compra (P-1106). `ready`: o "Código Pix pronto." ainda no aviso
 * (o código gerado agora ou chegado; o reaberto, não).
 */
type ShownPix = { reference: string; pix: PixCode; created?: true; arrived?: true; ready?: true }

/** O mesmo Pix, sem o "Código Pix pronto." no aviso. */
function withoutReady({ reference, pix, created, arrived }: ShownPix): ShownPix {
  return {
    reference,
    pix,
    ...(created ? { created } : {}),
    ...(arrived ? { arrived } : {}),
  }
}

/** O Pix criado sem código que a tela espera (P-1106): a tentativa e até quando. */
type Generating = { reference: string; until: string }

/**
 * O que a tela faz com a recusa: confirmar o valor novo, tentar de novo, voltar ao
 * carrinho, gerar outro código (o anterior venceu, foi cancelado ou recusado) ou só
 * esperar (o pagamento anterior está sendo confirmado: nenhum botão).
 */
type Problem = {
  message: string
  action: 'confirm' | 'retry' | 'cart' | 'renew' | 'wait' | 'check' | 'reload'
  /** No `confirm` do `total_mudou`: o total dos produtos que o servidor vai cobrar. */
  productsCents?: number
  /** A tela espera uma tentativa por esta mensagem: acabada a espera, o que houve entra no lugar. */
  awaited?: true
  /**
   * A tentativa esperada é uma anterior que o servidor indicou (409 com referência), não o código
   * que saiu desta tela: o fim dela sem cobrar não é de nenhum código Pix daqui.
   */
  earlier?: true
  /**
   * O "sendo confirmado" sem nada a esperar (P-2095): o "Conferir" pergunta pelo pagamento
   * anterior do carrinho (`awaitPrevious`), não pela espera que já acabou.
   */
  checkCart?: true
  /** O "pagamento anterior em andamento" (P-2095): cor de aviso, como no Cartão. */
  ongoing?: true
  /** Um Pix desta compra sendo gerado (`pix_gerando`, P-1106): espera, em cor de aviso. */
  generating?: true
  /**
   * O 503 do pagamento anterior (P-1112): quem fala é a espera dele (`previousView`); sem ela (o
   * "Tentar de novo" do Cartão a tirou), nada fica no lugar.
   */
  previous?: true
}

/** O código que saiu da tela: o motivo, em 1 linha. */
const ENDED = {
  expirado: 'Este código Pix venceu. Gere um novo para pagar.',
  cancelado: 'Este código Pix foi cancelado. Gere um novo para pagar.',
  recusado: 'O pagamento deste código Pix não foi aprovado. Gere um novo para pagar.',
  // fechada sem nada no Mercado Pago: não é recusa (texto do dono, 07/12/2026)
  sem_cobranca: NOT_CHARGED,
} as const
/**
 * O código que venceu na tela, nos 2 min da folga (item 2.1; texto do dono, cartão de
 * 17/12/2026): a maioria só deixou vencer (o botão gera outro; o servidor cancela este antes),
 * e quem pagou no último instante vai à Confirmação sozinha, porque a tela segue conferindo.
 */
const OVERDUE = 'Este código Pix venceu. Se você já pagou, a confirmação aparece aqui em instantes.'
/** Os motivos que mandam gerar um código novo ("Gere um novo para pagar."). */
const RENEW: ReadonlySet<string> = new Set([ENDED.expirado, ENDED.cancelado, ENDED.recusado])
/**
 * Outra conta entrou neste navegador (outra aba) com o código na tela (P-2073; texto 1 do dono):
 * nunca "gere um novo" a quem pode ter pago. O "Atualizar" abre a tela da conta de agora.
 */
const ACCOUNT_CHANGED =
  'A conta mudou neste navegador. Se você já pagou, não pague de novo: entre na sua conta para ver o pedido.'
/** A referência que o servidor não conhece (400/404), sem código na tela: a espera para. */
const UNCHECKED = 'Não foi possível conferir o pagamento. Tente de novo.'
/**
 * A mesma espera parada, ao lado de um código que ainda vale (texto 4 do dono): em cor de
 * aviso, nunca de falha do pagamento, e sem pedir outro código a quem pode ter pago.
 */
const NOT_CHECKED_NOW =
  'Não conseguimos conferir o pagamento agora. Se você já pagou, não pague de novo.'
/** O Pix criado sem código ainda (P-1106): a tela busca o código (texto do dono, 17/12/2026). */
const GENERATING = 'Gerando seu código Pix. Isso leva alguns segundos. Não feche esta página.'
/** O código do Pix que estava sendo gerado chegou: só para o leitor de tela (texto do dono). */
const READY = 'Código Pix pronto.'
/** Quanto tempo o "Código Pix pronto." fica no aviso: o bastante para o leitor o pegar. */
const ARRIVED_SAID_MS = 3_000
/**
 * Quanto a tela espera o código do Pix sendo gerado (decisão B do dono, 17/12/2026): sem ele, a
 * Confirmação da referência, que segue consultando ("Gerando seu código Pix…").
 */
const GENERATING_WAIT_MS = 90_000

/**
 * Como a espera de uma tentativa em curso acabou sem confirmação: o estado final dela, ou
 * não conferida (`unchecked`: referência desconhecida, sem resposta ou a espera passou).
 */
type Unconfirmed = keyof typeof ENDED | 'unchecked'
/** A tentativa em curso: a mensagem do `confirmando` (o `em_andamento` não tem) e o fim da espera. */
type Ongoing = {
  reference: string
  until: string
  message: string | null
  end: Unconfirmed | null
  /** No `recusado`, a categoria do motivo que o servidor mandou (o texto do Cartão). */
  refusal?: RefusalKind
  /**
   * No `recusado` do cartão pausado (`cartaoPausado`): quando a pausa certamente acabou, contado
   * de quando a tela soube (a recusa tardia pausou antes disso).
   */
  pausedUntil?: string
}
/**
 * A espera do pagamento anterior (P-1112, o 503 `conferindo_anterior`): o carrinho que a rota
 * `/checkout/anterior` confere, a mensagem do servidor, até quando a tela pergunta, a volta do
 * "Conferir" (`round`) e como acabou (`livre`: pode pagar; `conferindo`: sem resposta que deixe
 * pagar no fim da espera).
 */
type Previous = {
  cartID: number
  message: string
  until: string
  round: number
  end: 'livre' | 'conferindo' | null
}

/** A espera da tentativa em curso acabou sem confirmação. */
const finished =
  (end: Unconfirmed, refusal?: RefusalKind, paused?: boolean) => (ongoing: Ongoing | null) =>
    ongoing && {
      ...ongoing,
      end,
      ...(refusal ? { refusal } : {}),
      ...(paused
        ? { pausedUntil: new Date(Date.now() + CARD_PAUSE_SECONDS * 1000).toISOString() }
        : {}),
    }

/** O botão de gerar pelo que houve antes (`cart` é o link do carrinho; `wait` não tem botão). */
const GENERATE_LABEL = {
  first: 'Gerar código Pix',
  confirm: 'Confirmar',
  retry: 'Tentar de novo',
  renew: 'Gerar novo código',
} as const

/** O maior prazo do `setTimeout` (acima dele, dispara na hora). */
const MAX_TIMEOUT_MS = 2 ** 31 - 1

/**
 * Até quando o código na tela é conferido: a validade mais a folga do servidor
 * (`PIX_EXPIRY_MARGIN_MS`; item 2.1 da auditoria: o Pix pago nos últimos segundos aparece
 * aprovado um instante depois). Validade ilegível: ela mesma (o relógio não a conta).
 */
const watchedUntil = (expiresAt: string) => {
  const at = Date.parse(expiresAt)
  return Number.isNaN(at) ? expiresAt : new Date(at + PIX_EXPIRY_MARGIN_MS).toISOString()
}

/** O fim da espera por uma tentativa em curso, contado de agora (`CONFIRMING_WAIT_MS`). */
const confirmUntil = () => new Date(Date.now() + CONFIRMING_WAIT_MS).toISOString()

/** Pago, em análise, em conferência ou já devolvido: a Confirmação diz o que houve. */
const seeConfirmation = (
  estado: CheckoutStatus['estado'] | undefined,
): estado is 'pago' | 'em_analise' | 'conferindo' | 'devolvido' =>
  estado === 'pago' || estado === 'em_analise' || estado === 'conferindo' || estado === 'devolvido'

/** O pedido pago e depois cancelado (vem com o código dele): cobrou, e a Confirmação diz. */
const cancelledOrder = (status: Pick<CheckoutStatus, 'estado' | 'pedido'> | null | undefined) =>
  status?.estado === 'cancelado' && status.pedido !== undefined

/**
 * Espera pelo pagamento de uma tentativa (spec "Telas" 15; Servidor 7), pelo
 * `useStatusWatch`. Para em estado final:
 * - `pago`/`em_analise`/`conferindo`/`devolvido`, e o `cancelado` com o código do pedido (pago e
 *   depois cancelado) → `paid` (a Confirmação diz o que houve);
 * - `aguardando`/`gerando` → segue esperando (o código deste Pix ainda vem, P-1106);
 * - `expirado`/`cancelado` com a `compra` da conta que pagou o carrinho → `paid` com ela;
 * - `expirado`/`cancelado`/`recusado`/`sem_cobranca` → `ended` com o estado;
 * - 400/404 (referência que o servidor não conhece) → `lost`;
 * - 401 (a conta saiu) → a Confirmação numa carga nova, que pede o login e volta à compra.
 * No `until`, a última consulta: o Pix pago no último instante vai ao `paid`; expirado,
 * cancelado, recusado ou sem cobrança, ao `ended` com o estado; outro estado, ao `ended` sem
 * estado (`null`: o prazo passou); nenhuma resposta (sem conexão, prazo, erro, limite), ao
 * `unanswered`, se quem usa o trata ("não sei" não é "venceu"), senão ao `ended` sem estado; a
 * referência desconhecida (400/404), ao `ended` sem estado.
 */
function usePaymentWatch(
  watch: { reference: string; until: string; now: boolean } | null,
  round: number,
  on: {
    paid: (reference: string) => void
    /** `paused`: o cartão recusado está pausado agora (`cartaoPausado`). */
    ended: (state: keyof typeof ENDED | null, refusal?: RefusalKind, paused?: boolean) => void
    unanswered?: () => void
    lost: () => void
    signedOut: (reference: string) => void
  },
) {
  useStatusWatch(watch, round, {
    status: (status, reference) => {
      const { estado, recusa, compra, cartaoPausado } = status
      if (seeConfirmation(estado) || cancelledOrder(status)) {
        on.paid(reference)
        return true
      }
      if (estado === 'aguardando' || estado === 'gerando') return false
      // Encerrado num carrinho que outra compra da conta pagou (o cartão noutra aba): a
      // Confirmação dela, nunca "gere um novo".
      if (compra) {
        on.paid(compra)
        return true
      }
      on.ended(estado, recusa, cartaoPausado)
      return true
    },
    expired: (status, reference, unanswered) => {
      if (unanswered && on.unanswered) return on.unanswered()
      const estado = status?.estado
      if (seeConfirmation(estado) || cancelledOrder(status)) {
        return on.paid(reference)
      }
      if (status?.compra) return on.paid(status.compra)
      on.ended(
        estado === 'expirado' ||
          estado === 'cancelado' ||
          estado === 'recusado' ||
          estado === 'sem_cobranca'
          ? estado
          : null,
        status?.recusa,
        estado === 'recusado' ? status?.cartaoPausado : undefined,
      )
    },
    lost: on.lost,
    signedOut: on.signedOut,
  })
}

/**
 * Espera pelo código do Pix criado sem ele (P-1106, item 1.1 da auditoria de 17/12/2026), pelo
 * `useStatusWatch` a cada 5 s, até o `until`:
 * - `gerando`, `aguardando` sem o `pix`, ou sem resposta (a leitura do Mercado Pago falhou ou está no
 *   ar: 503) → segue esperando;
 * - `aguardando` com o `pix` → `arrived` (o código entra na tela);
 * - `pago`/`em_analise`/`conferindo`/`devolvido`, e o `cancelado` com o código do pedido (pago e
 *   depois cancelado) → `paid` (a Confirmação diz o que houve);
 * - `expirado`/`cancelado` com a `compra` da conta que pagou o carrinho → `paid` com ela;
 * - `expirado`/`cancelado`/`recusado`/`sem_cobranca` → `ended` com o estado;
 * - 400/404 → `lost`; 401 → a Confirmação numa carga nova.
 * No `until`, a última consulta decide do mesmo jeito; sem o código nem um fim, a Confirmação da
 * referência (`paid`; decisão B do dono), que segue consultando.
 */
function useGeneratingWatch(
  generating: Generating | null,
  on: {
    arrived: (reference: string, code: PixCode) => void
    paid: (reference: string) => void
    ended: (reference: string, state: keyof typeof ENDED) => void
    lost: () => void
    signedOut: (reference: string) => void
  },
) {
  /** O que fazer com um estado lido: `true` se a espera acabou. */
  const decide = (status: CheckoutStatus, reference: string): boolean => {
    const { estado, pix: code } = status
    if (estado === 'gerando') return false
    if (estado === 'aguardando') {
      if (!code) return false
      on.arrived(reference, code)
      return true
    }
    if (seeConfirmation(estado) || cancelledOrder(status)) {
      on.paid(reference)
      return true
    }
    // Encerrado num carrinho que outra compra da conta pagou: a Confirmação dela.
    if (status.compra) {
      on.paid(status.compra)
      return true
    }
    on.ended(reference, estado)
    return true
  }
  useStatusWatch(generating && { ...generating, now: false }, 0, {
    status: decide,
    expired: (status, reference) => {
      if (!status || !decide(status, reference)) on.paid(reference)
    },
    lost: on.lost,
    signedOut: on.signedOut,
  })
}

/**
 * O Pix da tela do Pagamento e a espera pelo pagamento dele, para quem monta a tela
 * (a `PaymentStep`): a espera roda enquanto houver um código pagável, qualquer que
 * seja a forma marcada (o `PixPanel` só existe com o Pix marcado, e o código segue
 * valendo com o Cartão). Pago ou em análise → a Confirmação. Vencido, cancelado ou
 * recusado → o código sai e fica o motivo (`ended`), até outro código. Referência
 * desconhecida → a espera para (`lost`) até o `watchAgain`. Na validade pelo relógio, o código
 * sai da tela (`overdue`) e a espera segue pela folga do servidor (`PIX_EXPIRY_MARGIN_MS`, item
 * 2.1): pago nela → a Confirmação; no fim dela (ou com a referência desconhecida), "venceu".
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
 *
 * O pagamento anterior (P-1112, o 503 `conferindo_anterior`, do Pix ou do Cartão) tem a espera
 * dele (`usePreviousWatch`), pelo carrinho, na hora e a cada 5 s por até 2 min 30 s
 * (`CONFIRMING_WAIT_MS`): `awaitPrevious(cartID, message)` a começa, com a mensagem do servidor
 * em `previousWaiting` (os painéis a mostram sem nenhum botão de pagar); `comprado` → a
 * Confirmação da tentativa que comprou o carrinho (`openConfirmation`); `livre` → `previousEnd`
 * `livre` (o pagamento volta); no fim, sem `livre`, `previousEnd` `conferindo` (a resposta perdida
 * e "Conferir", que recomeça a espera: `checkPrevious`). Outro pagamento que vai ao servidor a
 * tira (`forgetPrevious`).
 */
export function usePixWatch() {
  const router = useRouter()
  const [shown, setShown] = useState<ShownPix | null>(null)
  /** O código que saiu, com o motivo; `reload`: a conta mudou, e o botão é o "Atualizar". */
  const [ended, setEnded] = useState<{
    reference: string
    message: string
    reload?: true
  } | null>(null)
  const [ongoing, setOngoing] = useState<Ongoing | null>(null)
  const [generating, setGenerating] = useState<Generating | null>(null)
  /** O Pix pago na própria criação (item 1.9): a tela está saindo para a Confirmação dele. */
  const [leaving, setLeaving] = useState(false)
  const [lost, setLost] = useState(false)
  /**
   * O código na tela que passou da validade (a referência dele): sai da tela, e a espera segue
   * pela folga (`watchedUntil`), com "venceu, se já pagou aparece aqui" no lugar dele (item 2.1).
   */
  const [overdue, setOverdue] = useState<string | null>(null)
  /** O código venceu com o foco no painel: o foco leva o "venceu" ao leitor. */
  const [overdueFocused, setOverdueFocused] = useState(false)
  /** O código venceu com o foco no painel: o foco vai à mensagem que fica no lugar. */
  const overdueFocusRef = useRef(false)
  /**
   * O código que saiu por não valer mais (`useOutdatedPix`): nunca volta à tela, nem depois do
   * "Confirmar" (com o mesmo valor, quando só o prazo mudou); a espera dele segue.
   */
  const [retired, setRetired] = useState<string | null>(null)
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
  const [previous, setPrevious] = useState<Previous | null>(null)

  /**
   * Pago (ou em análise, ou em conferência): a Confirmação. Até a tela sair, a guarda segura o
   * carrinho comprado, e o código na tela não vence (nada a gerar).
   */
  const paid = (reference: string) => {
    setLeaving(true)
    openConfirmation(router, reference)
  }
  /** O login já foi pedido (pela Confirmação ou pela Entrega). */
  const reopened = useRef(false)
  /**
   * A Confirmação que a conta que saiu foi abrir (P-2076): se a troca de página não acontece (a
   * cliente a cancela), o "Atualizar" a abre de novo, e a tela nunca fica parada sem botão.
   */
  const [signedOutTo, setSignedOutTo] = useState<string | null>(null)
  const askLogin = useAskLogin()
  /**
   * A conta saiu: a Confirmação pede o login. O código não vence aqui (ele pode já estar pago). Com 2
   * esperas, uma página só: a da 1ª que soube.
   */
  const signedOut = (reference: string) => {
    if (reopened.current) return
    reopened.current = true
    setLeaving(true)
    setSignedOutTo(reference)
    reopenConfirmation(reference)
  }
  /** A tentativa em curso com a espera ainda rodando. */
  const awaited = ongoing?.end ? null : ongoing
  /** A tentativa em curso é a do código na tela, e a espera dele, rodando, já a confere. */
  const covered = awaited !== null && awaited.reference === shown?.reference && !lost
  const coveredUntil = covered ? awaited.until : null

  /** O código na tela venceu: a espera dele segue só pela folga. */
  const late = shown !== null && overdue === shown.reference
  /** O código sai da tela, com o motivo. */
  const endShown = (state: keyof typeof ENDED) => {
    if (!shown) return
    endFocusRef.current = document.activeElement?.closest('[data-slot="pix-panel"]') != null
    setShown(null)
    setLost(false)
    setEnded({ reference: shown.reference, message: ENDED[state] })
  }
  const accountID = useAuth().user?.id
  /** A referência do código na tela, lida depois de uma espera (a conta deste navegador). */
  const shownReferenceRef = useRef<string | null>(null)
  /** O código vencido pelo relógio, lido depois de uma espera: a decisão é a de agora. */
  const overdueRef = useRef<string | null>(null)
  useEffect(() => {
    shownReferenceRef.current = shown?.reference ?? null
    overdueRef.current = overdue
  }, [shown, overdue])
  /**
   * A espera do código parou sem um fim (404, ou nada na última consulta): outra conta pode ter
   * entrado neste navegador, e o servidor responde a ela como ao que não existe (D-0093). Quem
   * sabe é o navegador (`/api/users/me`): outra conta → a frase dela, sem o código, com o
   * "Atualizar"; a mesma, nenhuma ou sem resposta → `otherwise`, como sempre.
   */
  const unlessAccountChanged = (reference: string, otherwise: () => void) => {
    void fetchSignedInID().then((now) => {
      // Outro código na tela (ou nenhum) enquanto a conta era lida: nada a decidir por este.
      if (shownReferenceRef.current !== reference) return
      if (typeof now !== 'number' || accountID === undefined || now === accountID) {
        otherwise()
        return
      }
      endFocusRef.current = document.activeElement?.closest('[data-slot="pix-panel"]') != null
      setShown(null)
      setLost(false)
      setEnded({ reference, message: ACCOUNT_CHANGED, reload: true })
    })
  }
  /**
   * O fim da folga sem resposta: a espera do código segue, até este novo fim, e assim por
   * diante até uma resposta.
   */
  const [recheck, setRecheck] = useState<{ reference: string; until: string } | null>(null)
  // O código na tela, até a validade mais a folga (e, sem resposta no fim dela, até o `recheck`).
  usePaymentWatch(
    shown
      ? {
          reference: shown.reference,
          until:
            recheck?.reference === shown.reference
              ? recheck.until
              : watchedUntil(shown.pix.expiresAt),
          now: false,
        }
      : null,
    round,
    {
      paid,
      unanswered: () => {
        if (!shown) return
        setRecheck({
          reference: shown.reference,
          until: new Date(Date.now() + UNANSWERED_RECHECK_MS).toISOString(),
        })
      },
      // Sem estado final no fim da folga (o servidor ainda diz "aguardando", ou nada): venceu,
      // salvo a conta trocada neste navegador.
      ended: (state) => {
        if (state || !shown) endShown(state ?? 'expirado')
        else unlessAccountChanged(shown.reference, () => endShown('expirado'))
      },
      // A referência desconhecida (ou de outra conta): vencido, nada mais a esperar, venceu;
      // senão a espera para, com "Tentar de novo".
      lost: () => {
        if (!shown) return
        const { reference } = shown
        // Lido depois da conta (até 10 s): venceu nesse meio, nada mais a esperar.
        const stop = () => (overdueRef.current === reference ? endShown('expirado') : setLost(true))
        unlessAccountChanged(reference, stop)
      },
      signedOut,
    },
  )
  // Na validade, o código sai da tela (ninguém o paga mais); a espera segue pela folga. Com a
  // referência sumida antes (a espera parou), nada mais a esperar: venceu (sem isso, a folga
  // esconderia o "Tentar de novo" e a tela ficaria sem botão).
  const reachExpiry = useEffectEvent((reference: string) => {
    // Já chegou vencido (`show`, P-1213): a mensagem já está no lugar, sem foco a levar.
    if (overdue === reference) return
    if (lost) {
      endShown('expirado')
      return
    }
    overdueFocusRef.current = document.activeElement?.closest('[data-slot="pix-panel"]') != null
    // O foco sai do código para a mensagem: o leitor a lê por ele, e o aviso não a repete. Com o
    // foco já numa mensagem (a da espera do cartão), o texto troca embaixo dele sem ser lido: o
    // aviso a diz.
    setOverdueFocused(document.activeElement?.closest('[data-slot="pix-result"]') != null)
    setOverdue(reference)
  })
  const shownReference = shown?.reference
  const shownExpiresAt = shown?.pix.expiresAt
  useEffect(() => {
    if (!shownReference || !shownExpiresAt || leaving) return
    const left = Date.parse(shownExpiresAt) - Date.now()
    if (Number.isNaN(left) || left > MAX_TIMEOUT_MS) return
    const timer = setTimeout(() => reachExpiry(shownReference), Math.max(0, left))
    return () => clearTimeout(timer)
  }, [shownReference, shownExpiresAt, leaving])
  // A tentativa em curso.
  usePaymentWatch(
    awaited && !covered ? { reference: awaited.reference, until: awaited.until, now: true } : null,
    0,
    {
      paid,
      ended: (state, refusal, paused) =>
        setOngoing(finished(state ?? 'unchecked', refusal, paused)),
      lost: () => setOngoing(finished('unchecked')),
      signedOut,
    },
  )
  /** O "Código Pix pronto." sai do aviso depois de lido (limpo ao sair da tela). */
  const arrivedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(arrivedTimer.current), [])
  // "Código Pix pronto." é dito uma vez: lido, sai do aviso (senão voltaria a cada vez que o
  // aviso esvazia e se enche de novo, como no "Tentar de novo" da consulta).
  const sayReady = useCallback((reference: string) => {
    clearTimeout(arrivedTimer.current)
    arrivedTimer.current = setTimeout(
      () =>
        setShown((now) => (now?.reference === reference && now.ready ? withoutReady(now) : now)),
      ARRIVED_SAID_MS,
    )
  }, [])
  // O Pix criado sem código (P-1106): o código chega pelo estado da compra.
  useGeneratingWatch(generating, {
    arrived: (reference, code) => {
      setGenerating(null)
      setShown({ reference, pix: code, arrived: true, ready: true })
      sayReady(reference)
    },
    paid,
    ended: (reference, state) => {
      endFocusRef.current = document.activeElement?.closest('[data-slot="pix-panel"]') != null
      setGenerating(null)
      // O Mercado Pago recusou o Pix que gerava: nenhum código foi visto (o genérico de sempre).
      if (state === 'recusado') {
        problemFocusRef.current = endFocusRef.current
        endFocusRef.current = false
        setProblem({ message: GENERIC, action: 'retry' })
        return
      }
      setEnded({ reference, message: ENDED[state] })
    },
    lost: () => {
      problemFocusRef.current = document.activeElement?.closest('[data-slot="pix-panel"]') != null
      setGenerating(null)
      setProblem({ message: UNCHECKED, action: 'retry' })
    },
    signedOut,
  })
  // O pagamento anterior (P-1112): comprado → a Confirmação (`paid`); livre → o pagamento volta;
  // no fim, sem `livre`, a resposta perdida e "Conferir".
  usePreviousWatch(previous && !previous.end ? previous : null, {
    answer: (read) => {
      if (read.estado === 'comprado') {
        paid(read.reference)
        return true
      }
      if (read.estado === 'conferindo') return false
      setPrevious((current) => current && { ...current, end: 'livre' })
      return true
    },
    expired: (read) => {
      if (read?.estado === 'comprado') return paid(read.reference)
      const end = read?.estado === 'livre' ? 'livre' : 'conferindo'
      setPrevious((current) => current && { ...current, end })
    },
    // Sem a referência de nenhuma compra: o login, pela Entrega, com o mesmo carrinho.
    signedOut: () => {
      if (reopened.current) return
      reopened.current = true
      askLogin()
    },
  })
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
  const show = useCallback(
    (pix: ShownPix, overdue = false) => {
      setShown(pix)
      if (pix.ready) sayReady(pix.reference)
      // Já vencido (o Pix reaberto no F5 dentro da folga, P-1213), pelo relógio do servidor
      // (`overdue`) ou pelo do aparelho: o código nunca aparece; o "venceu, se já pagou aparece
      // aqui" no lugar, e a espera segue pela folga (item 2.1).
      if (overdue || Date.parse(pix.pix.expiresAt) <= Date.now()) setOverdue(pix.reference)
      setGenerating(null)
      setEnded(null)
      setOngoing(null)
      setLost(false)
    },
    [sayReady],
  )
  /** O Pix criado sem código (P-1106): a tela espera o código dele (`GENERATING_WAIT_MS`). */
  const awaitCode = useCallback((reference: string) => {
    setShown(null)
    setGenerating({
      reference,
      until: new Date(Date.now() + GENERATING_WAIT_MS).toISOString(),
    })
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
      return target !== undefined
    },
    [lastReference],
  )
  const follow = useCallback((reference: string) => {
    setOngoing({ reference, message: null, until: confirmUntil(), end: null })
  }, [])
  const awaitPrevious = useCallback((cartID: number, message: string) => {
    setPrevious({ cartID, message, until: confirmUntil(), round: 0, end: null })
  }, [])
  /** O "Conferir" do fim da espera do pagamento anterior: pergunta de novo, por mais 2 min 30 s. */
  const checkPrevious = useCallback(() => {
    setPrevious(
      (current) =>
        current && { ...current, until: confirmUntil(), round: current.round + 1, end: null },
    )
  }, [])
  const forgetPrevious = useCallback(() => setPrevious(null), [])
  const watchAgain = useCallback(() => {
    setLost(false)
    setRound((value) => value + 1)
  }, [])
  /**
   * Um envio por vez: com outro em voo (também o de um painel que já saiu da tela), nada
   * roda. A recusa que ele der fica aqui (`problem`), para o painel que estiver na tela.
   */
  const send = useCallback(async (run: (sent: () => void) => Promise<Problem | null>) => {
    if (sendingRef.current) return
    setSending(true)
    // Os 10 s do "Ainda processando" contam do pedido ao servidor (`sent`), não do clique: com o
    // desafio do anti-robô à vista, nada foi ainda, e a frase competiria com a dele.
    let slowTimer: ReturnType<typeof setTimeout> | undefined
    const sent = () => {
      clearTimeout(slowTimer)
      slowTimer = setTimeout(() => setSlow(true), SLOW_SEND_MS)
    }
    const sending = (async () => {
      try {
        let found: Problem | null
        try {
          found = await run(sent)
        } catch {
          // O erro que ninguém esperava: nunca o botão de volta, mudo. "Tentar de novo" é
          // seguro no Pix: o servidor confere a tentativa anterior antes de cobrar.
          found = { message: GENERIC, action: 'retry' }
        }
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
  const retire = useCallback((reference: string) => setRetired(reference), [])
  /** Uma recusa da própria tela (o QR que não bate mais com o total): como a do envio, com o foco. */
  const raise = useCallback((found: Problem) => {
    problemFocusRef.current = true
    setProblem(found)
  }, [])
  /** O foco pedido pela recusa que ninguém viu ainda, lido uma vez só. */
  const takeProblemFocus = useCallback(() => {
    const focus = problemFocusRef.current
    problemFocusRef.current = false
    return focus
  }, [])
  /** O foco pedido pelo código que venceu, lido uma vez só. */
  const takeOverdueFocus = useCallback(() => {
    const focus = overdueFocusRef.current
    overdueFocusRef.current = false
    return focus
  }, [])
  usePageBusy(sending || leaving)
  useWatchedPurchase(generating?.reference ?? shown?.reference ?? awaited?.reference)
  /** O foco pedido pelo código que saiu, lido uma vez só. */
  const takeEndFocus = useCallback(() => {
    const focus = endFocusRef.current
    endFocusRef.current = false
    return focus
  }, [])

  return {
    shown,
    /** Alguma espera roda: o código na tela, conferido, o que está sendo gerado ou a tentativa em curso. */
    // O pagamento anterior também, até a rota dizer `livre` (sem resposta, pode ter cobrado).
    watching:
      (shown !== null && !lost) ||
      generating !== null ||
      awaited !== null ||
      leaving ||
      (previous !== null && previous.end !== 'livre'),
    /** O Pix criado sem código, à espera dele (P-1106). */
    generating: generating !== null,
    /** O código na tela venceu e segue conferido pela folga ("se já pagou, aparece aqui", item 2.1). */
    overdue: late,
    /** O "venceu" chegou ao leitor pelo foco (nada a anunciar de novo). */
    overdueFocused: late && overdueFocused,
    ended: ended?.message ?? null,
    /** A conta mudou neste navegador (P-2073): o "Atualizar" no lugar do "Gerar novo código". */
    endedReload: ended?.reload === true,
    confirming: awaited?.message ?? null,
    unconfirmed: ongoing?.end ?? null,
    /** A categoria da recusa em que a espera acabou (`unconfirmed` = `recusado`). */
    unconfirmedRefusal: ongoing?.end ? ongoing.refusal : undefined,
    /** O fim da pausa do cartão em que a espera acabou (`recusado` com o cartão pausado). */
    unconfirmedPausedUntil: ongoing?.end === 'recusado' ? ongoing.pausedUntil : undefined,
    lost,
    /** O "Gerar" em envio, e a recusa do último (o painel sai da tela com o Cartão marcado). */
    sending,
    slow,
    problem,
    forgetProblem,
    raise,
    retired,
    retire,
    send,
    idle,
    show,
    awaitCode,
    /** O Pix pago na própria criação (o `initiate` aprovado, item 1.9): a Confirmação dele. */
    leave: paid,
    /** A tela está saindo para a Confirmação do Pix pago na criação: nada a gerar. */
    leaving,
    /** A conta saiu, e a tela foi à Confirmação numa carga nova: o "Atualizar" a abre de novo. */
    reopenSignedOut: signedOutTo ? () => reopenConfirmation(signedOutTo) : null,
    confirm,
    follow,
    watchAgain,
    /** A mensagem do 503 `conferindo_anterior` enquanto a tela pergunta pelo pagamento anterior. */
    previousWaiting: previous && !previous.end ? previous.message : null,
    /** Como a espera do pagamento anterior acabou: `livre` ou `conferindo` (sem resposta). */
    previousEnd: previous?.end ?? null,
    awaitPrevious,
    checkPrevious,
    forgetPrevious,
    takeProblemFocus,
    takeEndFocus,
    takeOverdueFocus,
  }
}

type CheckoutShippingState = ReturnType<typeof useCheckoutState>['shipping']
type ProductsConfirmState = ReturnType<typeof useCheckoutState>['productsConfirm']

/**
 * O código na tela não vale mais como pagável (decisão do dono, 07/12/2026: nunca dois totais
 * à vista): cobra outro valor que o total de agora (o frete recotado, o carrinho mudado em outra
 * aba) ou há uma marca de "não confirmado" do total de agora (com ela nenhum código novo sai,
 * então o da tela é de antes da recotação, mesmo com o mesmo valor: só o prazo mudou).
 */
function pixOutdated(
  shown: ShownPix | null,
  productsCents: number,
  shipping: CheckoutShippingState,
  productsConfirm: ProductsConfirmState,
): boolean {
  if (!shown) return false
  // A marca do total só fala pelo total do resumo: gravada antes de o carrinho ser relido (o
  // `total_mudou`), ou de outro total (o carrinho mudou de novo), não esconde nada sozinha.
  if (shipping?.confirmMessage || productsConfirm?.cents === productsCents) return true
  return shown.pix.totalCents !== orderTotals(productsCents, shipping?.seenCents ?? null).pixCents
}

/**
 * O código que não vale mais (`pixOutdated`), no Pagamento (sempre montado: com o Cartão marcado
 * também), uma vez por código: a mensagem da marca com "Confirmar" na recusa guardada do Pix
 * (sem marca, o total mudou sem o servidor dizer, como no carrinho mudado em outra aba: a marca
 * do total nasce aqui, só com o total dos produtos, e o aviso diz o total do Pix de agora) e o pedido de cancelamento à rota do Pix aberto,
 * com o checkout de agora (ela cancela o Pix que não bate mais; se ainda bate, só o reabre, e o
 * próximo pagamento o cancela). A espera dele segue (pago no último instante → Confirmação).
 */
export function useOutdatedPix(
  pix: ReturnType<typeof usePixWatch>,
  lines: CartLineData[],
  /** As linhas da guarda já são as do carrinho (`ready`): antes, o total vazio não é outro total. */
  ready: boolean,
) {
  const { email, contact, delivery, shipping, productsConfirm, save } = useCheckoutState()
  const cartID = (useCart().cart as Cart | undefined)?.id
  const productsCents = cartSummary(lines).subtotalCents
  const { shown, raise, retire } = pix
  const outdated = ready && pixOutdated(shown, productsCents, shipping, productsConfirm)
  const handledRef = useRef<string | null>(null)
  useEffect(() => {
    if (!outdated || !shown || handledRef.current === shown.reference) return
    if (cartID === undefined || !email || !contact || !delivery || !shipping) return
    handledRef.current = shown.reference
    retire(shown.reference)
    // A marca do total de outro total que o do resumo (o carrinho mudou de novo) não fala por
    // agora: a marca passa a ser a deste total, e o aviso diz o total de agora.
    const productsMark = productsConfirm?.cents === productsCents ? productsConfirm : null
    const marked = shipping.confirmMessage ?? productsMark?.message
    if (!shipping.confirmMessage && !productsMark)
      save({ productsConfirm: { cents: productsCents } })
    const { pixCents } = orderTotals(productsCents, shipping.seenCents)
    // O aviso do total fala do total destes produtos: mudados de novo, ele sai (a recusa com outro
    // total que o do resumo vira "Tentar de novo"), nunca dois totais à vista.
    raise({
      message: marked ?? productsChangedMessage(pixCents),
      action: 'confirm',
      ...(shipping.confirmMessage ? {} : { productsCents }),
    })
    void fetchOpenPix({
      cartID,
      contact,
      delivery,
      shipping: {
        service: shipping.service,
        seenCents: shipping.seenCents,
        seenMaxDays: shipping.maxDays,
      },
    })
  }, [
    outdated,
    shown,
    shipping,
    productsConfirm,
    productsCents,
    save,
    raise,
    retire,
    cartID,
    email,
    contact,
    delivery,
  ])
}

/**
 * O Pix criado sem código, à espera dele (P-1106): o texto do dono com o indicador de
 * carregamento (decorativo) numa região viva. Ao aparecer depois do "Gerar código Pix" deste
 * painel, leva o foco (o botão que o tinha saiu da tela).
 */
function GeneratingNotice({ focusOnShow }: { focusOnShow: boolean }) {
  const ref = useRef<HTMLParagraphElement>(null)
  // Antes da pintura: o botão que tinha o foco já saiu (ver o `PixResult`).
  useLayoutEffect(() => {
    if (focusOnShow) ref.current?.focus()
  }, [focusOnShow])
  return (
    <p
      ref={ref}
      tabIndex={-1}
      role="status"
      data-slot="pix-generating"
      className="flex items-start gap-1.5 text-sm text-pretty text-texto-primario"
    >
      <Icon name="loading" className="mt-0.5 shrink-0 motion-safe:animate-spin" />
      <span>{GENERATING}</span>
    </p>
  )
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
 * - criado sem código (`pixGenerating`, P-1106): "Gerando seu código Pix…" com o indicador,
 *   no lugar do botão e do código, enquanto a tela busca o código no estado da compra
 *   (`useGeneratingWatch`). Chegou: o código, como o gerado agora, e "Código Pix pronto." para
 *   o leitor de tela; sem ele em 90 s, a Confirmação da referência (decisão B do dono); pago,
 *   em análise ou em conferência, a Confirmação; vencido, cancelado ou sem cobrança, o motivo
 *   de sempre; recusado (nenhum código visto), o texto genérico com "Tentar de novo";
 * - recusa: a mensagem perto do botão, com o foco nela, e o que fazer:
 *   - `frete_mudou`/`total_mudou`: o resumo já mostra o valor novo (frete gravado no
 *     estado, com o prazo da cotação nova quando o servidor o manda; carrinho lido de novo) e "Confirmar" gera de novo com ele, nunca antes. O
 *     total dos produtos que vai ao servidor é sempre o do resumo: se o carrinho não pôde
 *     ser lido de novo, ou não soma o total do servidor, não há "Confirmar" (mensagem de
 *     erro com "Tentar de novo");
 *   - `frete_indisponivel`/`frete_nao_confirmado`/`endereco_cep`: volta à Entrega com a
 *     mensagem no lugar a corrigir (o cartão "Forma de envio", a Cidade ou a UF);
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
 *   - `conferindo_anterior` (503, P-1112: o pagamento anterior não confirmado, deste painel ou
 *     do Cartão): a mensagem, sem botão de gerar nem código, enquanto a tela pergunta pelo
 *     pagamento anterior; `livre` → "O pagamento anterior não foi concluído…" e "Tentar de
 *     novo"; comprado → a Confirmação; sem resposta no fim → a resposta perdida e "Conferir",
 *     como no Cartão;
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
  /** `sent`: o pedido do cartão já saiu (antes, o anti-robô dele ou a vez do Pix). */
  card: { forget: () => void; paying: boolean; lost: boolean; sent: boolean }
}) {
  const { shown, ended, lost, problem, takeProblemFocus, takeEndFocus, takeOverdueFocus } = pix
  const { attempt, container, interactive, productsCents, confirmShown } = usePaymentAttempt({
    lines,
    turnstileSiteKey,
    watch: pix,
  })
  const { shipping, productsConfirm } = useCheckoutState()
  const cartID = (useCart().cart as Cart | undefined)?.id
  // O código que não bate mais com o total de agora não fica na tela (`useOutdatedPix`, no
  // Pagamento, pede o cancelamento e põe a mensagem com "Confirmar").
  const outdated =
    shown?.reference === pix.retired || pixOutdated(shown, productsCents, shipping, productsConfirm)
  // O código vencido também sai (ninguém o paga mais); nos 2 min da folga, "venceu, se já pagou
  // aparece aqui" no lugar dele, com "Gerar novo código" (item 2.1: pago no último instante → a
  // Confirmação).
  const visible = outdated || pix.overdue ? null : shown
  const late = pix.overdue && !outdated

  /** O código foi gerado neste painel agora (só ele leva o foco ao aparecer). */
  const [fresh, setFresh] = useState(false)
  const messageRef = useRef<HTMLParagraphElement>(null)
  const actionRef = useRef<HTMLButtonElement>(null)
  const reloadRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  /**
   * O "Tentar de novo" da conferência que parou: ele sai da tela com o foco nele, e o foco vai ao
   * "Copiar código", que fica (nunca ao topo da página).
   */
  const watchAgain = () => {
    pix.watchAgain()
    panelRef.current?.querySelector<HTMLElement>('[data-slot="pix-result"] button')?.focus()
  }

  // A recusa leva o foco à mensagem uma vez: ao chegar ou, se chegou com o painel fora da
  // tela, quando ele volta; a que o cliente já viu, não. Com o Cartão em envio, a mensagem à
  // vista é o aviso dele: o foco espera a recusa aparecer. Só com o foco no painel do Pix ou em
  // lugar nenhum (decisão do dono; WCAG 3.2.2 na volta pelas setas da escolha): senão o
  // foco fica onde a cliente está, e a mensagem é lida uma vez (`said`). O `h1` da tela, que a loja
  // foca ao chegar, conta como lugar nenhum: fora do Tab (`tabIndex` -1), a cliente não o escolheu.
  const cardPaying = card.paying
  /** A recusa que chegou com o foco fora do painel: lida pelo aviso, sem mover o foco. */
  const [unfocusedProblem, setUnfocusedProblem] = useState<Problem | null>(null)
  const unfocusedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(unfocusedTimer.current), [])
  useLayoutEffect(() => {
    if (!problem || cardPaying || !takeProblemFocus()) return
    const active = document.activeElement
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      active.tabIndex >= 0 &&
      !active.closest('[data-slot="pix-panel"]')
    ) {
      // Onde está o foco só se lê aqui, com a recusa já na tela. A frase entra no aviso depois do
      // 1º desenho (`UNFOCUSED_SAY_MS`): com o painel montando agora, a região nasce vazia.
      clearTimeout(unfocusedTimer.current)
      unfocusedTimer.current = setTimeout(() => setUnfocusedProblem(problem), UNFOCUSED_SAY_MS)
      return
    }
    messageRef.current?.focus()
  }, [problem, cardPaying, takeProblemFocus])
  // O código venceu com o foco no painel: o foco vai à mensagem que fica no lugar dele.
  useLayoutEffect(() => {
    if (!late || cardPaying || !takeOverdueFocus()) return
    // Puxado depois (o envio do cartão acabou): só se a cliente não levou o foco para fora.
    const active = document.activeElement
    if (active && active !== document.body && !active.closest('[data-slot="pix-panel"]')) return
    messageRef.current?.focus()
  }, [late, cardPaying, takeOverdueFocus])
  // O código saiu com o foco no painel: o foco vai ao "Gerar novo código".
  useLayoutEffect(() => {
    if (ended && takeEndFocus()) actionRef.current?.focus()
  }, [ended, takeEndFocus])
  // A conta saiu: o botão de gerar some, e o foco que estava nele (agora no <body>) vai ao
  // "Atualizar". Noutro lugar, fica.
  const signedOutShown = pix.reopenSignedOut !== null
  useLayoutEffect(() => {
    if (signedOutShown && document.activeElement === document.body) reloadRef.current?.focus()
  }, [signedOutShown])

  /**
   * Uma tentativa (`usePaymentAttempt`): o resultado é o código gerado ou a recusa a mostrar.
   * `sent`: o pedido vai ao servidor agora (o relógio do "Ainda processando").
   */
  async function generateOnce(sent: () => void): Promise<Problem | null> {
    // A recusa que o Cartão guardou é de antes desta tentativa, que vai ao servidor agora.
    const end = await attempt({ method: 'pix' }, () => {
      card.forget()
      sent()
    })
    if (end.kind === 'left') return null
    if (end.kind === 'answered') {
      const { reference, pix: code, pixGenerating, status } = end.outcome
      // Pago na própria criação (o aviso do MP liquidou antes de ela voltar, item 1.9): a
      // Confirmação dele.
      if (status === 'approved') {
        pix.leave(reference)
        return null
      }
      // Criado sem código (P-1106), ou com um código fora do formato: a tela o busca no estado
      // da compra. Nunca "Tente de novo", com o Pix pendente no Mercado Pago.
      if (pixGenerating || !code) {
        pix.awaitCode(reference)
        setFresh(true)
        return null
      }
      // Gerado agora: "Código Pix pronto." para o leitor, além da validade do "Copiar código".
      pix.show({ reference, pix: code, created: true, ready: true })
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
        // Nada a esperar (nem a tentativa indicada, nem um código que saiu desta tela), e o
        // pagamento pode ter passado: como no Cartão, a resposta perdida e "Conferir" (texto 7
        // do dono), que pergunta pelo pagamento anterior do carrinho.
        if (!end.watched) return { message: LOST, action: 'check', checkCart: true }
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
          ongoing: true,
          ...(end.watched ? { awaited: true } : {}),
          ...(end.watched && end.earlier ? { earlier: true } : {}),
        }
      // O Pix desta compra sendo gerado (outra aba, P-1106): a mensagem do servidor com "Tentar
      // de novo"; a tela confere a tentativa dele (paga → a Confirmação).
      case 'generating':
        return { message, action: 'retry', generating: true }
      // O pagamento anterior não confirmado (P-1112): a tela já pergunta por ele
      // (`pix.previousWaiting`), sem botão de gerar.
      case 'previous':
        return { message, action: 'wait', previous: true }
      // Resposta perdida: o QR nunca foi visto, então tentar de novo não paga 2 vezes (o
      // servidor confere a tentativa anterior antes de cobrar).
      case 'lost':
      case 'retry':
      // Só o cartão é pausado (D-0044, com os números da D-0057): o Pix nunca recebe esta recusa;
      // se recebesse, a mensagem.
      case 'paused':
        return { message, action: 'retry' }
    }
  }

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
  const refusal: Problem | null = problem?.previous
    ? null
    : problem?.productsCents !== undefined && problem.productsCents !== productsCents
      ? { message: GENERIC, action: 'retry' }
      : problem && unconfirmed
        ? {
            ...problem,
            // o que houve tem a cor dele, não a do "em andamento" que sai
            ongoing: undefined,
            message: unconfirmed,
            // o motivo que manda gerar um novo vem com o botão de gerar (texto 9 do dono,
            // 07/12/2026), como o do código que vence na tela
            ...(RENEW.has(unconfirmed) ? { action: 'renew' as const } : {}),
          }
        : problem
  /**
   * O pagamento anterior (P-1112, do Pix ou do Cartão): enquanto a tela pergunta, a mensagem do
   * servidor, sem botão; `livre`, o texto do dono com "Tentar de novo"; sem resposta no fim, a
   * resposta perdida e "Conferir" (como no Cartão).
   */
  const previousView: Problem | null = pix.previousWaiting
    ? { message: pix.previousWaiting, action: 'wait' }
    : pix.previousEnd === 'livre'
      ? { message: EARLIER_NOT_DONE_PIX, action: 'retry' }
      : pix.previousEnd === 'conferindo'
        ? { message: LOST, action: 'check' }
        : null
  /** O pagamento anterior ainda pode ter cobrado: nenhum código à vista, nada a gerar. */
  const previousOpen = pix.previousWaiting !== null || pix.previousEnd === 'conferindo'
  /**
   * A espera do pagamento anterior vem antes de tudo (ele ainda pode ter cobrado). A recusa de
   * agora (um clique depois do `livre` ou na folga do código vencido) vem antes do texto do
   * `livre` e do "venceu": senão o clique pareceria não fazer nada, e o "Confirmar" ficaria
   * escondido atrás deles.
   */
  const view: Problem | null = pix.confirming
    ? { message: pix.confirming, action: 'wait' }
    : // O cartão só "sendo enviado" depois que o pedido dele sai (B3): antes, esperando a vez,
      // o envio à vista é o do Pix.
      card.paying && (card.lost || card.sent)
      ? { message: card.lost ? LOST : CARD_SENDING, action: 'wait' }
      : pix.previousEnd === 'livre'
        ? (refusal ?? previousView)
        : (previousView ??
          refusal ??
          (late
            ? { message: OVERDUE, action: 'renew' }
            : ended
              ? { message: ended, action: pix.endedReload ? 'reload' : 'renew' }
              : null))
  const generate = () => {
    // O "Confirmar" do frete novo: só quando é ele que está à vista (a cliente o viu).
    if (view?.action === 'confirm' && problem?.action === 'confirm') confirmShown(problem.message)
    // O texto do `livre` já foi lido: a partir do clique, fala a tentativa nova.
    if (pix.previousEnd === 'livre') pix.forgetPrevious()
    return pix.send(generateOnce)
  }
  const label =
    view?.action === 'cart' ||
    view?.action === 'wait' ||
    view?.action === 'check' ||
    view?.action === 'reload' ||
    // A conta saiu: o "Atualizar" é o botão. A caminho da Confirmação do pago, o botão fica,
    // ocupado, com o foco nele, até a página trocar.
    (pix.leaving && pix.reopenSignedOut !== null)
      ? null
      : GENERATE_LABEL[view?.action ?? 'first']
  /** O "Conferir" do pagamento anterior: pergunta de novo, com o foco na mensagem. */
  const checkPrevious = () => {
    // O "sendo confirmado" sem nada a esperar: a 1ª pergunta pelo pagamento anterior do carrinho;
    // a recusa sai (o fim da pergunta fala por ela).
    if (view?.checkCart && cartID !== undefined) {
      pix.forgetProblem()
      pix.awaitPrevious(cartID, LOST)
    } else pix.checkPrevious()
    messageRef.current?.focus()
  }
  /**
   * O que o leitor ouve sem o foco mudar (a espera que parou, o código que saiu, o fim da
   * espera do "sendo confirmado"): só o que está à vista, nada enquanto a mensagem da
   * tentativa sendo confirmada o cobre.
   */
  const said =
    visible && !previousOpen
      ? lost
        ? NOT_CHECKED_NOW
        : visible.ready
          ? READY
          : ''
      : late && !refusal
        ? pix.overdueFocused
          ? ''
          : OVERDUE
        : pix.previousEnd
          ? (previousView?.message ?? '')
          : (unconfirmed ?? ended ?? '')
  // A recusa sem o foco: lida uma vez, enquanto ela é a mensagem à vista.
  const unfocusedSaid =
    unfocusedProblem !== null && unfocusedProblem === problem && view?.message === problem.message
      ? problem.message
      : ''
  const notice = pix.confirming || card.paying || pix.previousWaiting ? '' : unfocusedSaid || said

  return (
    // O foco espera aqui quando o desafio do anti-robô sai e quem o pediu não serve (P-2467).
    <div
      ref={panelRef}
      tabIndex={-1}
      data-slot="pix-panel"
      className="grid justify-items-start gap-3.5"
    >
      {/* Uma tentativa sendo confirmada (a do Cartão, por exemplo) ou o Cartão em envio: a mensagem no lugar do código. */}
      {visible && !pix.confirming && !card.paying && !previousOpen ? (
        <>
          <PixResult
            key={visible.reference}
            pix={visible.pix}
            // O valor que este código cobra, vindo do servidor (o mesmo do total de agora: o que
            // não bate sai da tela).
            pixCents={visible.pix.totalCents}
            focusOnShow={fresh}
            arrivedLater={visible.arrived === true}
            // A duração cheia só no código gerado agora: no reaberto (F5) e no que chegou depois
            // de gerado, falta menos (item 2.5), e fica só o "Vale até".
            fullDuration={visible.created === true}
          />
          {lost ? (
            <div className="grid justify-items-start gap-2">
              <CardAlert tone="warning" className="text-pretty">
                {NOT_CHECKED_NOW}
              </CardAlert>
              <Button variant="secondary" size="md" onClick={watchAgain}>
                Tentar de novo
              </Button>
            </div>
          ) : null}
        </>
      ) : pix.generating && !pix.confirming && !card.paying && !previousOpen ? (
        <GeneratingNotice focusOnShow={fresh} />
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
                view.action === 'check' ||
                view.action === 'reload' ||
                view.ongoing ||
                view.generating ||
                view.message === NOT_CHARGED ||
                view.message === OVERDUE ||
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
          ) : view?.action === 'reload' ? (
            // Uma carga nova: a tela da conta de agora (sem ela, a Entrega pede o login).
            <Button
              ref={actionRef}
              variant="secondary"
              size="md"
              onClick={() => window.location.reload()}
            >
              <Icon name="refresh" />
              Atualizar
            </Button>
          ) : view?.action === 'check' ? (
            <Button
              variant="highlight"
              size="lg"
              onClick={checkPrevious}
              className="w-full sm:w-auto"
            >
              Conferir
            </Button>
          ) : label ? (
            <Button
              ref={actionRef}
              variant="highlight"
              size="lg"
              // Com o desafio do anti-robô à vista, nada foi ao servidor: bloqueado, sem "Enviando…".
              pending={(pix.sending && !interactive) || pix.leaving}
              // O cartão esperando a vez: nada a gerar até ele ir e voltar.
              disabled={(pix.sending && interactive) || (card.paying && !pix.sending)}
              onClick={generate}
              className="w-full sm:w-auto"
            >
              {label}
            </Button>
          ) : null}
        </>
      )}
      {pix.reopenSignedOut ? (
        <Button ref={reloadRef} variant="secondary" size="md" onClick={pix.reopenSignedOut}>
          <Icon name="refresh" />
          Atualizar
        </Button>
      ) : null}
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
      {/* Desde o 1º desenho, para o anúncio sair (docs/04-frontend/formularios.md, Formulários 6). */}
      <p data-slot="pix-notice" aria-live="polite" className="sr-only">
        {notice}
      </p>
      {/* O desafio da Cloudflare, se ela pedir interação (sem ela, nada aparece). */}
      <TurnstileSlot container={container} interactive={interactive} />
    </div>
  )
}
