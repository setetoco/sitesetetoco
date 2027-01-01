import type { Metadata } from 'next'
import Link from 'next/link'
import { cache, type ReactNode } from 'react'
import { notFound } from 'next/navigation'

import { signedInOrLogin } from '@/components/Account/pageSetup'
import { discountName, ORDERS_COPY, paymentName } from '@/components/Orders/copy'
import { OrderContact } from '@/components/Orders/OrderContact'
import { OrderPrintLegal } from '@/components/Orders/OrderPrintLegal'
import { OrderThumb } from '@/components/Orders/OrderThumb'
import { PrintButton } from '@/components/Orders/PrintButton'
import { SituationBadge } from '@/components/Orders/SituationBadge'
import { WithdrawPanel } from '@/components/Orders/WithdrawPanel'
import { Price } from '@/components/store/Price'
import { Icon } from '@/components/ui/icon'
import { paidTotalOf } from '@/lib/order/amounts'
import { getMyOrder, type MyOrder } from '@/lib/order/read'
import { parseOrderRef } from '@/lib/order/ref'
import { promisesArrival } from '@/lib/order/situation'
import { arrival, deliveryRange } from '@/lib/shipping/deliveryText'
import { shippingName } from '@/lib/shipping/services'
import { PageOwner } from '@/providers/Auth/PageOwner'
import { cn } from '@/utilities/cn'
import { formatDateTime } from '@/utilities/formatDateTime'

const COPY = ORDERS_COPY.detail

type PageProps = { params: Promise<{ id: string }> }

/**
 * A dona (sem login, "Entrar" e volta) e o pedido dela, uma leitura por pedido: a página e o
 * título da aba usam a mesma (`cache` do React, por pedido de página).
 */
const loadOrder = cache(async (ref: string) => {
  const { payload, user } = await signedInOrLogin(`/orders/${encodeURIComponent(ref)}`)
  return { user, order: await getMyOrder(payload, user.id, ref) }
})

/** "01310100" → "01310-100"; outro formato fica como veio. */
const cep = (value: string) =>
  /^\d{8}$/.test(value) ? `${value.slice(0, 5)}-${value.slice(5)}` : value

/**
 * A tela do pedido (parte 5 do checkout, passo 8): só o que a compra gravou (o retrato dos itens,
 * os valores, a entrega, o frete e o pagamento), lido por `getMyOrder` (filtro pela conta, dado
 * pronto). O endereço é o código do pedido. Endereço torto, pedido que não existe ou de outra
 * conta: o mesmo 404. Falha do banco: a tela de erro (P-1315). Sem o acesso por link com chave
 * (P-1178, P-1313, P-1314): só a dona, com login. Limpa ao imprimir ou salvar em PDF, para a
 * cliente guardar a compra (Decreto 7.962, art. 4º, IV): a moldura da loja e o menu da conta saem
 * (`data-imprimir-pedido`, regra em globals.css), e a linha legal do rodapé entra no fim do papel.
 */
export default async function OrderPage({ params }: PageProps) {
  const { id: ref } = await params
  const { user, order } = await loadOrder(ref)
  if (!order) notFound()

  const name = ORDERS_COPY.orderName(order.ref)
  const note = COPY.situationNotes[order.situation.key]
  return (
    <article data-imprimir-pedido aria-labelledby="pedido-titulo" className="flex flex-col gap-8">
      <PageOwner account={user.id} />
      <div className="flex flex-col gap-3">
        <Link
          href="/orders"
          className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-semiforte text-acao-primaria hover:text-acao-primaria-hover print:hidden"
        >
          <Icon name="arrowLeft" />
          {COPY.back}
        </Link>
        <h1
          id="pedido-titulo"
          className="font-display text-2xl font-semiforte leading-titulo break-words text-texto-primario sm:text-3xl"
        >
          {name}
        </h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-texto-secundario">
          <p>
            {COPY.placedOn}{' '}
            <time dateTime={order.createdAt}>
              {formatDateTime({
                date: order.createdAt,
                options: { dateStyle: 'long', timeStyle: 'short' },
              })}
            </time>
          </p>
          <SituationBadge situation={order.situation} />
        </div>
        {note ? <p className="text-sm text-texto-primario">{note}</p> : null}
        <PrintButton />
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <Items itens={order.itens} />
        <div className="flex flex-col gap-8">
          <Summary order={order} />
          <Delivery order={order} />
          <Withdraw order={order} />
        </div>
      </div>
      <OrderPrintLegal />
    </article>
  )
}

