'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

import { hasGuestCart } from '@/components/Cart/purchasedCart'
import { Price } from '@/components/store/Price'
import { LoadingAnnouncer, SkeletonText } from '@/components/store/Skeleton'
import { Button } from '@/components/ui/button'
import { Icon, type IconName } from '@/components/ui/icon'
import { cardRejectionMessage } from '@/lib/checkout/cardMessages'
import type { CheckoutStatus } from '@/lib/checkout/contract'
import { arrival, deliveryRange } from '@/lib/shipping/deliveryText'
import type { Cart } from '@/payload-types'
import { cn } from '@/utilities/cn'

import { CheckoutNoScript } from './CheckoutNoScript'
import { useCheckoutState } from './CheckoutState'
import { CARD, CONTAINER } from './CheckoutStepLayout'
import { forgetPurchasedCart } from './forgetPurchasedCart'
import { useStatusWatch } from './useStatusWatch'
import { useStepHeadingFocus } from './useStepHeadingFocus'

type Estado = CheckoutStatus['estado']
/** O que a tela mostra: nada ainda, o estado lido, ou a referência que o servidor não conhece. */
type Shown = CheckoutStatus | 'lost' | null
/** A espera: até quando (sem mudança) e se a 1ª consulta é na hora. */
type Watch = { until: string; now: boolean }

/** Quanto tempo sem mudança de estado a tela confere sozinha. */
const WAIT_MS = 5 * 60_000
const waitFrom = (now: boolean): Watch => ({
  until: new Date(Date.now() + WAIT_MS).toISOString(),
  now,
})
/** Estados que não mudam mais: a espera para. */
const FINAL: readonly Estado[] = ['pago', 'recusado', 'expirado', 'cancelado']
/**
 * Estados em que o carrinho comprado sai do navegador (`forgetPurchasedCart`): só o `pago`.
 * Em `em_analise` ele fica: a análise pode terminar em recusa, e o cliente volta ao
 * Pagamento com o carrinho.
 */
const PURCHASED: readonly Estado[] = ['pago']

const LOADING_TITLE = 'Pedido'
const STOPPED = 'Esta página parou de se atualizar sozinha.'
const NO_ANSWER = 'Não foi possível consultar o pedido agora.'
const NOTE = 'Anote o número do pedido para falar com a loja.'
const FORMA = { pix: 'Pix', card: 'Cartão de crédito' } as const

type Tone = 'sucesso' | 'aviso' | 'erro' | 'info'
const TONE: Record<Tone, string> = {
  sucesso: 'bg-feedback-sucesso-fundo text-feedback-sucesso-texto',
  aviso: 'bg-feedback-aviso-fundo text-feedback-aviso-texto',
  erro: 'bg-feedback-erro-fundo text-feedback-erro-texto',
  info: 'bg-feedback-info-fundo text-feedback-info-texto',
}

/** Uma tela de estado: título, o texto abaixo dele, o ícone e o caminho a seguir. */
type Screen = {
  key: string
  title: string
  lead: string | null
  icon: IconName
  tone: Tone
  next: 'shop' | 'payment' | null
}

/** O motivo da recusa: o do cartão pelo `status_detail`; sem ele (ou no Pix), o geral. */
const refusal = (statusDetail?: string) =>
  statusDetail?.startsWith('cc_')
    ? cardRejectionMessage(statusDetail)
    : 'Você pode tentar de novo com Pix ou com outro cartão.'

