'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

import { CartJoinError } from '@/components/Cart/CartJoinError'
import { CartLoadError } from '@/components/Cart/CartLoadError'
import { Price } from '@/components/store/Price'
import { LoadingAnnouncer, SkeletonText } from '@/components/store/Skeleton'
import { PixMark } from '@/components/ui/pixMark'
import { Button } from '@/components/ui/button'
import { cartSummary } from '@/lib/cart/lines'
import { OPEN_PIX_WAIT_MS } from '@/lib/checkout/deadline'
import { orderTotals, PAYMENT } from '@/lib/payment'
import { TOO_MANY_REQUESTS } from '@/lib/rateLimit/messages'
import { shippingName } from '@/lib/shipping/services'
import type { Cart } from '@/payload-types'
import { cn } from '@/utilities/cn'

import { fetchOpenPix, OPEN_PIX_UNKNOWN } from './api'
import { CardAlert } from './CardAlert'
import { CardPanel, useCardSend } from './CardPanel'
import { CheckoutNoScript } from './CheckoutNoScript'
import { useCheckoutState } from './CheckoutState'
import {
  CARD,
  CONTAINER,
  FOOTER_BELOW_FOLD,
  FORM_CELL,
  GRID,
  SUMMARY_CELL,
  SummarySkeleton,
} from './CheckoutStepLayout'
import { CheckoutSteps } from './CheckoutSteps'
import { CheckoutSummary } from './CheckoutSummary'

import { DeliveryRecap, DeliveryRecapSkeleton } from './DeliveryRecap'
import { openConfirmation } from './openConfirmation'
import { CARD_RELEASED, CONFIRMING } from './paymentRefusal'
import { PixPanel, useOutdatedPix, usePixWatch } from './PixPanel'
import { useCheckoutGuard } from './useCheckoutGuard'
import { useStepHeadingFocus } from './useStepHeadingFocus'

type Method = 'pix' | 'card'

const TITLE = 'Como você quer pagar?'

/** Os textos de cada forma (o `.pay-method` de checkout-pagamento.html, sem o Boleto). */
const PIX = {
  name: 'Pix',
  note: 'Aprovação na hora, direto no app do seu banco',
  tag: `${PAYMENT.pixDiscountPercent}% de desconto nos produtos`,
} as const
const CARD_NAME = 'Cartão de crédito'
/** Uma linha de parcelas do tamanho da real, para o esqueleto (o Total ainda não chegou). */
const INSTALLMENTS_PLACEHOLDER = 'ou 3x de R$ 00,00 sem juros no cartão (total R$ 000,00)'

/**
 * As caixas de uma forma, iguais na tela pronta e no esqueleto. A linha da nota
 * existe sempre (sem parcelas, vazia): a caixa não muda de altura com o Total.
 */
const METHOD = {
  box: 'overflow-hidden rounded-controle border transicao-suave',
  head: 'flex items-center gap-3 px-4 py-3.75',
  radio: 'size-4 shrink-0',
  body: 'min-w-0 flex-1',
  nameRow: 'flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semiforte',
  tag: 'rounded-pill border px-2 py-px text-xs font-semiforte whitespace-nowrap',
  note: 'block min-h-[1lh] text-xs text-pretty text-texto-secundario',
} as const

/**
 * Uma forma de pagamento (`.pay-method`): o rótulo inteiro marca o rádio nativo (à
 * vista, como o protótipo). O nome do rádio é só o da forma; a nota e o selo são a
 * descrição. Escolhida: borda dourada e fundo do cartão (o rádio marcado diz o estado,
 * não só a cor). `panel` é o que a forma mostra escolhida (`PixPanel` ou
 * `CardPanel`); sem ele, nada abaixo do rótulo. `mark` é o símbolo antes do nome,
 * decorativo (o nome do rádio não o repete).
 */
