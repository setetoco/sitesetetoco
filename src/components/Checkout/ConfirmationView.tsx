'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import Link from 'next/link'
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react'

import { openShopFresh } from '@/components/Cart/purchasedCart'
import { hasSavedCart } from '@/components/Cart/useCartState'
import {
  CANCELLED_NOTE,
  discountName,
  IN_REVIEW_NOTE,
  ORDERS_COPY,
  paymentName,
  REFUNDED_NOTE,
} from '@/components/Orders/copy'
import { OrderThumb } from '@/components/Orders/OrderThumb'
import { Price } from '@/components/store/Price'
import { LoadingAnnouncer, SkeletonText } from '@/components/store/Skeleton'
import { Button } from '@/components/ui/button'
import { Icon, type IconName } from '@/components/ui/icon'
import { pausedMessage, type RefusalKind, refusalMessage } from '@/lib/checkout/cardMessages'
import type { CheckoutStatus } from '@/lib/checkout/contract'
import { formatBRL } from '@/lib/locale'
import { arrival, deliveryRange } from '@/lib/shipping/deliveryText'
import { shippingName } from '@/lib/shipping/services'
import type { Cart } from '@/payload-types'
import { cn } from '@/utilities/cn'

import { CheckoutNoScript } from './CheckoutNoScript'
import { useCheckoutState } from './CheckoutState'
import { CARD, CONTAINER } from './CheckoutStepLayout'
import { forgetPurchasedCart } from './forgetPurchasedCart'
import { reopenConfirmation } from './openConfirmation'
import { NOT_CHARGED } from './paymentRefusal'
import { PixResult } from './PixResult'
import { MAX_TIMEOUT_MS, useStatusWatch } from './useStatusWatch'
import { useStepHeadingFocus } from './useStepHeadingFocus'

type Estado = CheckoutStatus['estado']
type Summary = NonNullable<CheckoutStatus['resumo']>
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
/**
 * O Pix pendente que a tela mostra (decisão do dono, 07/12/2026: a Confirmação aberta noutro
 * aparelho, ou de novo, deixa pagar dali): só no `aguardando` e antes da validade, pelo
 * relógio do aparelho. Vencido, cancelado (um Pix novo cancela este), recusado ou pago: o
 * estado muda e o QR sai.
 */
const livePix = (status: CheckoutStatus) =>
  status.estado === 'aguardando' && status.pix && Date.parse(status.pix.expiresAt) > Date.now()
    ? status.pix
    : undefined

/** O estado sem o `pix`. */
const withoutPix = (status: CheckoutStatus): CheckoutStatus => {
  const rest = { ...status }
  delete rest.pix
  return rest
}

/**
 * A espera de um estado lido: os ~5 min sem mudança; com um Pix para pagar, até 5 min depois
 * da validade dele (o cliente paga no app do banco, e o servidor diz o vencimento só depois).
 */
const watchFor = (status: CheckoutStatus): Watch => {
  const wait = waitFrom(false)
  const pix = livePix(status)
  if (!pix) return wait
  const until = Date.parse(pix.expiresAt) + WAIT_MS
  return until > Date.parse(wait.until)
    ? { until: new Date(until).toISOString(), now: false }
    : wait
}

/** Estados que não mudam mais: a espera para. */
const FINAL: readonly Estado[] = ['pago', 'recusado', 'expirado', 'cancelado', 'devolvido']
/**
 * O carrinho foi comprado, e sai do navegador (`forgetPurchasedCart`): o `pago`, e o `devolvido` e
 * o `cancelado` de um pedido (devolvido inteiro ou cancelado depois de pago: vêm com o código
 * dele). Em `em_analise` ele fica: a análise pode terminar em recusa, e o cliente volta ao
 * Pagamento com o carrinho.
 */
const isPurchased = (status: CheckoutStatus): boolean =>
  status.estado === 'pago' ||
  ((status.estado === 'devolvido' || status.estado === 'cancelado') && status.pedido !== undefined)

const LOADING_TITLE = 'Pedido'
/** A leitura do carrinho depois do `pago`: quantas tentativas, e o intervalo entre elas. */
const REREAD_TRIES = 3
const REREAD_RETRY_MS = 5_000
/**
 * Quanto o `pago` lido espera a limpeza do carrinho (leitura e recarga) antes de entrar na
 * tela assim mesmo: a leitura que não responde, ou a recarga que não sai.
 */
