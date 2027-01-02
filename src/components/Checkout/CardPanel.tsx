'use client'

import { TurnstileSlot } from '@/components/Turnstile/TurnstileSlot'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useEffectEvent, useId, useRef, useState } from 'react'

import { openCartFresh } from '@/components/Cart/purchasedCart'
import { keepFocusOnPress } from '@/components/store/keepFocusOnPress'
import { LoadingAnnouncer } from '@/components/store/Skeleton'
import { Button } from '@/components/ui/button'
import type { CartLineData } from '@/lib/cart/lines'
import { CARD_PAUSE_SECONDS, pausedMessage, refusalMessage } from '@/lib/checkout/cardMessages'
import { CHALLENGE_MINUTES } from '@/lib/checkout/challenge'
import { NOT_CHARGING } from '@/lib/checkout/notCharging'
import { installmentPlan } from '@/lib/payment'
import { useAuth } from '@/providers/Auth'
import { usePageBusy, useWatchedPurchase } from '@/providers/Auth/pageBusy'
import { cn } from '@/utilities/cn'

import { SCRIPT_TIMEOUT_MS } from './loadScript'
import { watchBrickA11y } from './brickA11y'
import { CardAlert } from './CardAlert'
import { CardChallenge, type ChallengeEnd } from './CardChallenge'
import { useCheckoutState } from './CheckoutState'
import { checkAttempt } from './attemptCheck'
import { openConfirmation } from './openConfirmation'
import {
  CARD_APPROVED,
  CARD_SENDING,
  CHALLENGE,
  CONFIRMING,
  EARLIER_NOT_DONE,
  GENERIC,
  LOST,
  NOT_CHARGED,
  NOT_FOUND,
  SLOW_SEND_MS,
  STILL_PROCESSING,
  UNFOCUSED_SAY_MS,
} from './paymentRefusal'
import type { usePixWatch } from './PixPanel'
import {
  useMercadoPago,
  type BrickController,
  type CardFormData,
  type CardPaymentSettings,
} from './useMercadoPago'
import { useAskLogin } from './useAskLogin'
import { usePaymentAttempt } from './usePaymentAttempt'

/** O SDK ou o Brick não carregou (spec "Telas" 15, Falhas de carga): o Pix segue. */
const FAILED = 'Não foi possível carregar o pagamento com cartão. Use o Pix ou tente de novo.'
/**
 * O cartão é de um tipo que a loja exclui do Brick (débito, pré-pago; `brickCustomization`):
 * o Brick só diz "Ocorreu um erro. Por favor, tente novamente mais tarde." (decisão do
 * dono, 03/12/2026).
 */
const CREDIT_ONLY = 'Aceitamos só cartão de crédito. Use um cartão de crédito ou pague com Pix.'
/** O Pix desta compra sendo gerado (texto A do plano v3 do P-1106, dono, 17/12/2026; D-0063). */
const PIX_GENERATING =
  'Seu código Pix ainda está sendo gerado. Aguarde um instante para pagar com cartão.'
/** O `message` do `onError` do Brick para o tipo excluído (visto com o Brick real, test:net). */
const TYPE_NOT_ALLOWED = 'payment_method_not_in_allowed_types'
/** O servidor só aceita o CPF do titular, e o Brick oferece também o CNPJ (spec "Telas" 15). */
const CPF_ONLY = 'Use o CPF do titular do cartão.'
/** O Cartão escolhido sem o CPF em memória (P-2495; texto do dono, 31/12/2026). */
const CPF_FIRST = 'Para pagar com cartão, confirme o seu CPF na Entrega.'
/** O prazo para o Brick ficar pronto (o script e o Brick): pendurado, vira a falha. */
const READY_TIMEOUT_MS = SCRIPT_TIMEOUT_MS
/**
 * Por quanto tempo a tela confere o desafio do 3DS: os 40 min dele, contados da criação da order,
 * com 1 min de folga para o Mercado Pago fechá-la e a loja ler.
 */
const CHALLENGE_WAIT_MS = (CHALLENGE_MINUTES + 1) * 60_000
/** O maior prazo do `setTimeout` (acima dele, dispara na hora). */
const MAX_TIMEOUT_MS = 2 ** 31 - 1

/**
 * O fim da pausa do cartão (P-1190): a hora inteira dela contada de quando a tela soube. Nunca
 * antes do fim de verdade (a pausa começou nessa hora ou antes); pode passar dele, e o "Pagar"
 * ainda pausado recebe a mesma mensagem, com outra hora. O prazo exato não vem do servidor: ele
 * ajudaria o robô (D-0054).
 */
const pauseEnd = () => new Date(Date.now() + CARD_PAUSE_SECONDS * 1000).toISOString()

/**
 * `until` já passou? Confere no prazo e quando a aba volta à vista (o aparelho que dormiu não
 * conta o tempo nos temporizadores). Sem `until`, `false`.
 */