function PaymentMethod({
  group,
  value,
  label,
  note,
  tag,
  checked,
  onChoose,
  panel,
  mark,
}: {
  /** O `name` comum dos rádios: um grupo nativo (setas e um ponto de Tab). */
  group: string
  value: Method
  label: string
  note: ReactNode
  tag?: string
  checked: boolean
  onChoose: (method: Method) => void
  panel?: ReactNode
  mark?: ReactNode
}) {
  const id = useId()
  return (
    <div
      data-slot="payment-method"
      className={cn(
        METHOD.box,
        'border-borda-padrao bg-superficie-base has-[:checked]:border-acao-destaque-forte has-[:checked]:bg-superficie-cartao',
      )}
    >
      <label className={cn(METHOD.head, 'cursor-pointer')}>
        <input
          type="radio"
          name={group}
          value={value}
          checked={checked}
          onChange={() => onChoose(value)}
          aria-labelledby={`${id}name`}
          aria-describedby={tag ? `${id}note ${id}tag` : `${id}note`}
          className={cn(METHOD.radio, 'cursor-pointer accent-acao-destaque-forte')}
        />
        <span className={METHOD.body}>
          <span className={METHOD.nameRow}>
            {mark}
            <span id={`${id}name`} className="text-texto-primario">
              {label}
            </span>
            {tag ? (
              <span
                id={`${id}tag`}
                className={cn(
                  METHOD.tag,
                  'border-feedback-sucesso-texto text-feedback-sucesso-texto',
                )}
              >
                {tag}
              </span>
            ) : null}
          </span>
          <span id={`${id}note`} className={METHOD.note}>
            {note}
          </span>
        </span>
      </label>
      {checked && panel ? (
        <div data-slot="payment-panel" className="px-4 pb-4.5 sm:pl-11">
          {panel}
        </div>
      ) : null}
    </div>
  )
}

/** Um texto falso com o tamanho do real (o `SkeletonCopy` em linha, sem quebrar o bloco). */
function SkeletonInline({ className, children }: { className?: string; children: string }) {
  return (
    <span className={cn('relative', className)}>
      <span className="invisible">{children}</span>
      <span className="esqueleto absolute inset-x-0 inset-y-0.5 rounded-miudo" />
    </span>
  )
}

/**
 * Uma forma falsa com as caixas do `PaymentMethod` e os textos dele (quebram igual);
 * `mark` reserva o lugar do símbolo (os 24 px do `PixMark`).
 */
function PaymentMethodSkeleton({
  name,
  note,
  tag,
  mark = false,
}: {
  name: string
  note: string
  tag?: string
  mark?: boolean
}) {
  return (
    <div className={cn(METHOD.box, 'border-borda-padrao')}>
      <div className={METHOD.head}>
        <span className={cn(METHOD.radio, 'esqueleto rounded-pill')} />
        <span className={METHOD.body}>
          <span className={METHOD.nameRow}>
            {mark ? <span className="esqueleto size-6 shrink-0 rounded-miudo" /> : null}
            <SkeletonInline>{name}</SkeletonInline>
            {tag ? (
              <SkeletonInline className={cn(METHOD.tag, 'border-transparent')}>
                {tag}
              </SkeletonInline>
            ) : null}
          </span>
          <SkeletonInline className={METHOD.note}>{note}</SkeletonInline>
        </span>
      </div>
    </div>
  )
}

/**
 * Esqueleto enquanto a guarda confere o carrinho e o estado do checkout (spec
 * "Carregando"; docs/04-frontend/telas/checkout.md, Checkout 5): a mesma grade, o resumo do pedido,
 * o resumo da Entrega (com o texto gravado, quando o estado já foi lido) e o cartão
 * das formas, com as caixas e os textos da tela pronta: o rodapé não sai do lugar
 * quando ela chega. Anuncia "Carregando…" uma vez; os blocos ficam ocultos do leitor.
 */