function screenOf(shown: CheckoutStatus | 'lost'): Screen {
  if (shown === 'lost') {
    return {
      key: 'lost',
      title: 'Pedido não encontrado',
      lead: 'Confira se o endereço desta página está completo.',
      icon: 'search',
      tone: 'info',
      next: 'shop',
    }
  }
  const { estado, pedido, statusDetail } = shown
  switch (estado) {
    case 'aguardando':
      return {
        key: estado,
        title: 'Confirmando seu pagamento…',
        lead: 'Assim que o Mercado Pago confirmar, o número do pedido aparece aqui.',
        icon: 'loading',
        tone: 'info',
        next: null,
      }
    case 'em_analise':
      return {
        key: estado,
        title: 'Pagamento em análise',
        lead: 'O Mercado Pago está analisando o pagamento. Quando ele responder, o resultado aparece nesta página.',
        icon: 'info',
        tone: 'aviso',
        next: null,
      }
    case 'pago':
      return {
        key: estado,
        title: pedido ? `Pedido nº ${pedido} confirmado` : 'Pedido confirmado',
        lead: pedido ? NOTE : null,
        icon: 'check',
        tone: 'sucesso',
        next: 'shop',
      }
    case 'recusado':
      return {
        key: estado,
        title: 'Pagamento não aprovado',
        lead: refusal(statusDetail),
        icon: 'alert',
        tone: 'erro',
        next: 'payment',
      }
    case 'expirado':
      return {
        key: estado,
        title: 'Código Pix vencido',
        lead: 'Este código Pix venceu. Gere um novo para pagar.',
        icon: 'alert',
        tone: 'erro',
        next: 'payment',
      }
    case 'cancelado':
      return {
        key: estado,
        title: 'Pagamento cancelado',
        lead: 'Este pagamento foi cancelado. Escolha como pagar para tentar de novo.',
        icon: 'alert',
        tone: 'erro',
        next: 'payment',
      }
  }
}

const TITLE = 'font-display text-2xl font-semiforte leading-titulo text-balance sm:text-3xl'
const ICON_FRAME = 'flex size-12 items-center justify-center rounded-pill'

/**
 * O resumo do pedido pago: itens, a conta do que foi pago (Subtotal + Entrega − "Desconto
 * Pix", quando houve, = Total pago; as linhas do `CheckoutSummary`), forma, para quem e
 * onde, e o prazo.
 */
function PaidSummary({ resumo }: { resumo: NonNullable<CheckoutStatus['resumo']> }) {
  const subtotalCents = resumo.itens.reduce((sum, item) => sum + item.unitCents * item.quantity, 0)
  return (
    <section aria-labelledby="confirmacao-resumo" className={cn(CARD, 'grid gap-4 text-left')}>
      <h2
        id="confirmacao-resumo"
        className="font-display text-lg font-semiforte leading-titulo text-texto-primario"
      >
        Resumo do pedido
      </h2>
      <ul>
        {resumo.itens.map((item, index) => (
          <li
            key={index}
            className="flex items-start justify-between gap-3 border-b border-borda-padrao py-2.5 first:pt-0"
          >
            <div className="min-w-0">
              <p className="text-sm font-medio break-words text-texto-primario">{item.title}</p>
              <p className="text-xs text-texto-secundario">Quantidade: {item.quantity}</p>
            </div>
            <Price
              as="p"
              cents={item.unitCents * item.quantity}
              className="text-sm font-semiforte whitespace-nowrap text-texto-primario"
            />
          </li>
        ))}
      </ul>
      <dl className="grid gap-2 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-texto-secundario">Subtotal</dt>
          <dd>
            <Price cents={subtotalCents} />
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-texto-secundario">Entrega</dt>
          <dd>
            <Price cents={resumo.freteCents} />
          </dd>
        </div>
        {resumo.descontoCents > 0 ? (
          // Como no `CheckoutSummary`: o sinal some para o leitor e vira a palavra "menos".
          <div className="flex justify-between gap-3 font-semiforte text-feedback-sucesso-texto">
            <dt>Desconto Pix</dt>
            <dd className="whitespace-nowrap">
              <span aria-hidden>−</span>
              <span className="sr-only">menos</span> <Price cents={resumo.descontoCents} />
            </dd>
          </div>
        ) : null}
        <div className="mt-0.5 flex items-baseline justify-between gap-3 border-t border-borda-padrao pt-3">
          <dt className="text-base font-semiforte">Total pago</dt>
          <dd>
            <Price
              cents={resumo.totalCents}
              className="font-display text-2xl font-semiforte leading-titulo"
            />
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-texto-secundario">Forma de pagamento</dt>
          <dd>{FORMA[resumo.forma]}</dd>
        </div>
      </dl>
      <div className="flex gap-3 border-t border-borda-padrao pt-4 text-sm">
        <Icon name="truck" className="mt-0.5 shrink-0 text-texto-secundario" />
        <div className="grid gap-0.5 text-texto-secundario">
          <p className="font-medio text-texto-primario">
            Entrega para {resumo.primeiroNome} — {resumo.cidade}/{resumo.uf}
          </p>
          <p>{deliveryRange(resumo.prazoMin, resumo.prazoMax)} após a confirmação</p>
          <p className="font-medio text-destaque-texto">
            chega até <span className="whitespace-nowrap">{arrival(resumo.chegaAte)}</span>
          </p>
        </div>
      </div>
    </section>
  )
}