function usePassed(until: string | undefined): boolean {
  const [passed, setPassed] = useState<string | null>(null)
  useEffect(() => {
    if (!until) return
    const end = Date.parse(until)
    const check = () => {
      if (Date.now() >= end) setPassed(until)
    }
    const timer = setTimeout(check, Math.min(Math.max(0, end - Date.now()), MAX_TIMEOUT_MS))
    document.addEventListener('visibilitychange', check)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [until])
  return until !== undefined && passed === until
}

/**
 * O tema do Brick (`customization.visual.style.customVariables`, doc "Alterar variáveis
 * CSS") pelos tokens de tokens.css, lidos da página: nenhuma cor, raio ou tamanho escrito
 * aqui.
 */
const STYLE_TOKENS = {
  textPrimaryColor: '--color-texto-primario',
  textSecondaryColor: '--color-texto-secundario',
  inputBackgroundColor: '--color-superficie-cartao',
  formBackgroundColor: '--color-superficie-cartao',
  baseColor: '--color-acao-destaque-forte',
  baseColorFirstVariant: '--color-acao-destaque-forte-hover',
  buttonTextColor: '--color-texto-sobre-destaque',
  errorColor: '--color-feedback-erro-texto',
  successColor: '--color-feedback-sucesso-texto',
  outlinePrimaryColor: '--color-borda-enfase',
  outlineSecondaryColor: '--color-borda-padrao',
  borderRadiusSmall: '--radius-miudo',
  borderRadiusMedium: '--radius-controle',
  borderRadiusLarge: '--radius-cartao',
  // A família vem da página (o Brick a herda); os tamanhos e pesos, da escala única.
  fontSizeExtraSmall: '--text-xs',
  fontSizeSmall: '--text-sm',
  fontSizeMedium: '--text-sm',
  fontSizeLarge: '--text-base',
  fontSizeExtraLarge: '--text-lg',
  fontWeightNormal: '--font-weight-regular',
  fontWeightSemiBold: '--font-weight-semiforte',
} as const

/**
 * `rem` vai ao Brick em px (pela fonte da raiz; sem ela, os 16 px do navegador): os campos
 * seguros (iframes) não entendem `rem` nem `calc` e saíam com 180 px de altura.
 */
export function brickCustomization(
  totalCents: number,
  css: Pick<CSSStyleDeclaration, 'getPropertyValue'>,
) {
  const read = (token: string) => css.getPropertyValue(token).trim()
  const rootPx = Number.parseFloat(read('font-size')) || 16
  const rem = /^(\d*\.?\d+)rem$/
  const px = (value: string) => {
    const match = rem.exec(value)
    return match ? `${Number(match[1]) * rootPx}px` : value
  }
  const customVariables: Record<string, string> = Object.fromEntries(
    Object.entries(STYLE_TOKENS)
      .map(([variable, token]) => [variable, px(read(token))])
      .filter(([, value]) => value),
  )
  const spacing = rem.exec(read('--spacing'))
  if (spacing) customVariables.inputVerticalPadding = `${Number(spacing[1]) * rootPx * 3.5}px`
  // Com unidade: o Brick lê a medida pela unidade e avisa no console quando ela falta.
  customVariables.formPadding = '0px'
  return {
    paymentMethods: {
      maxInstallments: installmentPlan(totalCents)?.count ?? 1,
      types: { excluded: ['debit_card', 'prepaid_card'] },
    },
    visual: { hideFormTitle: true, style: { customVariables } },
  } satisfies CardPaymentSettings['customization']
}

type CardBrickProps = {
  /** A chave pública do Mercado Pago (`NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY`); vazia, a falha. */
  publicKey: string
  /** O Total da tela (com frete, sem o desconto do Pix): o valor do Brick e das parcelas. */
  totalCents: number
  email: string | null
  /** O CPF da Entrega, só em memória (nunca guardado); sem ele, o Brick não abre (P-2495). */
  cpf: string
  onRetry: () => void
  /** O "Pagar" do Brick: a Promise que ele espera (resolvida, pago; rejeitada, o formulário). */
  onSubmit: (formData: CardFormData) => Promise<void>
  /**
   * Um "Pagar" em envio: o erro crítico do Brick espera a resposta dele (B6). Até lá o cartão pode
   * estar cobrando, e a falha diria "tente de novo".
   */
  sending: boolean
  /** O envio já começado, lido na hora: o erro do mesmo instante do "Pagar" chega antes do desenho. */
  sendingStarted: () => boolean
}

/** Um campo do Brick no esqueleto: o rótulo e a caixa. */
function SkeletonField() {
  return (
    <div className="grid gap-1.5">
      <span className="esqueleto h-3.5 w-32 rounded-miudo" />
      <span className="esqueleto h-12 rounded-controle" />
    </div>
  )
}

/**
 * Os campos do Brick enquanto ele carrega, na ordem dele (número; validade e CVV, lado a
 * lado a partir de `sm`; nome; documento; "Pagar"). A altura fica com o lugar do Brick
 * (`BRICK_HEIGHT`): nada pula quando ele chega.
 */
function CardSkeleton() {
  return (
    <div data-slot="card-skeleton" className="absolute inset-0 overflow-hidden">
      <LoadingAnnouncer />
      <div aria-hidden className="grid gap-4">
        <SkeletonField />
        <div className="grid gap-4 sm:grid-cols-2">
          <SkeletonField />
          <SkeletonField />
        </div>
        <SkeletonField />
        <SkeletonField />
        <span className="esqueleto h-12 w-40 rounded-controle" />
      </div>
    </div>
  )
}

/**
 * A altura do Brick pronto com a `customization` da loja, medida com o Brick real (passo
 * 0, 01/12/2026): 534 px no painel de 320 px (validade e CVV um embaixo do outro) e 416 px
 * no de 1440 px. Reservada enquanto ele carrega.
 */
const BRICK_HEIGHT = 'min-h-134 sm:min-h-104'

/**
 * Um Brick montado: o `cardPayment` no lugar dele, com o valor, o e-mail e o CPF da
 * Entrega, as parcelas da loja e o tema pelos tokens. Pronto (`onReady`), o esqueleto
 * sai; falhou (sem SDK, `create` recusado, erro crítico ou sem ficar pronto no prazo), o
 * Brick é desmontado e fica a mensagem com "Tentar de novo" (o erro crítico que chega com
 * o foco dentro do Brick leva o foco à mensagem). O cartão de um tipo que a loja exclui
 * (débito, pré-pago): o Brick segue na tela, com o aviso do que a loja aceita, anunciado,
 * até o número mudar ou a mensagem de erro do próprio Brick sair. Sai da tela, desmonta. O erro
 * crítico com um "Pagar" em envio (`sending`) só vale depois da resposta: cobrado, o painel sai
 * para a Confirmação; recusado, a falha entra com a recusa.
 */
function CardBrick({
  publicKey,
  totalCents,
  email,
  cpf,
  onRetry,
  onSubmit,
  sending,
  sendingStarted,
}: CardBrickProps) {
  const { mp, failed: sdkFailed } = useMercadoPago(publicKey)
  // O id do lugar do Brick (o SDK o procura no documento): só letras, números e hífen.
  const id = `cartao-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const broken = sdkFailed || status === 'failed'
  /** O cartão digitado é de um tipo que a loja não aceita (até o número mudar). */
  const [creditOnly, setCreditOnly] = useState(false)
  // O envio de agora (com o estado de agora), sem remontar o Brick a cada desenho.
  const submit = useEffectEvent((formData: CardFormData) => onSubmit(formData))
  const sendingNow = useEffectEvent(() => sending || sendingStarted())
  /** O erro crítico que chegou com um "Pagar" em envio, à espera da resposta dele. */
  const [heldFailure, setHeldFailure] = useState(false)
  if (heldFailure && !sending) {
    setHeldFailure(false)
    setStatus('failed')
  }
  const failureRef = useRef<HTMLParagraphElement>(null)
  /** O erro crítico chegou com o foco dentro do Brick, que vai ser desmontado. */
  const focusFailureRef = useRef(false)
  /** Quantos lugares o Brick já ganhou (um por `create`). */
  const hostCount = useRef(0)

  // O Brick saiu com o foco dentro dele: o foco vai à mensagem da falha, não ao `body`.
  useEffect(() => {
    if (!broken || !focusFailureRef.current) return
    focusFailureRef.current = false
    failureRef.current?.focus()
  }, [broken])

  // O aviso do tipo não aceito dura enquanto a mensagem de erro do cartão do próprio Brick:
  // apagado o número, o Brick a tira sem avisar a mudança (visto com o Brick real,
  // test:net). Ela é o alerta do Brick fora da linha do "Pagar" (o de lá é o resumo; o
  // remendo, que observa antes, já pôs o `role`). Só depois de ela aparecer: o Brick pode
  // desenhar outra coisa antes; as mensagens de outros campos não a seguram.
  useEffect(() => {
    const place = creditOnly ? document.getElementById(id) : null
    if (!place) return
    const cardError = () => {
      const pay = place.querySelector('button[type="submit"]')
      return (
        Array.from(place.querySelectorAll('[role="alert"]')).find(
          (alert) =>
            alert.textContent?.trim() &&
            !(pay && alert.parentElement?.parentElement?.contains(pay)),
        ) ?? null
      )
    }
    let message = cardError()
    const observer = new MutationObserver(() => {
      if (!message) message = cardError()
      else if (!message.isConnected || !message.textContent?.trim()) setCreditOnly(false)
    })
    observer.observe(place, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['role'],
    })
    return () => observer.disconnect()
  }, [creditOnly, id])

  useEffect(() => {
    if (status !== 'loading') return
    const deadline = setTimeout(() => setStatus('failed'), READY_TIMEOUT_MS)
    return () => clearTimeout(deadline)
  }, [status])

  useEffect(() => {
    const place = mp && !broken ? document.getElementById(id) : null
    if (!mp || !place) return
    // Cada `create` ganha um lugar só dele dentro do Brick: o `unmount` do SDK esvazia o
    // lugar, e o de um `create` que terminou depois do desmonte (o efeito desfeito e refeito,
    // como no StrictMode do dev com o SDK já carregado) apagaria o Brick seguinte.
    const host = document.createElement('div')
    host.id = `${id}-${++hostCount.current}`
    place.append(host)
    let active = true
    let controller: BrickController | null = null
    let stopA11y: (() => void) | undefined
    mp.bricks()
      .create('cardPayment', host.id, {
        initialization: {
          amount: totalCents / 100,
          payer: {
            ...(email ? { email } : {}),
            identification: { type: 'CPF', number: cpf },
          },
        },
        customization: brickCustomization(totalCents, getComputedStyle(document.documentElement)),
        callbacks: {
          onReady: () => {
            if (!active) return
            setStatus((now) => (now === 'loading' ? 'ready' : now))
            // O remendo de acessibilidade, agora e a cada redesenho (brickA11y.ts).
            if (!stopA11y) stopA11y = watchBrickA11y(host)
          },
          // Não crítico (um token que falhou, por exemplo): o Brick mostra o dele.
          onError: (error) => {
            if (!active) return
            if (error.message === TYPE_NOT_ALLOWED) setCreditOnly(true)
            if (error.type !== 'critical') return
            // Com um "Pagar" em envio, a resposta dele leva o foco (a recusa, ou o aprovado).
            if (sendingNow()) {
              setHeldFailure(true)
              return
            }
            focusFailureRef.current = host.contains(document.activeElement)
            setStatus('failed')
          },
          onBinChange: () => {
            if (active) setCreditOnly(false)
          },
          onSubmit: (formData) => submit(formData),
        },
      })
      .then(
        (created) => {
          if (active) controller = created
          else {
            // O lugar dele já saiu da tela: um erro do SDK ao desmontar não tem o que estragar.
            try {
              created.unmount()
            } catch {
              // nada a fazer
            }
          }
        },
        () => {
          if (active) setStatus('failed')
        },
      )
    return () => {
      active = false
      stopA11y?.()
      // Um erro do SDK ao desmontar não derruba a tela: o lugar dele sai logo abaixo.
      try {
        controller?.unmount()
      } catch {
        // nada a fazer
      }
      host.remove()
    }
  }, [mp, broken, id, totalCents, email, cpf])

  return (
    <div className="grid justify-items-stretch gap-3">
      {broken ? null : (
        <div className={cn('relative', status === 'loading' && BRICK_HEIGHT)}>
          {status === 'loading' ? <CardSkeleton /> : null}
          <div
            id={id}
            data-slot="card-brick"
            // O formulário do Brick pede 282 px de largura mínima: em 320 px ele sairia
            // cortado. Por elemento, não pelas classes dele (mudam sem aviso); `!` porque o
            // CSS do Brick fica fora de @layer e venceria o utilitário.
            className={cn('[&_form]:min-w-0!', status === 'loading' && 'invisible')}
            // Apertar o "Pagar" (ou outro botão do Brick) com o ponteiro não tira o foco do
            // campo: o erro que o Brick mostra ao sair do campo descia o botão 26 px antes de
            // soltar e o clique se perdia (medido no Brick real, `test:net`). O Brick confere
            // tudo no "Pagar"; os campos seguros são iframes e não passam por aqui.
            onMouseDownCapture={keepFocusOnPress}
          />
        </div>
      )}
      {/* Desde o 1º desenho, para o anúncio sair (docs/04-frontend/formularios.md, Formulários 6). */}
      <div aria-live="polite">
        {broken ? (
          <CardAlert ref={failureRef} focusable className="text-pretty">
            {FAILED}
          </CardAlert>
        ) : creditOnly ? (
          <CardAlert className="text-pretty">{CREDIT_ONLY}</CardAlert>
        ) : null}
      </div>
      {broken ? (
        <Button variant="secondary" size="md" onClick={onRetry} className="justify-self-start">
          Tentar de novo
        </Button>
      ) : null}
    </div>
  )
}

/**
 * O que a tela mostra depois de um "Pagar" que não cobrou: a mensagem e o que fazer.
 * `retry`: o Brick fica pronto para outra tentativa; `confirm` (o valor mudou):
 * "Confirmar" monta o Brick com o valor novo; `wait` (uma tentativa em curso): sem o
 * Brick e sem botão enquanto a tela confere a tentativa; acabada em recusa, "Tentar de novo"
 * o monta;
 * `cart`: "Voltar ao carrinho", sem o Brick; `check` (a resposta do "Pagar" se perdeu: não se
 * sabe se cobrou): sem o Brick, "Conferir" volta a acompanhar a tentativa esperada
 * (`reference`) ou pergunta pela do clique (`click`); `paused` (o teto de recusas, D-0044):
 * sem o Brick, a mensagem manda ao Pix (a escolha da forma fica logo acima); passada a pausa
 * (`until`), "Tentar o cartão de novo" traz o Brick de volta;
 * `challenge` (o banco pede a confirmação da compra, 3DS): sem o Brick, a página do banco
 * (`url`) e "Usar outro cartão"; `paid` (aprovado, a caminho da Confirmação): só a mensagem.
 */
type CardProblem = {
  message: string
  action: 'retry' | 'wait' | 'confirm' | 'cart' | 'check' | 'paused' | 'challenge' | 'paid'
  /** No `check`: o código do clique cuja resposta se perdeu. */
  click?: string
  /**
   * A tentativa que a tela espera (a que o servidor indicou no `confirmando`/`em_andamento`):
   * o "Conferir" do fim da espera sem notícia volta a acompanhá-la.
   */
  reference?: string
  /** No `confirm` do `total_mudou`: o total dos produtos que o servidor vai cobrar. */
  productsCents?: number
  /** A tela espera uma tentativa por esta mensagem: acabada a espera, o que houve entra no lugar. */
  awaited?: true
  /** A tentativa esperada é anterior a este clique: o fim dela sem cobrar não é recusa deste cartão. */
  earlier?: true
  /**
   * A espera é a do desafio do 3DS que a página do banco deu por concluído: fechado sem cobrar
   * (cancelado, vencido), é o "sem cobrança" de quando a página não avisa (B4), nunca recusa.
   */
  challenged?: true
  /** A espera acabou sem confirmação: a mensagem já é o que houve (um erro, não um aviso). */
  ended?: true
  /** No `challenge`: a página do desafio do banco (https do Mercado Pago, `challengeUrl`). */
  url?: string
  /**
   * No `challenge`: até quando a tela confere a tentativa à espera do desafio. No `paused`: quando
   * a pausa certamente acabou (`pauseEnd`).
   */
  until?: string
  /** Um Pix desta compra sendo gerado (`pix_gerando`, P-1106): espera, em cor de aviso. */
  generating?: true
  /**
   * O pagamento anterior (o 503 `conferindo_anterior`, P-1112): o que a tela mostra vem da espera
   * dele (`watch.previousWaiting`, `watch.previousEnd`); acabada, a mensagem guardada sai.
   */
  previous?: true
}

/**
 * O fim de uma tentativa: cobrou (`approved`, aprovado; `paid`, o resto que cobra: em análise,
 * pendente, desconhecido), a tela saiu sem cobrar (nada a mostrar), ou o que mostrar.
 */
type CardAttempt = CardProblem | 'approved' | 'paid' | 'left'

/**
 * O envio do "Pagar" do Cartão, para quem monta a tela (a `PaymentStep`): o `CardPanel` só
 * existe com o Cartão marcado, e o envio segue quando o cliente troca de forma no meio.
 * - `send`: um envio por vez (o 2º "Pagar", também o de um painel montado depois, recebe a
 *   Promise do 1º, sem chamar o servidor de novo; cobrado, nenhum outro envio). A Promise
 *   é a que o Brick espera: só resolve se cobrou (doc "Card Payment Brick", `onSubmit`);
 *   rejeitada, o Brick volta ao formulário. A recusa de antes sai no começo do envio;
 * - `problem`: o que o último envio deixou a mostrar, para o painel que estiver na tela
 *   (a recusa segue à vista ao trocar de forma e voltar, até outro envio, do Cartão ou
 *   do Pix, ir ao servidor: `forget`);
 * - `paying`: do envio até a recusa; cobrado, até a tela sair para a Confirmação (o
 *   carrinho que chega comprado no meio não tira o cliente do Pagamento); com a resposta
 *   perdida (`check`), até o "Conferir" concluir: pode ter cobrado;
 * - `slow`: o envio sem resposta passou de `SLOW_SEND_MS` ("Ainda processando"), contados do
 *   pedido ao servidor (`sent`), não do clique: antes, o anti-robô e a vez do Pix;
 * - `sent`: o pedido deste envio já saiu (o painel do Pix só então diz "sendo enviado");
 * - `check`: o "Conferir" (um por vez); `checking` diz se ele roda;
 * - `lost`: a resposta do último "Pagar" se perdeu e o "Conferir" ainda não concluiu;
 * - `sendingTotal`: o Total do Brick durante o envio (o valor que muda no meio dele,
 *   `frete_mudou` ou `total_mudou`, não monta um Brick novo antes do "Confirmar");
 * - `raise`: o fim do desafio do 3DS sem cobrar ou sem notícia, no lugar dele, com o foco;
 * - `challenge`: o desafio do 3DS está na tela (a página do banco pode concluir a compra: a
 *   guarda segura o carrinho comprado, mas o Pix segue, e o servidor cancela o desafio);
 * - `charged`: o envio cobrou e a tela vai à Confirmação (`approved`, aprovado; `other`, em
 *   análise ou pendente): o formulário não volta.
 */
export function useCardSend() {
  const [problem, setProblem] = useState<CardProblem | null>(null)
  const [sendingTotal, setSendingTotal] = useState<number | null>(null)
  const [paying, setPaying] = useState(false)
  const [slow, setSlow] = useState(false)
  const [sent, setSent] = useState(false)
  const [checking, setChecking] = useState<'sent' | null>(null)
  const [charged, setCharged] = useState<'approved' | 'other' | null>(null)
  const checkingRef = useRef(false)
  /** Abortado quando a tela de Pagamento sai: o "Conferir" para de perguntar. */
  const screenRef = useRef<AbortController | null>(null)
  useEffect(() => {
    const screen = new AbortController()
    screenRef.current = screen
    return () => screen.abort()
  }, [])
  const sendingRef = useRef<Promise<void> | null>(null)
  /** A recusa ainda não levou o foco (chegou agora, ou com o painel fora da tela). */
  const focusRef = useRef(false)

  const send = useCallback(
    (totalCents: number, run: (sent: (click: string) => void) => Promise<CardAttempt>) => {
      if (sendingRef.current) return sendingRef.current
      setSendingTotal(totalCents)
      setProblem(null)
      setPaying(true)
      let slowTimer: ReturnType<typeof setTimeout> | undefined
      /** O código do clique cujo pedido já saiu: daí, o erro pode ter cobrado (B7). */
      let sentClick: string | undefined
      const markSent = (click: string) => {
        sentClick = click
        setSent(true)
        clearTimeout(slowTimer)
        slowTimer = setTimeout(() => setSlow(true), SLOW_SEND_MS)
      }
      const sending = run(markSent)
        // O erro que ninguém esperava: antes do pedido, "tente de novo"; depois, pode ter cobrado,
        // e é a resposta perdida, com o "Conferir" daquele clique (nunca "tente de novo").
        .catch((): CardProblem =>
          sentClick
            ? { message: LOST, action: 'check', click: sentClick }
            : { message: GENERIC, action: 'retry' },
        )
        .then((found) => {
          clearTimeout(slowTimer)
          setSlow(false)
          setSendingTotal(null)
          // Cobrado, a trava fica: outro "Pagar" antes de a tela sair recebe esta Promise (e o
          // painel do Pix segue dizendo que o cartão foi enviado).
          if (found === 'approved' || found === 'paid') {
            setCharged(found === 'approved' ? 'approved' : 'other')
            return
          }
          setSent(false)
          sendingRef.current = null
          focusRef.current = found !== 'left'
          setProblem(found === 'left' ? null : found)
          // Resposta perdida: pode ter cobrado; segue acompanhado até o "Conferir" concluir.
          setPaying(found !== 'left' && found.action === 'check')
          throw new Error('cartão não cobrado')
        })
      sendingRef.current = sending
      return sending
    },
    [],
  )
  /**
   * A mensagem sai: o Brick volta ("Confirmar", "Tentar de novo"), ou o Pix foi ao servidor.
   * A recusa que o cliente ainda não viu (chegou com o painel fora da tela) fica; o desafio, não.
   */
  const forget = useCallback(() => {
    // O desafio do 3DS sai sempre: o envio seguinte (o Pix, ou outro cartão) o cancela no
    // servidor antes de cobrar, e a página do banco não vale mais, vista ou não (B5).
    setProblem((current) => {
      if (current?.action === 'challenge') {
        focusRef.current = false
        return null
      }
      return focusRef.current ? current : null
    })
  }, [])
  /** Um envio em curso agora, antes mesmo do desenho que mostra o `paying`. */
  const sendingStarted = useCallback(() => sendingRef.current !== null, [])
  /** O foco pedido pela recusa que ninguém viu ainda, lido uma vez só. */
  const takeFocus = useCallback(() => {
    const focus = focusRef.current
    focusRef.current = false
    return focus
  }, [])
  /**
   * O "Conferir": o que ele concluir entra no lugar da mensagem, com o foco; a tela que saiu
   * no meio (`null`) não muda nada. `quiet`: sem o foco (a volta ao Pagamento com o desafio
   * aberto, que entra ao abrir a tela, como o Pix reaberto).
   */
  const raise = useCallback((found: CardProblem, { quiet = false }: { quiet?: boolean } = {}) => {
    focusRef.current = !quiet
    setProblem(found)
    setPaying(found.action === 'check')
  }, [])
  const check = useCallback(
    async (run: (signal: AbortSignal) => Promise<CardProblem | null>) => {
      const screen = screenRef.current
      if (checkingRef.current || !screen) return
      checkingRef.current = true
      setChecking('sent')
      try {
        const found = await run(screen.signal)
        if (found) raise(found)
      } finally {
        checkingRef.current = false
        setChecking(null)
      }
    },
    [raise],
  )

  const lost = problem?.action === 'check'
  const challenge = problem?.action === 'challenge'
  // A página do banco aberta também segura a página (`CardChallenge`).
  usePageBusy(paying && !lost)
  useWatchedPurchase(challenge ? problem.reference : null)
  return {
    problem,
    sendingTotal,
    paying,
    slow,
    sent,
    sendingStarted,
    checking,
    lost,
    challenge,
    charged,
    send,
    forget,
    takeFocus,
    check,
    raise,
  }
}

type CardPanelProps = {
  publicKey: string
  /** O Total da tela (com frete, sem o desconto do Pix): o valor do Brick e das parcelas. */
  totalCents: number
  /** As linhas do resumo: o total dos produtos que vai ao servidor é o delas. */
  lines: CartLineData[]
  turnstileSiteKey: string
  /** A espera pela tentativa em curso, a mesma do Pix, guardada por quem usa. */
  watch: ReturnType<typeof usePixWatch>
  /** O envio do "Pagar" e o que ele deixou a mostrar, guardados por quem usa. */
  card: ReturnType<typeof useCardSend>
}

/**
 * O painel do Cartão (spec "Telas" 15 e 16): o Card Payment Brick do Mercado Pago, montado
 * só com o Cartão marcado. O valor é o Total da tela (`totalCents`,
 * a mesma conta do resumo); mudou, o Brick é desmontado e montado com o novo (o
 * `update({ amount })` do Brick não muda as parcelas), com o esqueleto de novo; o mesmo
 * se o e-mail ou o CPF da Entrega mudarem com ele na tela. "Tentar de novo" monta outro (e
 * baixa o SDK de novo, se ele falhou), com o foco no painel.
 *
 * "Pagar" (o `onSubmit` do Brick), uma tentativa por vez, guardada por quem usa (`card`,
 * do `useCardSend`), e um pagamento por vez na tela: com um "Gerar código Pix" em envio,
 * o "Pagar" espera a resposta dele antes de ir ao servidor. Trocar de forma no meio do envio não o perde; o painel que volta com
 * ele ainda em voo mostra só o aviso do envio, sem o Brick (o resultado é do cartão já
 * enviado, não de outro digitado agora), e a recusa que chega com o painel fora da tela
 * leva o foco na volta. Vai só o CPF do titular; token novo do Turnstile; o `initiate`
 * (`usePaymentAttempt`) com o token do cartão, a bandeira, as parcelas e o CPF
 * do titular, mais o CPF da compradora, a Entrega e o frete e o total dos produtos que a
 * tela mostra (o valor do Brick nunca vai: quem cobra é o servidor) e a identificação do
 * aparelho, se o script de segurança já a criou (`useDeviceId`). Nada do cartão fica no
 * estado nem no navegador. A Promise que o Brick espera só resolve se cobrou; em todo o
 * resto rejeita, também quando a tela sai para a Entrega (sem o CPF da compradora, ou com a
 * forma de envio ou o endereço recusados). As respostas:
 * - recusado (os status de `NOT_CHARGING`, os que não cobram): a mensagem da
 *   categoria do motivo (`refusalMessage`) com o foco, e o Brick volta ao formulário
 *   para outro cartão; a recusa que pausou o cartão (`cardPaused`, D-0044): a mensagem da
 *   pausa (`pausedMessage`), sem o Brick;
 * - qualquer outro status (`approved`, `in_process`, `pending`, `authorized`, um
 *   desconhecido): a Confirmação da tentativa (a Promise resolve);
 * - as recusas do servidor pela `paymentRefusal`, como no Pix: `frete_mudou`/`total_mudou`
 *   → o resumo com o valor novo e "Confirmar", sem o Brick (nada a pagar antes); se o
 *   carrinho relido não soma o total do servidor, o erro e o Brick para tentar de novo;
 *   `frete_indisponivel`/`frete_nao_confirmado`/`endereco_cep` → a Entrega, com a mensagem
 *   no lugar a corrigir (`target`);
 *   `itens` ou 409 sem
 *   código → o carrinho lido de novo (comprado, a guarda o tira do navegador) e "Voltar ao
 *   carrinho"; `cartao_pausado` (o teto de recusas, D-0044) → a mensagem, sem o Brick; o
 *   resto → a mensagem com o foco e o Brick pronto;
 * - a tentativa em curso (`confirmando`, também o 502 do cartão cobrado e não registrado, ou
 *   sem resposta definitiva do Mercado Pago;
 *   `em_andamento`): o Brick sai, e fica a mensagem com o foco. A tela espera, por 2 min 30 s
 *   (`CONFIRMING_WAIT_MS`), a tentativa que o servidor indicou (`watch.confirm` no
 *   `confirmando`, `watch.follow` no `em_andamento`), sem nenhum botão (ela ainda pode
 *   cobrar); confirmada → a Confirmação dela; recusada → a recusa da categoria que o servidor
 *   mandou; cancelada, expirada ou sem categoria → a genérica; sem cobrança → `NOT_CHARGED`;
 *   tentativa anterior → `EARLIER_NOT_DONE`: no lugar da mensagem, anunciada sem mexer no foco,
 *   e "Tentar de novo" traz o Brick de volta; sem notícia (a espera acabou, ou o servidor não a
 *   conhece) → a resposta perdida (`LOST`, cor de aviso) e "Conferir", que volta a acompanhá-la (decisão
 *   do dono, 07/12/2026: nunca "tente de novo" no cartão sem saber se cobrou); até ele, o Pix
 *   também não gera. Sem tentativa indicada: no `em_andamento`, a mensagem com o Brick
 *   pronto; no `confirmando`, a resposta perdida e "Conferir" pelo clique. A recusa entra em
 *   cor de erro (a espera, em cor de aviso).
 * - o pagamento anterior não confirmado (o 503 `conferindo_anterior`, P-1112, deste painel ou do
 *   Pix): sem o Brick nem botão, a mensagem do servidor enquanto a tela pergunta pelo pagamento
 *   anterior (`watch.previousWaiting`); `livre` → "O pagamento anterior não foi concluído…" e
 *   "Tentar de novo" traz o Brick; comprado → a Confirmação; sem resposta no fim → `LOST` e
 *   "Conferir", que volta a perguntar.
 * Com uma tentativa sendo confirmada (`watch.confirming`, também a que veio do Pix), o
 * painel mostra só a mensagem dela: nada a pagar de novo.
 * Sem o CPF da compradora em memória (a volta depois do F5), o Brick nunca abre: no lugar dele,
 * a frase e "Ir para a Entrega"; a recusa fica com "Tentar de novo"; eles e "Usar outro cartão"
 * levam à Entrega antes (P-2495).
 */
export function CardPanel({
  publicKey,
  totalCents,
  lines,
  turnstileSiteKey,
  watch,
  card,
}: CardPanelProps) {
  const { cpf, requestFocus } = useCheckoutState()
  // O e-mail da conta, o mesmo da cobrança: o guardado na Entrega pode ser o de antes de uma troca.
  const email = useAuth().user?.email ?? null
  const router = useRouter()
  const askLogin = useAskLogin()
  const {
    attempt: tryPayment,
    container,
    interactive,
    productsCents,
    cartID,
    confirmShown,
  } = usePaymentAttempt({ lines, turnstileSiteKey, watch })

  const { problem, sendingTotal, takeFocus } = card
  /** "Tentar de novo" da falha de carga: outro Brick. */
  const [brickRound, setBrickRound] = useState(0)
  /** O envio em voo saiu deste painel (o de um painel de antes só mostra o aviso). */
  const [sentHere, setSentHere] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const messageRef = useRef<HTMLParagraphElement>(null)

  // A recusa leva o foco à mensagem uma vez: ao chegar ou, se chegou com o painel fora da
  // tela, quando ele volta; a que o cliente já viu, não.
  useEffect(() => {
    if (problem && takeFocus()) messageRef.current?.focus()
  }, [problem, takeFocus])
  // Cobrado (B1): o formulário sai, e o foco que estava nele (ou perdido no `<body>`) vai à
  // mensagem de aprovado, ou ao painel.
  // Com o foco noutro lugar (a escolha da forma), ele fica, e o aprovado é dito pelo aviso.
  const { charged } = card
  // Depois do 1º desenho (`UNFOCUSED_SAY_MS`): com o painel montando agora, a região nasce vazia.
  const [approvedUnfocused, setApprovedUnfocused] = useState(false)
  useEffect(() => {
    if (!charged) return
    const panel = panelRef.current
    const active = document.activeElement
    if (!panel || !(active === document.body || active === null || panel.contains(active))) {
      if (charged !== 'approved') return
      const timer = setTimeout(() => setApprovedUnfocused(true), UNFOCUSED_SAY_MS)
      return () => clearTimeout(timer)
    }
    ;(messageRef.current ?? panel).focus()
  }, [charged])

  const retry = () => {
    setBrickRound((count) => count + 1)
    panelRef.current?.focus()
  }
  /** O Brick volta: com o valor novo conferido, ou para outra tentativa depois da espera. */
  const showBrick = () => {
    // Sem o CPF em memória (a volta depois de um F5), o "Pagar" levaria à Entrega e o cartão
    // digitado se perderia: a Entrega pede o CPF antes de o formulário abrir.
    if (!cpf) {
      requestFocus('cpf')
      router.push('/checkout/entrega')
      return
    }
    // O "Confirmar" do frete novo: a cliente o viu no resumo e no Brick que volta.
    if (problem?.action === 'confirm') confirmShown(problem.message)
    // O "Tentar de novo" do pagamento anterior que acabou `livre` (P-1112): a espera dele sai.
    watch.forgetPrevious()
    card.forget()
    panelRef.current?.focus()
  }
  /** O "Conferir" do pagamento anterior (P-1112): pergunta de novo, com o foco na mensagem. */
  const checkPrevious = () => {
    watch.checkPrevious()
    messageRef.current?.focus()
  }

  /** A Confirmação da tentativa; o roteador falhou, ela abre numa carga nova. */
  const toConfirmation = (reference: string) => openConfirmation(router, reference)

  /**
   * Uma tentativa: `paid` se cobrou (a tela vai à Confirmação); `left` se nada foi cobrado
   * e não há o que mostrar (a tela saiu para a Entrega, ou o painel saiu da tela no meio da
   * verificação anti-robô: `AttemptEnd`); senão, o que mostrar.
   */
  async function pay(formData: CardFormData, sent: (click: string) => void): Promise<CardAttempt> {
    const holder = formData.payer?.identification
    const holderCpf = holder?.type === 'CPF' ? (holder.number ?? '').replace(/\D/g, '') : ''
    if (!holderCpf) return { message: CPF_ONLY, action: 'retry' }
    const end = await tryPayment(
      {
        method: 'card',
        token: formData.token,
        paymentMethodID: formData.payment_method_id,
        installments: formData.installments,
        holderCpf,
      },
      // A recusa que o Pix guardou é de antes desta tentativa, que vai ao servidor agora (o
      // frete ou o estado dela pode mudar); daqui, o relógio do "Ainda processando".
      (click) => {
        watch.forgetProblem()
        sent(click)
      },
      // Um pagamento por vez: com um "Gerar código Pix" em envio, espera a resposta dele.
      watch.idle,
    )
    if (end.kind === 'left') return 'left'
    if (end.kind === 'answered') {
      const { status, recusa, reference, cardPaused } = end.outcome
      if (NOT_CHARGING.has(status)) {
        return cardPaused
          ? { message: pausedMessage(recusa), action: 'paused', until: pauseEnd() }
          : { message: refusalMessage(recusa), action: 'retry' }
      }
      // O banco pede a confirmação da compra (3DS): nada cobrado ainda, a página dele na tela.
      if (end.outcome.challengeUrl) {
        return {
          message: CHALLENGE,
          action: 'challenge',
          url: end.outcome.challengeUrl,
          reference,
          until: new Date(Date.now() + CHALLENGE_WAIT_MS).toISOString(),
        }
      }
      // O desafio sem a página do banco (P-1190): ninguém o conclui, e a order venceria em até
      // 40 min sem cobrar. O texto do 3DS não concluído e o Brick; o próximo pagamento do
      // carrinho cancela o desafio no servidor antes de cobrar.
      if (end.outcome.challengeMissing) {
        return { message: refusalMessage('autenticacao'), action: 'retry' }
      }
      // Cobrado: daqui em diante nenhum erro vira "tente de novo" (o `catch` do envio).
      toConfirmation(reference)
      return status === 'approved' ? 'approved' : 'paid'
    }
    const { message, productsCents: cents } = end
    switch (end.step) {
      case 'confirm':
        return {
          message,
          action: 'confirm',
          ...(cents === undefined ? {} : { productsCents: cents }),
        }
      case 'wait':
        // Sem a tentativa indicada não há o que esperar, e ela pode ter cobrado: a resposta
        // perdida e "Conferir" pelo clique (decisão do dono, 07/12/2026: nunca "tente de novo").
        if (!end.reference) {
          return { message: LOST, action: 'check', ...(end.click ? { click: end.click } : {}) }
        }
        return {
          message,
          action: 'wait',
          awaited: true,
          click: end.click,
          reference: end.reference,
          ...(end.earlier ? { earlier: true } : {}),
        }
      case 'ongoing':
        // Sem a tentativa indicada não há o que esperar: a mensagem, com o Brick pronto.
        return end.watched
          ? {
              message,
              action: 'wait',
              awaited: true,
              click: end.click,
              reference: end.reference,
              ...(end.earlier ? { earlier: true } : {}),
            }
          : { message, action: 'retry' }
      // O Pix desta compra sendo gerado (P-1106): ele não cobra até o código chegar, e este cartão
      // não foi ao Mercado Pago. A mensagem do servidor com o Brick pronto, nunca "Conferir".
      case 'generating':
        return { message: PIX_GENERATING, action: 'retry', generating: true }
      // O pagamento anterior não confirmado (P-1112): este cartão não foi ao Mercado Pago, e a tela
      // já pergunta pelo anterior (`watch.previousWaiting`), sem o Brick nem botão.
      case 'previous':
        return { message, action: 'wait', previous: true }
      case 'lost':
        // Nunca "tente de novo" no cartão sem saber se cobrou: "Conferir" (G10a-2).
        return { message: LOST, action: 'check', ...(end.click ? { click: end.click } : {}) }
      case 'paused':
        return { message, action: 'paused', until: pauseEnd() }
      case 'cart':
      case 'retry':
        return { message, action: end.step }
    }
  }

  const submit = (formData: CardFormData) => {
    setSentHere(true)
    return card.send(totalCents, (sent) => pay(formData, sent))
  }

  /**
   * "Conferir" (G10a-2). Com a tentativa que a tela esperava (`reference`, o fim da espera sem
   * notícia): volta a acompanhá-la. Senão, pergunta pela tentativa do clique sem resposta:
   * achou, ou o carrinho já foi pago por outra tentativa → a tela a acompanha ("sendo
   * confirmado"; paga → a Confirmação); nada → o Brick de volta, com a mensagem; sem resposta
   * → a mesma mensagem e "Conferir" de novo.
   */
  const confer = ({
    click,
    reference,
    earlier,
    challenged,
  }: Pick<CardProblem, 'click' | 'reference' | 'earlier' | 'challenged'>) =>
    card.check(async (signal): Promise<CardProblem | null> => {
      const follow = (found: string, before?: true): CardProblem => {
        watch.confirm(CONFIRMING, found)
        return {
          message: CONFIRMING,
          action: 'wait',
          awaited: true,
          click,
          reference: found,
          ...(before ? { earlier: before } : {}),
          ...(challenged ? { challenged } : {}),
        }
      }
      // A tentativa que a tela esperava segue sendo a mesma (anterior ou não).
      if (reference) return follow(reference, earlier)
      const unknown: CardProblem = { message: LOST, action: 'check', ...(click ? { click } : {}) }
      if (cartID === undefined || !click) return unknown
      const found = await checkAttempt({ cartID, click, signal })
      if (found === 'left') return null
      if (found === 'signedOut') {
        askLogin()
        return null
      }
      if (found === 'unknown') return unknown
      if (found === 'none') return { message: NOT_FOUND, action: 'retry' }
      return follow(found.reference)
    })
  /**
   * O envio de um painel que já saiu da tela, sem resposta ou já cobrado (a tela está
   * saindo para a Confirmação): nada a pagar agora.
   */
  // A resposta perdida não é envio: o painel que volta mostra a mensagem e o "Conferir".
  const waiting = card.paying && !sentHere && !card.lost

  /** A espera pela tentativa em curso deste painel acabou sem confirmação: o que houve. */
  // Sem notícia da tentativa (a espera acabou, ou o servidor não a conhece): pode ter cobrado.
  // Nunca "tente de novo" no cartão (decisão do dono, 07/12/2026): `LOST` e "Conferir".
  const unchecked = !!problem?.awaited && watch.unconfirmed === 'unchecked'
  // Recusada com o cartão pausado (a recusa tardia que pausou, B2): a frase da pausa, também na
  // tentativa anterior (a pausa é da conta).
  const pausedUntil = problem?.awaited ? watch.unconfirmedPausedUntil : undefined
  const unconfirmed =
    problem?.awaited && watch.unconfirmed
      ? unchecked
        ? LOST
        : pausedUntil
          ? pausedMessage(watch.unconfirmedRefusal)
          : // fechada sem nada no Mercado Pago: não é recusa do cartão (decisão do dono, 07/12/2026)
            watch.unconfirmed === 'sem_cobranca' ||
              (problem.challenged &&
                (watch.unconfirmed === 'cancelado' || watch.unconfirmed === 'expirado'))
            ? NOT_CHARGED
            : // a tentativa anterior acabou sem cobrar: este cartão nunca foi recusado (dono, 07/12/2026)
              problem.earlier
              ? EARLIER_NOT_DONE
              : // o motivo que o servidor mandou (o banco recusou depois do desafio do 3DS, P-1132)
                refusalMessage(watch.unconfirmedRefusal)
      : null
  /**
   * A tentativa sendo confirmada vem antes de tudo (só a mensagem dela); acabada a espera
   * sem confirmação, o que houve no lugar da mensagem guardada. O "Confirmar" do
   * `total_mudou` só com o resumo já no total que o servidor vai cobrar.
   */
  /**
   * O pagamento anterior (P-1112, do Cartão ou do Pix): enquanto a tela pergunta, a mensagem do
   * servidor, sem o Brick nem botão; `livre`, o texto do dono e "Tentar de novo" (o Brick volta);
   * sem resposta no fim, a resposta perdida e "Conferir" (nunca "tente de novo" sem saber).
   */
  const previousView: CardProblem | null = watch.previousWaiting
    ? { message: watch.previousWaiting, action: 'wait', previous: true }
    : watch.previousEnd === 'livre'
      ? { message: EARLIER_NOT_DONE, action: 'wait', ended: true, previous: true }
      : watch.previousEnd === 'conferindo'
        ? { message: LOST, action: 'check', previous: true }
        : null
  const shown: CardProblem | null = card.charged
    ? // Cobrado, a caminho da Confirmação: o aviso de aprovado (B1), ou nada (a Confirmação diz).
      card.charged === 'approved'
      ? { message: CARD_APPROVED, action: 'paid' }
      : null
    : watch.confirming
      ? { message: watch.confirming, action: 'wait' }
      : // O Pix desta aba sendo gerado (P-1106): nada a cobrar no cartão até o código chegar.
        watch.generating
        ? { message: PIX_GENERATING, action: 'wait', generating: true }
        : previousView
          ? previousView
          : problem?.previous
            ? null
            : problem?.productsCents !== undefined && problem.productsCents !== productsCents
              ? { message: GENERIC, action: 'retry' }
              : problem && unconfirmed
                ? unchecked
                  ? {
                      message: LOST,
                      action: 'check',
                      click: problem.click,
                      reference: problem.reference,
                      ...(problem.earlier ? { earlier: true } : {}),
                    }
                  : pausedUntil
                    ? { message: unconfirmed, action: 'paused', until: pausedUntil }
                    : { ...problem, message: unconfirmed, ended: true }
                : waiting
                  ? { message: CARD_SENDING, action: 'wait' }
                  : problem
  const view = shown
  // Sem o CPF em memória (a volta depois do F5), o Brick nunca abre: o "Pagar" levaria à Entrega,
  // e o cartão digitado se perderia (P-2495). No lugar dele, sem mensagem, a frase e "Ir para a
  // Entrega"; com a recusa (o fim do desafio da volta), "Tentar de novo". Os dois são `showBrick`,
  // que leva à Entrega com o foco no CPF.
  const brickPlace = !card.charged && (!view || view.action === 'retry')
  const brick = brickPlace && !!cpf
  const cpfFirst = brickPlace && !cpf && !view
  const retryWithoutCpf = brickPlace && !cpf && view?.action === 'retry'
  /** A pausa do cartão acabou (P-1190): o Brick pode voltar. */
  const pauseOver = usePassed(view?.action === 'paused' ? view.until : undefined)
  /**
   * O botão que traz o Brick de volta: nenhum enquanto uma tentativa é conferida (ela ainda
   * pode cobrar); acabada a espera com a tentativa recusada, cancelada, vencida ou sem
   * cobrança (fechada sem nada no Mercado Pago), sim; o cartão pausado, só depois da pausa
   * (texto do dono, 17/12/2026); a recusa sem o CPF em memória, "Tentar de novo" no lugar do Brick.
   */
  const brickBack =
    view?.action === 'confirm'
      ? 'Confirmar'
      : view?.action === 'wait' &&
          !watch.confirming &&
          !watch.generating &&
          !watch.previousWaiting &&
          !waiting &&
          (view.ended || !view.awaited)
        ? 'Tentar de novo'
        : view?.action === 'paused' && pauseOver
          ? 'Tentar o cartão de novo'
          : retryWithoutCpf
            ? 'Tentar de novo'
            : null
  const brickTotal = sendingTotal ?? totalCents

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      data-slot="card-panel"
      className="grid justify-items-stretch gap-3"
    >
      {brick ? (
        <CardBrick
          key={`${brickRound}:${brickTotal}:${email}:${cpf}`}
          publicKey={publicKey}
          totalCents={brickTotal}
          email={email}
          cpf={cpf}
          onRetry={retry}
          onSubmit={submit}
          sending={card.paying}
          sendingStarted={card.sendingStarted}
        />
      ) : null}
      {cpfFirst ? (
        <>
          <p className="text-pretty">{CPF_FIRST}</p>
          <Button
            variant="highlight"
            size="lg"
            onClick={showBrick}
            className="w-full justify-self-start sm:w-auto"
          >
            Ir para a Entrega
          </Button>
        </>
      ) : null}
      {view ? (
        <CardAlert
          ref={messageRef}
          focusable
          tone={
            view.action === 'paid'
              ? 'success'
              : // o "sem cobrança" e o fim da tentativa anterior nunca têm cara de recusa (dono, 07/12/2026)
                view.message === NOT_CHARGED ||
                  view.message === EARLIER_NOT_DONE ||
                  view.generating ||
                  (!view.ended &&
                    (view.action === 'confirm' ||
                      view.action === 'wait' ||
                      view.action === 'check' ||
                      view.action === 'challenge'))
                ? 'warning'
                : 'error'
          }
          className="text-pretty"
        >
          {view.message}
        </CardAlert>
      ) : null}
      {/* Sem `url`: o desafio da volta ao Pagamento (F5), sem a página do banco (P-2425); a
          espera e "Usar outro cartão" seguem iguais. */}
      {view?.action === 'challenge' && view.reference && view.until ? (
        <>
          <CardChallenge
            // Outro desafio (outro "Pagar"): outra página e outra espera.
            key={view.reference}
            {...(view.url ? { url: view.url } : {})}
            reference={view.reference}
            until={view.until}
            onComplete={() => void confer({ reference: view.reference, challenged: true })}
            onPaid={toConfirmation}
            onEnd={(found: ChallengeEnd) => card.raise(found)}
          />
          <Button variant="secondary" size="md" onClick={showBrick} className="justify-self-start">
            Usar outro cartão
          </Button>
        </>
      ) : null}
      {brickBack ? (
        <Button
          variant="highlight"
          size="lg"
          onClick={showBrick}
          className="w-full justify-self-start sm:w-auto"
        >
          {brickBack}
        </Button>
      ) : null}
      {view?.action === 'check' && (view.click || view.reference || view.previous) ? (
        <Button
          variant="highlight"
          size="lg"
          pending={card.checking !== null}
          onClick={view.previous ? checkPrevious : () => void confer(view)}
          className="w-full justify-self-start sm:w-auto"
        >
          Conferir
        </Button>
      ) : null}
      {/* O envio que passa de 10 s: o cliente não fecha a página no meio (texto do dono). A
          região existe desde o 1º desenho, vazia e fora da vista (`sr-only`, nunca `hidden`, que a
          tiraria da árvore de acessibilidade), para o anúncio sair (Formulários 6). */}
      <p
        data-slot="card-slow"
        role="status"
        className="text-sm text-pretty text-texto-secundario empty:sr-only"
      >
        {card.slow ? STILL_PROCESSING : ''}
      </p>
      {view?.action === 'cart' ? (
        <Button asChild variant="secondary" size="md" className="justify-self-start">
          <Link href="/carrinho" onClick={openCartFresh}>
            Voltar ao carrinho
          </Link>
        </Button>
      ) : null}
      {/* O fim da espera troca a mensagem sem mexer no foco: o leitor ouve por aqui. Desde o
          1º desenho, para o anúncio sair (docs/04-frontend/formularios.md, Formulários 6). */}
      <p data-slot="card-notice" aria-live="polite" className="sr-only">
        {approvedUnfocused
          ? CARD_APPROVED
          : ((watch.previousEnd ? previousView?.message : null) ?? unconfirmed ?? '')}
      </p>
      {/* O desafio da Cloudflare, se ela pedir interação (sem ela, nada aparece). */}
      <TurnstileSlot container={container} interactive={interactive} />
    </div>
  )
}