function PaymentSkeleton() {
  const { contact, delivery, shipping } = useCheckoutState()
  const recap = contact && delivery && shipping ? { contact, delivery, shipping } : null
  return (
    <div data-slot="payment-skeleton">
      <LoadingAnnouncer />
      <div aria-hidden className={GRID}>
        <div className={SUMMARY_CELL}>
          <SummarySkeleton />
        </div>
        <div data-slot="payment-task" className={cn(FORM_CELL, 'flex flex-col gap-4')}>
          <DeliveryRecapSkeleton recap={recap} />
          <div className={CARD}>
            <SkeletonText className="mb-4 font-display text-xl leading-titulo" bar="h-5 w-52" />
            <div className="grid gap-2.5">
              <PaymentMethodSkeleton name={PIX.name} note={PIX.note} tag={PIX.tag} mark />
              <PaymentMethodSkeleton name={CARD_NAME} note={INSTALLMENTS_PLACEHOLDER} />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * A tela do Pagamento (spec "Telas" 11, 12, 14, 15 e 18; checkout-pagamento.html): as
 * etapas, o `h1` (só para o leitor; recebe o foco ao chegar de outra tela,
 * `useStepHeadingFocus`), o aviso sem JavaScript (`CheckoutNoScript`) e, num bloco
 * escondido sem ele, a tela pela guarda de entrada (`useCheckoutGuard`).
 *
 * Ao abrir, antes de tudo, o Pix aberto (spec "Telas" 14; Servidor 8): com a Entrega
 * gravada e o carrinho conhecido, `fetchOpenPix` (sem CPF), sem esperar a guarda, que
 * recebe `pixReopen: 'checking'` até a resposta. Pix válido e com o frete que a tela
 * mostra → `'available'` (abre sem pedir o CPF) com o Pix marcado e o código à vista (vencido
 * há pouco, ainda na folga, sem o código: "venceu, se já pagou aparece aqui", P-1213);
 * nenhum (ou o frete foi recotado com outro preço: o QR cobraria outro total) →
 * `'none'` (sem o CPF, a Entrega); o limite, o erro do servidor, a falta de conexão e a
 * falta de resposta no prazo (`OPEN_PIX_WAIT_MS`, acima do teto da rota; o pedido é abortado)
 * → `'limited'`: não se sabe, e a tela mostra a frase com "Tentar de novo", sem as formas (a tela
 * nunca fica no esqueleto para sempre). A tela espera a resposta no
 * esqueleto também com o CPF em memória: nada muda de lugar nem desmarca a escolha do
 * cliente quando ela chega. O Pix na tela (gerado ou reaberto) e a espera pelo pagamento dele ficam aqui
 * (`usePixWatch`): trocar de forma e voltar mostra o mesmo, e com o Cartão marcado o
 * código segue sendo conferido (pago → a Confirmação). O envio do "Pagar" do Cartão
 * também fica aqui (`useCardSend`): trocar de forma no meio dele não o perde nem deixa
 * cobrar de novo. Enquanto alguma espera ou o envio do Cartão roda, a guarda sabe
 * (`paying`): o carrinho que chega comprado não tira o cliente daqui, e as
 * linhas dela (o resumo, os totais e os painéis) seguem as de antes da compra.
 *
 * A mesma rota diz o cartão desta compra (a volta depois do F5, ou da aba que o navegador
 * recarregou na ida ao app do banco): em curso, em análise ou já comprado → `follow`, a
 * Confirmação; o desafio do banco ainda aberto → `'available'` com o Cartão marcado, "sendo
 * confirmado" e "Usar outro cartão", à espera dele até o fim que a rota deu (sem a página do
 * banco, P-2425); o cartão liberado depois de 48 h em análise (D-0107) → `'none'`, com o aviso
 * dele acima das formas. A guarda segura o carrinho comprado enquanto a rota responde
 * (`paying`): a resposta pode ser a Confirmação dele.
 *
 * Pela guarda:
 * - `checking`: o esqueleto;
 * - `error`: o carrinho não chegou (`CartLoadError`);
 * - `joinFailed`: o carrinho escolhido antes de entrar não foi para a conta (`CartJoinError`);
 * - `ready`: o resumo da Entrega (com "Alterar"), a escolha da forma e o resumo do
 *   pedido, com as linhas da guarda e o frete que o cliente viu na Entrega. Nenhuma
 *   forma vem marcada (spec, Antimetas), salvo o Pix reaberto; o resumo segue a escolha (no Pix, "Desconto
 *   Pix" e o Total do Pix) e anuncia o Total novo. As parcelas do cartão são as da
 *   vitrine, sobre o Total com frete (`installmentPlan`); sem parcelamento, sem texto.
 *   O Pix marcado mostra o `PixPanel` (gerar e mostrar o código; o Turnstile com a
 *   chave pública `turnstileSiteKey`, que a página passa); o Cartão, o `CardPanel`
 *   (o Card Payment Brick com a chave pública `mercadoPagoPublicKey` e o Total da tela;
 *   o "Pagar" dele cobra, com o mesmo Turnstile).
 */
export function PaymentStep({
  turnstileSiteKey,
  mercadoPagoPublicKey,
}: {
  turnstileSiteKey: string
  mercadoPagoPublicKey: string
}) {
  const { hydrated, email, contact, delivery, shipping, save, readLatest } = useCheckoutState()
  const cartID = (useCart().cart as Cart | undefined)?.id
  const router = useRouter()
  const [method, setMethod] = useState<Method | null>(null)
  const pix = usePixWatch()
  const { show: showPix } = pix
  const [reopen, setReopen] = useState<'checking' | 'available' | 'none' | 'limited'>('checking')
  /** A frase em `limited`: a do limite (429), a do pedido sem IP (503) ou a do "não se sabe". */
  const [limitMessage, setLimitMessage] = useState(TOO_MANY_REQUESTS)
  /** O Pix desta tentativa pago ou em análise (P-1128): a Confirmação dele. */
  const [following, setFollowing] = useState<string | null>(null)
  /** A volta achou o cartão desta compra: o desafio aberto, ou o liberado depois de 48 h. */
  const [cardBack, setCardBack] = useState<
    { kind: 'challenge'; reference: string } | { kind: 'released' } | null
  >(null)
  /** O "Tentar de novo" do limite: a resposta dele leva o foco (o botão sai da tela). */
  const retried = useRef(false)
  const choiceTitle = useRef<HTMLHeadingElement>(null)
  const limitAlert = useRef<HTMLParagraphElement>(null)
  // Entrega incompleta: não há o que perguntar (a guarda manda à Entrega).
  const incomplete = hydrated && !(email && contact && delivery && shipping)
  const pixReopen = incomplete ? 'none' : reopen
  const service = shipping?.service
  const seenCents = shipping?.seenCents
  const seenMaxDays = shipping?.maxDays
  // O "Pagar" do cartão em envio também é um pagamento acompanhado, como a espera do Pix.
  const card = useCardSend()
  const { raise: raiseCard } = card
  // O cartão sem notícia: a resposta perdida, ou a espera da tentativa dele que acabou sem
  // notícia (pode ter cobrado). Até o "Conferir" concluir, o Pix não gera e a guarda segura.
  const cardLost = card.lost || (!!card.problem?.awaited && pix.unconfirmed === 'unchecked')
  // O desafio do 3DS na tela: a página do banco pode concluir a compra, e a espera dele leva à
  // Confirmação. Só a guarda: o Pix segue (o servidor cancela o desafio antes de gerar). Também
  // a caminho da Confirmação do Pix pago (`following`): a rota pode ter acabado de criar o pedido;
  // e enquanto a rota responde, que pode mandar à Confirmação do carrinho já comprado.
  const guard = useCheckoutGuard('pagamento', {
    pixReopen,
    paying:
      pix.watching ||
      card.paying ||
      cardLost ||
      card.challenge ||
      following !== null ||
      pixReopen === 'checking',
  })
  const { lines } = guard
  // O código Pix que não bate mais com o total de agora: a marca e o cancelamento, também com o
  // Cartão marcado (o painel do Pix fechado).
  useOutdatedPix(pix, lines, guard.status === 'ready')
  const status = guard.status === 'ready' && pixReopen === 'checking' ? 'checking' : guard.status
  const titleId = useId()
  const group = useId()
  const heading = useStepHeadingFocus('pagamento')

  useEffect(() => {
    if (reopen !== 'checking' || !hydrated || cartID === undefined) return
    if (!email || !contact || !delivery || !service) return
    if (seenCents === undefined || seenMaxDays === undefined) return
    // Sem resposta no prazo, não se sabe (nunca "nenhum": um Pix novo cancelaria o QR aberto no
    // banco), e a limpeza do efeito aborta o pedido pelo controle daqui (sem `AbortSignal.any`,
    // que falta antes do iOS 17.4).
    const controller = new AbortController()
    const deadline = setTimeout(() => {
      setLimitMessage(OPEN_PIX_UNKNOWN)
      setReopen('limited')
    }, OPEN_PIX_WAIT_MS)
    fetchOpenPix(
      {
        cartID,
        contact,
        delivery,
        shipping: { service, seenCents, seenMaxDays },
      },
      controller.signal,
    ).then(
      (open) => {
        // Depois do prazo, a resposta atrasada não troca a tela que o cliente já usa.
        if (controller.signal.aborted) return
        if (open.kind === 'limited') {
          setLimitMessage(open.message)
          setReopen('limited')
          return
        }
        // Pago ou em análise (P-1128), ou o cartão desta compra em curso ou já comprado: a
        // Confirmação dele; a tela espera no esqueleto até lá.
        if (open.kind === 'follow') {
          // A Confirmação pode demorar a abrir (rede lenta): o prazo não tira a tela do esqueleto.
          clearTimeout(deadline)
          setFollowing(open.reference)
          return
        }
        // O desafio do banco ainda aberto: a espera dele, como antes da recarga, sem tirar o foco
        // (entra ao abrir a tela, como o Pix reaberto).
        if (open.kind === 'challenge') {
          raiseCard(
            {
              message: CONFIRMING,
              action: 'challenge',
              reference: open.reference,
              until: open.until,
            },
            { quiet: true },
          )
          setCardBack({ kind: 'challenge', reference: open.reference })
          setMethod('card')
          setReopen('available')
          return
        }
        if (open.kind === 'released') setCardBack({ kind: 'released' })
        if (open.kind === 'open') {
          // O resumo mostra o prazo deste Pix, o que ele cobra, não o da cotação da Entrega
          // (decisão do dono, 07/12/2026); o serviço e o valor já são os mesmos (a rota confere).
          const now = readLatest().shipping
          if (open.days && now) save({ shipping: { ...now, ...open.days } })
          showPix({ reference: open.reference, pix: open.pix }, open.overdue)
          setMethod('pix')
        }
        setReopen(open.kind === 'open' ? 'available' : 'none')
      },
      () => undefined, // abortada: pelo prazo ou ao sair da tela
    )
    return () => {
      clearTimeout(deadline)
      controller.abort()
    }
  }, [
    reopen,
    hydrated,
    cartID,
    email,
    contact,
    delivery,
    service,
    seenCents,
    seenMaxDays,
    showPix,
    raiseCard,
    save,
    readLatest,
  ])
  // Fora do efeito do pedido: o roteador nas dependências dele não aborta o pedido em curso.
  useEffect(() => {
    // O roteador que falha não deixa a tela no esqueleto: a Confirmação numa carga nova (P-1190).
    if (following) openConfirmation(router, following)
  }, [following, router])

  // A resposta do "Tentar de novo" do limite: o botão saiu da tela, e o foco vai ao que entrou no
  // lugar dele (a frase de novo, ou o título da escolha com as formas). A 1ª resposta, ao abrir
  // a tela, não move o foco.
  useEffect(() => {
    if (!retried.current || reopen === 'checking' || status !== 'ready') return
    retried.current = false
    ;(reopen === 'limited' ? limitAlert : choiceTitle).current?.focus()
  }, [reopen, status])
  const retryOpenPix = () => {
    retried.current = true
    setReopen('checking')
  }

  // Com `ready`, a guarda já conferiu a Entrega completa.
  const recap = contact && delivery && shipping ? { contact, delivery, shipping } : null
  const { totalCents } = orderTotals(cartSummary(lines).subtotalCents, shipping?.seenCents ?? null)

  return (
    <>
      <CheckoutSteps current="pagamento" />
      <div className={cn(CONTAINER, FOOTER_BELOW_FOLD)}>
        <h1 ref={heading} tabIndex={-1} className="sr-only">
          Pagamento
        </h1>
        <CheckoutNoScript />
        <div className="noscript:hidden">
          {status === 'checking' ? <PaymentSkeleton /> : null}
          {status === 'error' ? <CartLoadError /> : null}
          <CartJoinError
            shown={status === 'joinFailed'}
            onRetry={guard.retryJoin}
            retrying={guard.joinRetrying}
            onLeave={() => heading.current?.focus()}
          />
          {status === 'ready' && recap ? (
            <div className={GRID}>
              {/* A entrada do resumo, depois dos 2 blocos, só a partir de `lg` (como na Entrega). */}
              <div className={cn(SUMMARY_CELL, 'entrada-lg-2')}>
                <CheckoutSummary
                  lines={lines}
                  shipping={{
                    name: shippingName(recap.shipping.service),
                    cents: recap.shipping.seenCents,
                  }}
                  method={method}
                  ready
                />
              </div>
              <div data-slot="payment-task" className={cn(FORM_CELL, 'flex flex-col gap-4')}>
                <div className="entrada-0">
                  <DeliveryRecap {...recap} />
                </div>
                <section aria-labelledby={titleId} className={cn(CARD, 'entrada-1')}>
                  <h2
                    id={titleId}
                    ref={choiceTitle}
                    tabIndex={-1}
                    className="mb-4 font-display text-xl font-semiforte leading-titulo text-balance text-texto-primario"
                  >
                    {TITLE}
                  </h2>
                  {cardBack?.kind === 'released' && reopen !== 'limited' ? (
                    // O cartão em análise há mais de 48 h (D-0107): a cliente pode pagar de novo, e
                    // sabe o que acontece se os dois forem aprovados. Entra sem ação dela: a região
                    // viva o diz.
                    <div data-slot="card-released-notice" className="mb-4">
                      <LoadingAnnouncer label={CARD_RELEASED} />
                      <CardAlert tone="warning" className="text-pretty">
                        <span data-slot="card-released">{CARD_RELEASED}</span>
                      </CardAlert>
                    </div>
                  ) : null}
                  {/* O desafio da volta entra sem ação da cliente e sem o foco: a região viva o diz.
                      Só ele: o desafio de outro "Pagar" pede o contrário ("Siga os passos"). */}
                  {cardBack?.kind === 'challenge' &&
                  card.problem?.action === 'challenge' &&
                  card.problem.reference === cardBack.reference ? (
                    <LoadingAnnouncer label={CONFIRMING} />
                  ) : null}
                  {reopen === 'limited' ? (
                    // Não se sabe se há um Pix aberto (o limite, o pedido sem IP, o erro do servidor ou a
                    // falta de resposta), então nenhuma forma (um Pix novo cancelaria o QR que a
                    // cliente pode ter aberto no banco; P-1716).
                    // A frase entra no lugar do esqueleto sem ação do cliente: a região viva a diz.
                    <div data-slot="payment-limited" className="flex flex-col items-start gap-3">
                      <LoadingAnnouncer label={limitMessage} />
                      <CardAlert ref={limitAlert} focusable className="text-pretty">
                        {limitMessage}
                      </CardAlert>
                      <Button variant="secondary" size="md" onClick={retryOpenPix}>
                        Tentar de novo
                      </Button>
                    </div>
                  ) : (
                    <div role="radiogroup" aria-label="Forma de pagamento" className="grid gap-2.5">
                      <PaymentMethod
                        group={group}
                        value="pix"
                        label={PIX.name}
                        note={PIX.note}
                        tag={PIX.tag}
                        mark={<PixMark />}
                        checked={method === 'pix'}
                        onChoose={setMethod}
                        panel={
                          <PixPanel
                            lines={lines}
                            turnstileSiteKey={turnstileSiteKey}
                            pix={pix}
                            card={{
                              forget: card.forget,
                              paying: card.paying || cardLost,
                              lost: cardLost,
                              sent: card.sent,
                            }}
                          />
                        }
                      />
                      <PaymentMethod
                        group={group}
                        value="card"
                        label={CARD_NAME}
                        // A linha da vitrine; sem 2 parcelas, o `Price` não mostra nada.
                        note={<Price variant="installments" cents={totalCents} />}
                        checked={method === 'card'}
                        onChoose={setMethod}
                        panel={
                          <CardPanel
                            publicKey={mercadoPagoPublicKey}
                            totalCents={totalCents}
                            lines={lines}
                            turnstileSiteKey={turnstileSiteKey}
                            watch={pix}
                            card={card}
                          />
                        }
                      />
                    </div>
                  )}
                </section>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </>
  )
}