const PAID_HOLD_MS = 10_000
/**
 * Na espera do `pago` sem carrinho na memória, de quanto em quanto a chave salva é conferida:
 * o plugin a apaga quando não consegue restaurar o carrinho, sem avisar a tela.
 */
const SAVED_CART_CHECK_MS = 1_000
/**
 * Pedida a recarga, quanto ela tem para sair (a página nova ainda a caminho, na rede lenta)
 * antes de o pedido entrar na tela assim mesmo: o mesmo prazo da saída do carrinho comprado
 * (`useCartState`). Ela pode não vir (cancelada com Esc).
 */
const RELOAD_WAIT_MS = 30_000
/** "A aba acabou de voltar à vista": cobre a última consulta da espera (até 10 s). */
const JUST_RETURNED_MS = 15_000
const STOPPED = 'Esta página parou de se atualizar sozinha.'
const NO_ANSWER = 'Não foi possível consultar o pedido agora.'
const NOTE = 'Anote o número do pedido para falar com a loja.'
/** O Pix pendente que o relógio tirou da tela, para o leitor de tela. */
const PIX_EXPIRED = 'Este código Pix venceu.'
/** O título com um Pix para pagar à vista (texto do dono, 17/12/2026). */
const PIX_WAITING = 'Aguardando o pagamento do Pix'
const DETAIL = ORDERS_COPY.detail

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
  title: ReactNode
  lead: string | null
  icon: IconName
  tone: Tone
  next: 'shop' | 'payment' | null
}

const REFUSED = 'Você pode tentar de novo com Pix ou com outro cartão.'
/**
 * Motivos do cartão cujo texto é do painel do Cartão e não serve aqui: esta tela não tem o
 * seletor de parcelas ("Escolha outra opção"), e o "acabou de ser feito" pode ser lido
 * horas depois (o link aberto mais tarde). Ficam com o texto geral.
 */
const PANEL_ONLY = new Set<RefusalKind>(['parcelas', 'duplicado'])

/**
 * O motivo da recusa: o do cartão pela categoria (`recusa`), só para a tentativa de cartão
 * (`forma`, que o servidor manda). No Pix, sem a forma (tentativa sem meio gravado: não se
 * sabe), sem categoria ou nas de `PANEL_ONLY`, o geral.
 */