/** O esqueleto até o 1º estado: o ícone, o título e o texto, com "Carregando…" uma vez. */
function ConfirmationSkeleton() {
  return (
    <div data-slot="confirmation-skeleton">
      <LoadingAnnouncer />
      <div aria-hidden className="flex flex-col items-center gap-3">
        <span className={cn(ICON_FRAME, 'esqueleto')} />
        <SkeletonText className={TITLE} bar="h-6 w-64 max-w-full" />
        <SkeletonText className="text-base" bar="h-3.5 w-72 max-w-full" />
      </div>
    </div>
  )
}

/**
 * A Confirmação (spec "Telas" 11 e 17; Servidor 7): o estado da compra pela referência,
 * só o que o servidor diz (a tela nunca confirma um pagamento). Pelo `useStatusWatch`:
 * na hora ao abrir, depois a cada 5 s com a aba à vista; para em estado final (`pago`,
 * `recusado`, `expirado`, `cancelado`) e na referência que o servidor não conhece; o
 * `em_analise` segue esperando (um aprovado pode aparecer em análise por alguns
 * segundos). Depois de ~5 min sem mudança de estado, para com "Atualizar" à mão.
 *
 * Cada estado tem o seu `h1` (o título dele). O 1º estado é anunciado uma vez pela
 * região viva, sem mexer no foco, salvo se o foco estava no título (ao chegar do
 * Pagamento, `useStepHeadingFocus`): aí ele vai ao título novo. Depois, cada mudança de
 * estado leva o foco ao título novo (o foco é o anúncio). Sem JavaScript, o aviso
 * (`CheckoutNoScript`) e nada mais.
 *
 * No `pago` (nunca em `em_analise`: ver `PURCHASED`), o carrinho comprado sai do navegador
 * (`forgetPurchasedCart`), e só ele: o carrinho do navegador que não foi comprado (o link
 * aberto noutro aparelho, ou esta tela reaberta com um carrinho novo) fica, com o estado do
 * checkout. Quem diz é o `purchasedAt` do carrinho do plugin; o que está em memória pode
 * ser de antes do pagamento, então a tela o lê de novo, uma vez. Se a leitura falhar, o
 * carrinho fica: o vigia da loja (`PurchasedCartWatch`) o tira na página seguinte, quando o
 * ler comprado. Nesta tela o vigia não age: o cliente vê o pedido antes de qualquer saída.
 */