const SECTION =
  'flex flex-col gap-4 rounded-cartao border border-borda-padrao bg-superficie-cartao p-4 sm:p-6 print:border-0 print:p-0'
const SECTION_TITLE = 'font-display text-lg font-semiforte leading-titulo text-texto-primario'

function Items({ itens }: Pick<MyOrder, 'itens'>) {
  return (
    <section aria-labelledby="pedido-itens" className={SECTION}>
      <h2 id="pedido-itens" className={SECTION_TITLE}>
        {COPY.itemsTitle}
      </h2>
      <ul>
        {itens.map((item, index) => {
          const title = item.title ?? ORDERS_COPY.unnamedItem
          return (
            <li
              key={index}
              className="grid grid-cols-[4.25rem_1fr] gap-4 border-b border-borda-padrao py-3.5 first:pt-0 last:border-b-0 last:pb-0 sm:grid-cols-[4.25rem_1fr_auto]"
            >
              <OrderThumb photo={item.photo} icon={item.categoryIcon} className="self-start" />
              <div className="min-w-0">
                {item.href ? (
                  // Alvo de 44 px: na altura pelo `::after` (14 px acima e abaixo), como no carrinho; na
                  // largura pelo `min-w-11` (nome curto, como "Figa").
                  <Link
                    href={item.href}
                    className="relative inline-block max-w-full min-w-11 font-medio break-words text-texto-primario underline underline-offset-4 after:absolute after:inset-x-0 after:-inset-y-3.5 hover:text-acao-primaria"
                  >
                    {title}
                  </Link>
                ) : (
                  <p className="font-medio break-words text-texto-primario">{title}</p>
                )}
                {item.variante ? (
                  <p className="text-sm break-words text-texto-secundario">{item.variante}</p>
                ) : null}
                <p className="text-sm text-texto-secundario">{COPY.quantity(item.quantity)}</p>
              </div>
              {item.lineCents !== null ? (
                <p className="col-start-2 font-semiforte whitespace-nowrap text-texto-primario sm:col-start-3 sm:text-right">
                  <Price as="span" cents={item.lineCents} />
                  {/* O valor da linha (quantidade vezes o preço), dito ao leitor de tela. */}
                  <span className="sr-only"> {COPY.lineTotal}</span>
                </p>
              ) : null}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Summary({ order }: { order: MyOrder }) {
  const { valores, pagamento } = order
  // O cartão parcelado com juros do Mercado Pago: a cliente pagou mais que o pedido. A diferença
  // vira uma linha, e o total é o que ela pagou (da tentativa), pela regra da Confirmação.
  const { jurosCents: interest, totalCents: total } = paidTotalOf(
    valores?.totalCents ?? order.totalCents,
    pagamento.pagoCents,
  )
  const forma = pagamento.forma ? paymentName(pagamento.forma, pagamento.parcelas) : null
  return (
    <section aria-labelledby="pedido-resumo" className={SECTION}>
      <h2 id="pedido-resumo" className={SECTION_TITLE}>
        {COPY.summaryTitle}
      </h2>
      <dl className="grid gap-2 text-sm">
        {valores ? (
          <>
            <Row term={COPY.subtotal}>
              <Price cents={valores.itensCents} />
            </Row>
            <Row term={COPY.shipping}>
              <Price cents={valores.freteCents} />
            </Row>
            {valores.descontoCents > 0 ? (
              // Como na Confirmação: o sinal some para o leitor e vira a palavra "menos".
              <div className="flex justify-between gap-3 font-semiforte text-feedback-sucesso-texto">
                <dt>{discountName(pagamento.forma)}</dt>
                <dd className="whitespace-nowrap">
                  <span aria-hidden>−</span>
                  <span className="sr-only">menos</span> <Price cents={valores.descontoCents} />
                </dd>
              </div>
            ) : null}
          </>
        ) : null}
        {interest > 0 ? (
          <Row term={COPY.interest}>
            <Price cents={interest} />
          </Row>
        ) : null}
        {total !== null ? (
          <div className="mt-0.5 flex items-baseline justify-between gap-3 border-t border-borda-padrao pt-3">
            <dt className="text-base font-semiforte">{COPY.total}</dt>
            <dd>
              <Price
                cents={total}
                className="font-display text-2xl font-semiforte leading-titulo"
              />
            </dd>
          </div>
        ) : null}
        {forma ? <Row term={COPY.paymentMethod}>{forma}</Row> : null}
      </dl>
    </section>
  )
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-texto-secundario">{term}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  )
}

/**
 * Desistir da compra (passo 9, P-1185): a confirmação quando já foi pedida, em qualquer situação
 * (fica na impressão: é a prova da cliente); senão, o botão quando a situação deixa (decisão 1),
 * ou o contato da loja com estorno parcial ou contestação. Nas outras (devolvido, em análise,
 * cancelado), nada.
 */
function Withdraw({ order }: { order: MyOrder }) {
  const { situation, desistencia } = order
  // A desistência já gravada fica à vista também depois de um estorno: é a prova da cliente.
  const received = desistencia?.em ?? null
  if (!situation.canWithdraw && !received && !situation.showContact) return null
  return (
    <section aria-labelledby="pedido-desistir" className={cn(SECTION, !received && 'print:hidden')}>
      <h2 id="pedido-desistir" className={SECTION_TITLE}>
        {ORDERS_COPY.withdraw.title}
      </h2>
      {situation.canWithdraw || received ? (
        <WithdrawPanel orderRef={order.ref} received={received} />
      ) : (
        <OrderContact />
      )}
    </section>
  )
}

function Delivery({ order }: { order: MyOrder }) {
  const { entrega, frete } = order
  if (!entrega && !frete.servico && !frete.prazo) return null
  return (
    <section aria-labelledby="pedido-entrega" className={SECTION}>
      <h2 id="pedido-entrega" className={SECTION_TITLE}>
        {COPY.deliveryTitle}
      </h2>
      {entrega ? (
        <div className="grid gap-0.5 text-sm text-texto-secundario">
          {entrega.recipient ? (
            <p className="font-medio text-texto-primario">{COPY.recipient(entrega.recipient)}</p>
          ) : null}
          <p>
            {entrega.street}
            {entrega.number ? `, ${entrega.number}` : ''}
            {entrega.complement ? `, ${entrega.complement}` : ''}
          </p>
          <p>
            {entrega.district ? `${entrega.district}, ` : ''}
            {entrega.city}
            {entrega.state ? `/${entrega.state}` : ''}
          </p>
          {entrega.postalCode ? <p>{COPY.cep(cep(entrega.postalCode))}</p> : null}
          {entrega.reference ? <p>{COPY.reference(entrega.reference)}</p> : null}
        </div>
      ) : null}
      {frete.servico || frete.prazo ? (
        <div className="flex gap-3 border-t border-borda-padrao pt-4 text-sm">
          <Icon name="truck" className="mt-0.5 shrink-0 text-texto-secundario" />
          <div className="grid gap-0.5 text-texto-secundario">
            {frete.servico ? (
              <p className="font-medio text-texto-primario">{shippingName(frete.servico)}</p>
            ) : null}
            {frete.prazo ? (
              <>
                <p>{COPY.range(deliveryRange(frete.prazo.prazoMin, frete.prazo.prazoMax))}</p>
                {promisesArrival(order.situation.key) ? (
                  <p className="font-medio text-destaque-texto">
                    {COPY.arrival}{' '}
                    <span className="whitespace-nowrap">{arrival(frete.prazo.chegaAte)}</span>
                  </p>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  )
}

/**
 * Só o código, que a dona já tem; nada do pedido no título (o layout tira a conta do Google). No
 * 404, o Next usa este título, e não o do `not-found`: o pedido que não existe, ou de outra conta,
 * diz "Meus pedidos", nunca o código que veio no endereço. Endereço torto: nem lê o banco.
 */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params
  const parsed = parseOrderRef(id)
  if (!parsed) return { title: COPY.back }
  const { order } = await loadOrder(id)
  return { title: order ? ORDERS_COPY.orderName(order.ref) : COPY.back }
}