function refusal({
  recusa,
  forma,
  cartaoPausado,
}: Pick<CheckoutStatus, 'recusa' | 'forma' | 'cartaoPausado'>) {
  // A recusa tardia que pausou o cartão (B2): a frase da pausa, nunca "use outro cartão".
  if (forma === 'card' && cartaoPausado) return pausedMessage(recusa)
  return forma === 'card' && recusa && !PANEL_ONLY.has(recusa) ? refusalMessage(recusa) : REFUSED
}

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
  const { estado, pedido } = shown
  switch (estado) {
    case 'aguardando':
      return {
        key: estado,
        // Com um Pix para pagar à vista (só o válido fica no estado: `livePix`), o título diz o
        // que falta (texto do dono, 17/12/2026); sem ele, "Confirmando…".
        title: shown.pix ? PIX_WAITING : 'Confirmando seu pagamento…',
        lead: 'Assim que o Mercado Pago confirmar, o número do pedido aparece aqui.',
        icon: 'loading',
        tone: 'info',
        next: null,
      }
    // O Pix criado sem código (P-1106): o Mercado Pago ainda o gera; a tela segue consultando.
    case 'gerando':
      return {
        key: estado,
        title: 'Gerando seu código Pix…',
        lead: 'Assim que ele ficar pronto, aparece aqui para você pagar.',
        icon: 'loading',
        tone: 'info',
        next: null,
      }
    // Algo do pagamento pede conferência (o carrinho já comprado, o pagamento com problema):
    // nunca "pague de novo" (textos do dono, 17/12/2026).
    case 'conferindo':
      return {
        key: estado,
        title: 'Estamos conferindo seu pagamento',
        lead: 'Não pague de novo. Se precisar, fale com a gente pelos contatos no fim da página.',
        icon: 'info',
        tone: 'aviso',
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
      // Sem estoque ou pago em dobro: a loja confere o pedido (texto do dono; "Em análise pela
      // loja" em Meus pedidos).
      if (shown.situacao === 'em_analise') {
        return {
          key: estado,
          title: 'Recebemos seu pagamento',
          lead: IN_REVIEW_NOTE,
          icon: 'info',
          tone: 'aviso',
          next: 'shop',
        }
      }
      return {
        key: estado,
        // O código inteiro numa linha: em 320 px o título quebrava no hífen dele.
        title: pedido ? (
          <>
            Pedido <span className="whitespace-nowrap">{pedido}</span> confirmado
          </>
        ) : (
          'Pedido confirmado'
        ),
        lead: pedido ? NOTE : null,
        // Parte devolvida, contestado ou desistência: o pedido existe, mas não é o selo de tudo
        // certo (a cor de Meus pedidos para essas situações).
        icon: shown.situacao ? 'info' : 'check',
        tone: shown.situacao ? 'aviso' : 'sucesso',
        next: 'shop',
      }
    case 'recusado':
      return {
        key: estado,
        title: 'Pagamento não aprovado',
        lead: refusal(shown),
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
    // Fechada sem nada no Mercado Pago: não é recusa (texto e título do dono, 07/12/2026); a
    // espera continua (o Mercado Pago ainda pode ter algo dela).
    case 'sem_cobranca':
      return {
        key: estado,
        title: 'Pagamento não concluído',
        lead: NOT_CHARGED,
        icon: 'info',
        tone: 'aviso',
        next: 'payment',
      }
    case 'cancelado':
      // O pedido cancelado: a frase da tela dele, sem o "tentar de novo" (o carrinho já foi
      // comprado), e a loja.
      if (pedido !== undefined) {
        return {
          key: estado,
          title: 'Pagamento cancelado',
          lead: CANCELLED_NOTE,
          icon: 'alert',
          tone: 'erro',
          next: 'shop',
        }
      }
      return {
        key: estado,
        title: 'Pagamento cancelado',
        lead: 'Este pagamento foi cancelado. Escolha como pagar para tentar de novo.',
        icon: 'alert',
        tone: 'erro',
        next: 'payment',
      }
    // Texto do dono (26/12/2026). O pedido devolvido inteiro: a frase da tela dele, sem o convite a
    // pagar de novo (o carrinho já foi comprado), e a loja.
    case 'devolvido':
      if (pedido !== undefined) {
        return {
          key: estado,
          title: 'Pagamento devolvido',
          lead: REFUNDED_NOTE,
          icon: 'info',
          tone: 'info',
          next: 'shop',
        }
      }
      return {
        key: estado,
        title: 'Pagamento devolvido',
        lead: 'O valor inteiro deste pagamento foi devolvido. No cartão, pode demorar para aparecer na fatura. Se ainda quiser comprar, escolha como pagar.',
        icon: 'info',
        tone: 'info',
        next: 'payment',
      }
  }
}

const TITLE = 'font-display text-2xl font-semiforte leading-titulo text-balance sm:text-3xl'
const ICON_FRAME = 'flex size-12 items-center justify-center rounded-pill'

/**
 * O resumo do pedido pago: itens, com a miniatura, a conta do que foi pago (Subtotal + Entrega −
 * "Desconto Pix", quando houve, + "Juros do parcelamento", quando houve, = Total pago; as linhas
 * do `CheckoutSummary` e da tela do pedido, com os textos dela), forma e parcelas, para quem e
 * onde, o serviço e o prazo. O pedido com problema (`arrives` falso) não promete a chegada.
 */
function PaidSummary({ resumo, arrives }: { resumo: Summary; arrives: boolean }) {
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
            className="flex items-start gap-3 border-b border-borda-padrao py-2.5 first:pt-0"
          >
            <OrderThumb photo={item.foto} icon={item.icone} className="size-12 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medio break-words text-texto-primario">{item.title}</p>
              {/* A variação gravada na compra, como no resumo do checkout. */}
              {item.variante ? (
                <p className="text-xs break-words text-texto-secundario">{item.variante}</p>
              ) : null}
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
            <Price cents={resumo.subtotalCents} />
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
            <dt>{discountName(resumo.forma)}</dt>
            <dd className="whitespace-nowrap">
              <span aria-hidden>−</span>
              <span className="sr-only">menos</span> <Price cents={resumo.descontoCents} />
            </dd>
          </div>
        ) : null}
        {/* Cartão parcelado com juros do Mercado Pago: como na tela do pedido (D-0056). */}
        {resumo.jurosCents > 0 ? (
          <div className="flex justify-between gap-3">
            <dt className="text-texto-secundario">{DETAIL.interest}</dt>
            <dd>
              <Price cents={resumo.jurosCents} />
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
          <dt className="text-texto-secundario">{DETAIL.paymentMethod}</dt>
          <dd>{paymentName(resumo.forma, resumo.parcelas)}</dd>
        </div>
      </dl>
      <div className="flex gap-3 border-t border-borda-padrao pt-4 text-sm">
        <Icon name="truck" className="mt-0.5 shrink-0 text-texto-secundario" />
        <div className="grid gap-0.5 text-texto-secundario">
          <p className="font-medio text-texto-primario">
            Entrega para {resumo.primeiroNome} — {resumo.cidade}/{resumo.uf}
          </p>
          {resumo.servico ? <p>{shippingName(resumo.servico)}</p> : null}
          <p>{DETAIL.range(deliveryRange(resumo.prazoMin, resumo.prazoMax))}</p>
          {arrives ? (
            <p className="font-medio text-destaque-texto">
              {DETAIL.arrival} <span className="whitespace-nowrap">{arrival(resumo.chegaAte)}</span>
            </p>
          ) : null}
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
 * `recusado`, `expirado`, `cancelado`, `devolvido`) e na referência que o servidor não conhece; o
 * `em_analise` segue esperando (um aprovado pode aparecer em análise por alguns
 * segundos), e o `sem_cobranca` também (o pagamento que aparece depois no Mercado Pago
 * reabre a tentativa). Depois de ~5 min sem mudança de estado, para com "Atualizar" à mão.
 *
 * Cada estado tem o seu `h1` (o título dele) e o texto abaixo dele. O 1º estado é anunciado
 * uma vez pela região viva, título e texto, sem mexer no foco, salvo se o foco estava no título
 * (ao chegar do Pagamento, `useStepHeadingFocus`): aí ele vai ao título novo. Depois, cada
 * mudança de estado leva o foco ao título novo, e a região viva diz o texto: o título sozinho
 * ("Pagamento não aprovado") não diz o motivo. O código Pix que chega na mesma tela também é
 * anunciado. Sem JavaScript, o aviso (`CheckoutNoScript`) e nada mais.
 *
 * A compra deste carrinho paga por outro caminho (o servidor manda a `compra` junto do
 * `cancelado` ou do `expirado`): a tela abre a Confirmação dela numa carga nova, e nunca o
 * "pague de novo".
 *
 * No `pago`, e no `devolvido` e no `cancelado` de um pedido (nunca em `em_analise`: ver
 * `isPurchased`), o carrinho comprado sai do navegador
 * (`forgetPurchasedCart`), e só ele: o carrinho do navegador que não foi comprado (o link
 * aberto noutro aparelho, ou esta tela reaberta com um carrinho novo) fica, com o estado do
 * checkout. Quem diz é o `purchasedAt` do carrinho do plugin; o que está em memória pode
 * ser de antes do pagamento, então a tela o lê de novo, uma vez (se a leitura falhar, mais
 * duas, a cada 5 s). Sem nenhuma resposta, o carrinho fica: o vigia da loja
 * (`PurchasedCartWatch`) o tira quando o ler comprado, numa carga nova da página ou quando a
 * aba voltar à vista. Nesta tela o vigia não age: quem tira o comprado é ela.
 *
 * O `pago` lido espera essa limpeza antes de entrar na tela (`paid`): a recarga engolia o
 * clique em "Ver meu pedido" e piscava o pedido (visto no `test:sandbox`, 17/12/2026). Com o
 * comprado na memória, a página recarrega sem mostrá-lo, e a carga nova (a compra já marcada)
 * mostra o pedido. Ele entra na hora quando não há o que limpar: nenhum carrinho no navegador
 * (nem a chave salva), o carrinho lido não é o comprado, a leitura falhou ou a recarga não foi
 * pedida (a compra já marcada, ou a marca não pôde ser gravada); e em `PAID_HOLD_MS`, se nada
 * disso acontecer. Na espera, o esqueleto ou "Confirmando seu pagamento…" (a análise e o "não
 * concluído" já não valem), sem o Pix já pago, sem botões e sem o "Atualizar". O comprado
 * descoberto com o pedido já na tela (a leitura seguinte a uma falha, ou a que chega depois do
 * prazo) sai sem recarga, e o "Voltar à loja" abre a loja numa carga nova.
 */
export function ConfirmationView({ reference }: { reference: string }) {
  const heading = useStepHeadingFocus('confirmacao')
  const { clear } = useCheckoutState()
  const { cart: pluginCart, refreshCart } = useCart()
  const cart = pluginCart as Cart | undefined
  const hasCart = cart !== undefined
  /** O id do carrinho do navegador, se ele é o comprado. */
  const purchasedCartID = cart?.purchasedAt ? cart.id : undefined
  /** Quantas vezes o carrinho já foi lido de novo depois do `pago`. */
  const rereads = useRef(0)
  /** As leituras que falharam: cada uma pede a seguinte, até `REREAD_TRIES`. */
  const [failedRereads, setFailedRereads] = useState(0)
  /** Uma leitura do carrinho depois do `pago` respondeu: sabe-se se ele é o comprado. */
  const [cartRead, setCartRead] = useState(false)
  const retryTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** O prazo da página nova, pedida sem login (`signedOut`). */
  const reopenTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** A tela ainda está na página: a leitura que falha depois de ela sair não agenda nada. */
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      clearTimeout(retryTimer.current)
      clearTimeout(reopenTimer.current)
    }
  }, [])
  /** Quando a aba voltou à vista pela última vez (0: nunca saiu). */
  const lastReturn = useRef(0)
  /** O aviso da parada com o "Atualizar". */
  const stoppedBlock = useRef<HTMLDivElement>(null)
  const forgotten = useRef(false)
  const [shown, setShown] = useState<Shown>(null)
  const [watch, setWatch] = useState<Watch | null>(() => waitFrom(true))
  const [notice, setNotice] = useState('')
  /** O `pago` lido que espera a limpeza do carrinho para entrar na tela. */
  const [paid, setPaid] = useState<CheckoutStatus | null>(null)
  /**
   * No `next dev`, o StrictMode faz o plugin apagar a chave salva ao montar (ela volta com o
   * carrinho): vale também a do 1º desenho no navegador (a ideia do `useCartState`). Sem
   * carrinho que chegue (o salvo não existe mais), o pedido espera o prazo inteiro, só no dev.
   * Na produção e nos testes de componente, nunca.
   */
  const [devMountKey] = useState(() => process.env.NODE_ENV === 'development' && hasSavedCart())
  /** Quando a recarga da limpeza foi pedida (`null`: não foi). */
  const reloadAskedAt = useRef<number | null>(null)
  const held = paid !== null
  /** O título novo leva o foco (decidido antes de o anterior sair da página). */
  const focusNext = useRef(false)
  /** O Pix pendente à vista. */
  const pixBlock = useRef<HTMLDivElement>(null)
  /** O texto abaixo do título, que a região viva diz junto dele. */
  const leadText = useRef<HTMLParagraphElement>(null)

  const key = shown === null ? null : shown === 'lost' ? 'lost' : shown.estado
  const final = shown === 'lost' || (shown !== null && FINAL.includes(shown.estado))
  const stopped = watch === null && !final && !held

  /** Um estado novo entra na tela; o título dele leva o foco se não é o 1º, ou se o foco já estava no título. */
  const show = (next: CheckoutStatus | 'lost') => {
    focusNext.current = shown !== null || document.activeElement === heading.current
    setShown(next)
  }
  /**
   * A Confirmação de `target` numa carga nova (`reopenConfirmation`): a conta saiu (`target` é
   * esta mesma compra) ou outra compra da conta pagou o carrinho. Nada desta compra fica na tela
   * enquanto a página troca: volta o esqueleto, com o foco no título dele, como em toda mudança de
   * estado. A página nova que não vem (cancelada com Esc) deixa o "Atualizar".
   */
  const reopen = (target: string) => {
    focusNext.current = shown !== null || document.activeElement === heading.current
    setShown(null)
    clearTimeout(reopenTimer.current)
    reopenTimer.current = setTimeout(() => {
      setWatch(null)
      setNotice(NO_ANSWER)
    }, RELOAD_WAIT_MS)
    reopenConfirmation(target)
  }
  /**
   * Um estado lido: entra na tela se mudou (e recomeça a espera, `watchFor`), e se é final. No
   * mesmo estado, um Pix novo para pagar entra sem mexer no foco nem anunciar; a resposta sem
   * ele (o MP ainda não lido) não tira o que está na tela. A leitura que falha nem chega aqui: é 503.
   */
  const apply = (next: CheckoutStatus): 'final' | 'changed' | 'same' => {
    // O Pix fechado num carrinho que outra compra da conta pagou (o cartão noutro aparelho): a
    // Confirmação dela, como o Pagamento faz; nunca "pague de novo" a quem já pagou.
    if (next.compra) {
      reopen(next.compra)
      return 'final'
    }
    const isFinal = FINAL.includes(next.estado)
    const pix = livePix(next)
    if (shown !== null && shown !== 'lost' && shown.estado === next.estado) {
      if (isFinal) return 'final'
      if (!pix || (pix.qrCode === shown.pix?.qrCode && pix.expiresAt === shown.pix.expiresAt)) {
        return 'same'
      }
      // O código chegou: o título muda sem mudar de estado (o foco fica), e a região viva o diz.
      if (!shown.pix) setNotice(PIX_WAITING)
      setShown(next)
      setWatch(watchFor(next))
      return 'changed'
    }
    if (isPurchased(next)) {
      // Espera a limpeza do carrinho (`paid`). A análise e o "não concluído" já não valem: a
      // tela passa a "Confirmando seu pagamento…" (o título novo leva o foco), sem os botões. Em
      // "Confirmando", o Pix já pago sai na hora, sem anúncio; o foco que estava nele vai ao
      // título, nunca ao `body`.
      if (shown !== null && shown !== 'lost' && shown.estado !== 'aguardando') {
        show({ estado: 'aguardando' })
      } else {
        if (pixBlock.current?.contains(document.activeElement)) heading.current?.focus()
        setShown((current) =>
          current && current !== 'lost' && current.pix ? withoutPix(current) : current,
        )
      }
      setPaid(next)
      setWatch(null)
      return 'final'
    }
    show(pix ? next : withoutPix(next))
    setWatch(isFinal ? null : watchFor(next))
    return isFinal ? 'final' : 'changed'
  }

  useStatusWatch(watch && { reference, ...watch }, 0, {
    status: (next) => apply(next) === 'final',
    expired: (next) => {
      if (next && apply(next) !== 'same') return
      // A aba acabou de voltar à vista: no celular a página congela em segundo plano, e os
      // ~5 min vencem só na volta (a volta chega antes da parada). A espera recomeça.
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastReturn.current < JUST_RETURNED_MS
      ) {
        setWatch(waitFrom(false))
        return
      }
      setWatch(null)
      setNotice(shown === null ? NO_ANSWER : STOPPED)
    },
    lost: () => {
      show('lost')
      setWatch(null)
    },
    // A mesma compra, que pede o login de novo.
    signedOut: () => reopen(reference),
  })

  // Cada estado diz o título e o texto abaixo dele (o motivo, o "Não pague de novo"). Com o foco
  // no título, o foco diz o título, e a região viva só o texto; sem o foco, ela diz os dois.
  useEffect(() => {
    const lead = leadText.current?.textContent ?? ''
    if (focusNext.current) {
      heading.current?.focus()
      setNotice(lead)
    } else if (key !== null) {
      setNotice([heading.current?.textContent, lead].filter(Boolean).join(' '))
    }
  }, [key, heading])

  /** O `pago` que esperava entra na tela. */
  const releasePaid = useEffectEvent(() => {
    if (paid === null) return
    show(paid)
    setPaid(null)
  })
  /** A chave salva sumiu (o plugin não restaurou o carrinho): não há o que esperar. */
  const recheckSavedCart = useEffectEvent(() => {
    if (!forgotten.current && !hasCart && !devMountKey && !hasSavedCart()) releasePaid()
  })
  /** O que a recarga ainda tem de prazo depois dos `PAID_HOLD_MS` (0: nada). */
  const [reloadLeft, setReloadLeft] = useState(0)
  /**
   * No prazo, o pedido entra; com a recarga já pedida, ela ganha até `RELOAD_WAIT_MS` para
   * sair (o pedido à vista um instante antes da recarga piscaria).
   */
  const expireHold = useEffectEvent(() => {
    const asked = reloadAskedAt.current
    const left = asked === null ? 0 : asked + RELOAD_WAIT_MS - Date.now()
    if (left > 0) setReloadLeft(left)
    else releasePaid()
  })
  useEffect(() => {
    if (reloadLeft === 0) return
    const timer = setTimeout(() => releasePaid(), reloadLeft)
    return () => clearTimeout(timer)
  }, [reloadLeft])
  useEffect(() => {
    if (paid === null) return
    const check = setInterval(() => recheckSavedCart(), SAVED_CART_CHECK_MS)
    const timer = setTimeout(() => expireHold(), PAID_HOLD_MS)
    return () => {
      clearInterval(check)
      clearTimeout(timer)
    }
  }, [paid])

  const purchased = shown !== null && shown !== 'lost' && isPurchased(shown)
  useEffect(() => {
    // Pedida a recarga, o `pago` espera por ela (ou pelo prazo).
    if ((!purchased && !held) || forgotten.current) return
    /** Não há mais o que esperar: o pedido pode entrar na tela. */
    let settled = false
    if (purchasedCartID !== undefined) {
      forgotten.current = true
      // Com o pedido já na tela (o comprado descoberto depois: a leitura que falhou e a seguinte
      // respondeu, ou que chegou depois do prazo), a limpeza é sem recarga: ela engoliria um
      // clique no pedido. Recarga não pedida (também com a compra já marcada, ou sem poder
      // gravar a marca): a página fica.
      if (forgetPurchasedCart(reference, purchasedCartID, clear, !purchased)) {
        reloadAskedAt.current = Date.now()
      } else {
        settled = true
      }
    } else if (!hasCart) {
      // Com a chave salva, o plugin ainda vai pôr o carrinho na memória: espera por ele.
      settled = !devMountKey && !hasSavedCart()
    } else if (cartRead) {
      // Lido e não é o comprado: fica, e o pedido entra.
      settled = true
    } else if (rereads.current === failedRereads && failedRereads < REREAD_TRIES) {
      rereads.current += 1
      // Sem resposta, não se sabe se é o comprado: o carrinho fica, o pedido entra, e a leitura
      // é tentada de novo daqui a pouco (a rede caiu por um instante). A que responde encerra.
      void refreshCart().then(
        () => {
          if (mounted.current) setCartRead(true)
        },
        () => {
          if (!mounted.current) return
          releasePaid()
          retryTimer.current = setTimeout(
            () => setFailedRereads((count) => count + 1),
            REREAD_RETRY_MS,
          )
        },
      )
    }
    // Quem decide é o navegador (a marca da compra e a chave do carrinho, no `localStorage`),
    // lido só aqui: não dá para derivar na renderização.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- uma vez por `pago`
    if (settled) releasePaid()
  }, [
    purchased,
    held,
    devMountKey,
    purchasedCartID,
    hasCart,
    cartRead,
    refreshCart,
    reference,
    clear,
    failedRereads,
  ])

  /** Com o código do pedido (o pago, o devolvido inteiro e o cancelado): o link para a tela dele. */
  const myOrder =
    shown !== null && shown !== 'lost' && isPurchased(shown) ? (shown.pedido ?? null) : null

  /**
   * No `pago` à vista, o carrinho da memória que ainda não se sabe se é o comprado, ou que é
   * o comprado (limpo sem recarga).
   */
  const staleCart = purchased && hasCart && (purchasedCartID !== undefined || !cartRead)

  /** A espera recomeça com uma consulta na hora; o aviso da parada sai (a próxima é anunciada de novo). */
  const resume = () => {
    setNotice('')
    setWatch(waitFrom(true))
  }
  function refresh() {
    heading.current?.focus()
    resume()
  }
  // A aba voltou à vista. Parada, a página volta a conferir sozinha: os ~5 min correm também
  // com ela escondida (o Pix pago no app do banco). O "Atualizar" sai da tela; se o foco
  // estava nele, vai ao título, não ao `body`. A hora da volta fica para a parada que vier
  // logo depois (`expired`).
  const onReturn = useEffectEvent(() => {
    lastReturn.current = Date.now()
    if (!stopped) return
    if (stoppedBlock.current?.contains(document.activeElement)) heading.current?.focus()
    resume()
  })
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') onReturn()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  /** O Pix pendente à vista: só o `livePix` o deixa no estado lido; o relógio o tira na validade. */
  const pendingPix = shown !== null && shown !== 'lost' ? shown.pix : undefined
  const pixExpiresAt = pendingPix?.expiresAt
  // Na validade o código sai, anunciado; o foco que estava nele vai ao título, nunca ao `body`.
  useEffect(() => {
    if (!pixExpiresAt) return
    const timer = setTimeout(
      () => {
        if (pixBlock.current?.contains(document.activeElement)) heading.current?.focus()
        setNotice(PIX_EXPIRED)
        setShown((current) =>
          current && current !== 'lost' && current.pix?.expiresAt === pixExpiresAt
            ? withoutPix(current)
            : current,
        )
      },
      Math.min(MAX_TIMEOUT_MS, Math.max(0, Date.parse(pixExpiresAt) - Date.now())),
    )
    return () => clearTimeout(timer)
  }, [pixExpiresAt, heading])

  const screen = shown === null ? null : screenOf(shown)
  const read = shown !== null && shown !== 'lost' ? shown : undefined
  const resumo = read?.resumo
  /** O pedido pago com um problema que Meus pedidos mostra: sem a promessa da chegada. */
  const paidSituation = read?.situacao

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
              <p ref={leadText} className="max-w-prose text-base text-pretty text-texto-secundario">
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
          {pendingPix ? (
            // `min-w-0`: item de grade não encolhe abaixo do conteúdo (o código passava da margem em 320 px)
            <div ref={pixBlock} className="mx-auto w-full max-w-105 min-w-0 text-left">
              {/* O valor e para quem é (decisão B do dono, 07/12/2026): só o primeiro nome e a
                  cidade/UF, como no resumo pago. */}
              <p className="mb-3 text-sm text-texto-secundario">
                <span className="block text-base font-semiforte text-texto-primario">
                  Pix de {formatBRL(pendingPix.totalCents)}
                </span>
                {pendingPix.primeiroNome && pendingPix.cidade && pendingPix.uf
                  ? `Entrega para ${pendingPix.primeiroNome} — ${pendingPix.cidade}/${pendingPix.uf}`
                  : null}
              </p>
              <PixResult
                key={pendingPix.qrCode}
                pix={pendingPix}
                pixCents={pendingPix.totalCents}
                focusOnShow={false}
                fullDuration={false}
              />
            </div>
          ) : null}
          {resumo ? <PaidSummary resumo={resumo} arrives={!paidSituation} /> : null}
          {stopped ? (
            <div ref={stoppedBlock} className="flex flex-col items-center gap-3">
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
            <div className="flex flex-wrap justify-center gap-3">
              {myOrder ? (
                // Link comum: a conta é da zona rígida da CSP (src/lib/csp.ts), e a carga nova lê
                // o carrinho do servidor (o comprado sai). Texto do lote da parte 5 (D-0056).
                <Button asChild variant="secondary" size="md">
                  <a href={`/orders/${encodeURIComponent(myOrder)}`}>Ver meu pedido</a>
                </Button>
              ) : null}
              <Button asChild variant="primary" size="md">
                {screen.next === 'shop' ? (
                  // O carrinho da memória pode ser o comprado (a leitura depois do `pago` está
                  // no ar, falhou ou desistiu) ou é (limpo sem recarga): a loja abre numa carga
                  // nova, que começa sem ele (ou o lê do servidor, e o vigia da loja o tira).
                  <Link href="/" onClick={staleCart ? openShopFresh : undefined}>
                    Voltar à loja
                  </Link>
                ) : (
                  <Link href="/checkout/pagamento">Voltar ao pagamento</Link>
                )}
              </Button>
            </div>
          ) : null}
          {/* Desde o 1º desenho, para o anúncio sair (docs/04-frontend/formularios.md, Formulários 6). */}
          <p data-slot="confirmation-notice" aria-live="polite" className="sr-only">
            {notice}
          </p>
        </div>
      </div>
    </div>
  )
}