export function ConfirmationView({ reference }: { reference: string }) {
  const heading = useStepHeadingFocus()
  const { clear } = useCheckoutState()
  const { cart: pluginCart, refreshCart } = useCart()
  const cart = pluginCart as Cart | undefined
  const hasCart = cart !== undefined
  /** O id do carrinho do navegador, se ele é o comprado. */
  const purchasedCartID = cart?.purchasedAt ? cart.id : undefined
  /** O carrinho já foi lido de novo depois do `pago`. */
  const reread = useRef(false)
  // Lido no 1º desenho, antes dos efeitos: no dev, o StrictMode faz o plugin apagar as
  // chaves ao montar (e regravá-las quando a leitura do carrinho volta).
  const [guestAtLoad] = useState(hasGuestCart)
  const forgotten = useRef(false)
  const [shown, setShown] = useState<Shown>(null)
  const [watch, setWatch] = useState<Watch | null>(() => waitFrom(true))
  const [notice, setNotice] = useState('')
  /** O título novo leva o foco (decidido antes de o anterior sair da página). */
  const focusNext = useRef(false)

  const key = shown === null ? null : shown === 'lost' ? 'lost' : shown.estado
  const final = shown === 'lost' || (shown !== null && FINAL.includes(shown.estado))
  const stopped = watch === null && !final

  /** Um estado novo entra na tela; o título dele leva o foco se não é o 1º, ou se o foco já estava no título. */
  const show = (next: CheckoutStatus | 'lost') => {
    focusNext.current = shown !== null || document.activeElement === heading.current
    setShown(next)
  }
  /** Um estado lido: entra na tela se mudou (e recomeça os ~5 min), e se é final. */
  const apply = (next: CheckoutStatus): 'final' | 'changed' | 'same' => {
    const isFinal = FINAL.includes(next.estado)
    if (shown !== null && shown !== 'lost' && shown.estado === next.estado) {
      return isFinal ? 'final' : 'same'
    }
    show(next)
    setWatch(isFinal ? null : waitFrom(false))
    return isFinal ? 'final' : 'changed'
  }

  useStatusWatch(watch && { reference, ...watch }, 0, {
    status: (next) => apply(next) === 'final',
    expired: (next) => {
      if (next && apply(next) !== 'same') return
      setWatch(null)
      setNotice(shown === null ? NO_ANSWER : STOPPED)
    },
    lost: () => {
      show('lost')
      setWatch(null)
    },
  })

  useEffect(() => {
    if (key === null) return
    if (focusNext.current) heading.current?.focus()
    else setNotice(heading.current?.textContent ?? '')
  }, [key, heading])

  const purchased = shown !== null && shown !== 'lost' && PURCHASED.includes(shown.estado)
  useEffect(() => {
    if (!purchased || forgotten.current) return
    if (purchasedCartID !== undefined) {
      forgotten.current = true
      forgetPurchasedCart(reference, purchasedCartID, clear, guestAtLoad)
    } else if (hasCart && !reread.current) {
      reread.current = true
      // Sem resposta, não se sabe se é o comprado: o carrinho fica (ver acima).
      void refreshCart().catch(() => undefined)
    }
  }, [purchased, purchasedCartID, hasCart, refreshCart, reference, clear, guestAtLoad])

  function refresh() {
    heading.current?.focus()
    setWatch(waitFrom(true))
  }

  const screen = shown === null ? null : screenOf(shown)
  const resumo = shown !== null && shown !== 'lost' ? shown.resumo : undefined

  return (
    <div className={CONTAINER}>
      <div className="mx-auto grid max-w-leitura gap-6 pt-6 text-center sm:pt-10">
        {screen ? (
          <div className="flex flex-col items-center gap-3">
            <span className={cn(ICON_FRAME, TONE[screen.tone])}>
              <Icon
                name={screen.icon}
                size="lg"
                className={cn(screen.icon === 'loading' && 'motion-safe:animate-spin')}
              />
            </span>
            <h1
              key={screen.key}
              ref={heading}
              tabIndex={-1}
              className={cn(TITLE, 'text-texto-primario')}
            >
              {screen.title}
            </h1>
            {screen.lead ? (
              <p className="max-w-prose text-base text-pretty text-texto-secundario">
                {screen.lead}
              </p>
            ) : null}
          </div>
        ) : (
          <h1 ref={heading} tabIndex={-1} className="sr-only">
            {LOADING_TITLE}
          </h1>
        )}
        <CheckoutNoScript />
        <div className="grid gap-6 noscript:hidden">
          {shown === null && !stopped ? <ConfirmationSkeleton /> : null}
          {resumo ? <PaidSummary resumo={resumo} /> : null}
          {stopped ? (
            <div className="flex flex-col items-center gap-3">
              <p className="text-sm text-pretty text-texto-secundario">
                {shown === null ? NO_ANSWER : STOPPED}
              </p>
              <Button variant="secondary" size="md" onClick={refresh}>
                <Icon name="refresh" />
                Atualizar
              </Button>
            </div>
          ) : null}
          {screen?.next ? (
            <div>
              <Button asChild variant="primary" size="md">
                {screen.next === 'shop' ? (
                  <Link href="/">Voltar à loja</Link>
                ) : (
                  <Link href="/checkout/pagamento">Voltar ao pagamento</Link>
                )}
              </Button>
            </div>
          ) : null}
          {/* Desde o 1º desenho, para o anúncio sair (docs/design.md, Formulários 6). */}
          <p data-slot="confirmation-notice" aria-live="polite" className="sr-only">
            {notice}
          </p>
        </div>
      </div>
    </div>
  )
}
