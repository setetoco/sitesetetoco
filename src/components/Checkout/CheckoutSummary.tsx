'use client'

import Link from 'next/link'
import { useId, useState } from 'react'

import { Price } from '@/components/store/Price'
import { StoreImage } from '@/components/store/StoreImage'
import { Icon } from '@/components/ui/icon'
import { cartSummary, itemsLabel, type CartLineData } from '@/lib/cart/lines'
import { formatBRL } from '@/lib/locale'
import { orderTotals } from '@/lib/payment'
import { cn } from '@/utilities/cn'

type Method = 'pix' | 'card' | null

type Props = {
  lines: CartLineData[]
  /** O serviço escolhido e o preço da última cotação; `null` = ainda não escolhido. */
  shipping: { name: string; cents: number } | null
  /** A forma escolhida no Pagamento; `null` na Entrega (e antes de escolher). */
  method: Method
  /**
   * O Total já pode ser anunciado: no Pagamento, a tela pronta (`ready` fixo,
   * montado só com a guarda em `ready`); na Entrega, só depois de o formulário
   * restaurar o frete salvo (`ready={restored}`, pelo `onRestored`). Antes disso o
   * Total muda sem ação do cliente e o anúncio fica calado.
   */
  ready: boolean
  /**
   * A cotação de um CEP novo está rodando (a Entrega): o frete sai da tela até a
   * resposta, e o Total desse meio não é anunciado. Sem ela (o padrão), toda
   * mudança do Total é anunciada.
   */
  quoting?: boolean
}

/** Nome da linha que o navegador não lê (o guarda de entrada já tira o cliente daqui antes). */
const UNREADABLE_NAME = 'Produto indisponível'

/**
 * As caixas do `.ck-summary` de checkout-entrega.html, por tokens. A partir de
 * `lg`, o cartão com a linha dourada no topo (`::before`, decorativa), preso ao
 * rolar 20 px abaixo do topo; mais alto que a tela, rola por dentro (como o
 * resumo do carrinho), e a margem de rolagem de cada controle deixa o anel de
 * foco inteiro. Abaixo de `lg`, o `.m-summary`: o mesmo cartão, sem a linha nem
 * a sombra, com o botão que abre e fecha (sem `overflow`: o anel do botão, rente
 * à borda, não é cortado).
 */
const BOX = {
  frame: cn(
    'relative min-w-0 rounded-cartao border border-borda-padrao bg-superficie-cartao',
    'lg:sticky lg:top-5 lg:max-h-[calc(100dvh_-_--spacing(10))] lg:overflow-y-auto lg:p-5.5 lg:shadow-cartao lg:**:scroll-my-2',
    'lg:before:absolute lg:before:inset-x-0 lg:before:top-0 lg:before:h-0.75 lg:before:bg-linear-to-r lg:before:from-acao-destaque-forte lg:before:via-borda-destaque lg:before:to-acao-destaque-forte',
  ),
  toggle:
    'flex min-h-11 w-full items-center justify-between gap-3 rounded-cartao px-4 py-3.5 text-left text-sm font-medio text-texto-primario lg:hidden',
  // `.m-body` abaixo de `lg`; a partir dele, sempre à vista.
  panel: 'max-lg:px-4 max-lg:pb-3.5',
  head: 'mb-3.5 flex items-center justify-between gap-3 max-lg:justify-end',
  title: 'font-display text-lg font-semiforte leading-titulo text-balance text-texto-primario',
  // Alvo de 44 px; a partir de `lg` a margem negativa devolve a altura do texto (o título
  // manda na linha). Abaixo dele não há margem: o alvo ficaria por cima do botão.
  edit: 'inline-flex min-h-11 items-center rounded-controle text-xs text-texto-secundario hover:text-texto-primario hover:underline lg:-my-3.5',
  values: 'mt-2 grid gap-2 border-t border-borda-padrao pt-3 text-sm',
  total: 'mt-0.5 flex items-baseline justify-between gap-3 border-t border-borda-padrao pt-3',
  totalLabel: 'text-base font-semiforte',
  totalValue: 'font-display text-2xl font-semiforte leading-titulo',
} as const

/**
 * A reserva da área abaixo do Total (sem salto de layout ao trocar a forma):
 * sem forma, a linha do Pix (até 2 linhas: `pixTotal` quebra) e as parcelas;
 * no cartão, a mesma altura (só as parcelas, ou nada sem 2 parcelas); no Pix, a
 * linha do desconto (1 linha + o vão da grade) entra acima do Total, então a
 * reserva aqui é a mesma menos ela. Em `lh` da letra das linhas (`text-sm`).
 */
const NOTES_RESERVE: Record<'pix' | 'other', string> = {
  other: 'min-h-[calc(3lh+--spacing(2))]',
  pix: 'min-h-[2lh]',
}

/** Uma linha do pedido, só leitura (`.s-item`): foto com a quantidade, nome, variação e preço. */
function SummaryLine({ line }: { line: CartLineData }) {
  const name = line.title ?? UNREADABLE_NAME
  return (
    <li className="flex gap-3 border-b border-borda-padrao py-2.5 last:border-b-0">
      {/* Decorativa para o leitor: o nome e a quantidade estão em texto ao lado. */}
      <div data-slot="checkout-summary-thumb" aria-hidden className="relative size-12 shrink-0">
        <div className="overflow-hidden rounded-controle">
          <StoreImage usage="cartThumb" image={line.photo ?? undefined} fallbackLabel={name} />
        </div>
        <span className="absolute -top-1.5 -right-1.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-pill bg-acao-primaria px-1 text-xs font-semiforte leading-compacta text-texto-sobre-acao">
          {line.quantity}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medio leading-compacta break-words text-texto-primario">
          {name}
        </p>
        {line.variantLabel ? (
          <p className="text-xs text-texto-secundario">{line.variantLabel}</p>
        ) : null}
        <p className="sr-only">Quantidade: {line.quantity}</p>
      </div>
      {line.lineCents !== null ? (
        <Price
          as="p"
          cents={line.lineCents}
          className="text-sm font-semiforte whitespace-nowrap text-texto-primario"
        />
      ) : null}
    </li>
  )
}

/**
 * Anuncia o novo Total ao leitor de tela ("Total: R$ 115,00"), numa região
 * educada fora do painel (o painel fechado no celular não fala). Calada até o
 * `ready` (na Entrega, o frete salvo já restaurado): o Total desse momento é a
 * base, e o que mudou antes (o frete guardado no aparelho) não é ação do cliente
 * (WCAG 4.1.3). Dali
 * em diante fala cada mudança do Total; o mesmo valor de novo não muda o texto.
 * Enquanto a cotação de um CEP novo roda (`quoting`), o Total fica sem o frete só
 * de passagem: a base não muda e nada é dito; a resposta traz o Total final, dito
 * uma vez, e só se for outro.
 */
function TotalAnnouncer({
  cents,
  ready,
  quoting,
}: {
  cents: number
  ready: boolean
  quoting: boolean
}) {
  // O último Total visto com a página pronta e sem cotação rodando; `null` enquanto ela não está pronta.
  const current = ready ? cents : null
  const [previous, setPrevious] = useState(current)
  const [message, setMessage] = useState('')
  if (!quoting && current !== previous) {
    setPrevious(current)
    if (current !== null && previous !== null) setMessage(`Total: ${formatBRL(current)}`)
  }
  return (
    <div data-slot="checkout-total-announcer" aria-live="polite" className="sr-only">
      {message}
    </div>
  )
}

/**
 * Resumo do pedido da Entrega e do Pagamento (spec "Telas" 12; `.ck-summary` e
 * `.m-summary` de checkout-entrega.html e checkout-pagamento.html): as linhas
 * só leitura, "Editar carrinho" (→ `/carrinho`), Subtotal, Entrega ("A
 * escolher" → serviço e preço) e os totais pela regra do carrinho
 * (`orderTotals`; parcelas por `installmentPlan` no `Price` `installments`):
 * - sem forma (Entrega): Total cheio, a linha do Pix (`pixTotal` com o frete
 *   escolhido, `pix` sobre o subtotal sem ele) e as parcelas, como no carrinho;
 * - Pix: "Desconto Pix − R$ X" (Total cheio − Pix) e Total = o do Pix;
 * - cartão: Total cheio e as parcelas.
 *
 * Os dois modos vêm juntos; quem posiciona é a página. A partir de `lg`, o
 * cartão com tudo à vista; abaixo, o botão "Resumo do pedido (N itens) · R$
 * total" abre e fecha o painel (fechado ao chegar). Depois do `ready`, a
 * mudança do Total é anunciada uma vez (`TotalAnnouncer`), menos a do meio de
 * uma cotação (`quoting`).
 */
export function CheckoutSummary({ lines, shipping, method, ready, quoting = false }: Props) {
  const headingId = useId()
  const panelId = useId()
  const [open, setOpen] = useState(false)
  const { count, subtotalCents } = cartSummary(lines)
  const { totalCents, pixCents } = orderTotals(subtotalCents, shipping?.cents ?? null)
  const shownTotal = method === 'pix' ? pixCents : totalCents

  return (
    <>
      <aside aria-labelledby={headingId} className={BOX.frame}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((current) => !current)}
          className={BOX.toggle}
        >
          <span>Resumo do pedido ({itemsLabel(count)})</span>
          <span className="sr-only"> · </span>
          <span className="flex shrink-0 items-center gap-2">
            <Price
              cents={shownTotal}
              className="font-display text-lg font-semiforte leading-titulo"
            />
            <Icon name={open ? 'chevronUp' : 'chevronDown'} className="text-texto-secundario" />
          </span>
        </button>

        <div id={panelId} className={cn(BOX.panel, !open && 'max-lg:hidden')}>
          <div className={BOX.head}>
            <h2 id={headingId} className={cn(BOX.title, 'max-lg:sr-only')}>
              Resumo do pedido
            </h2>
            <Link href="/carrinho" className={BOX.edit}>
              Editar carrinho
            </Link>
          </div>

          <ul>
            {lines.map((line) => (
              <SummaryLine key={line.id} line={line} />
            ))}
          </ul>

          <div className={BOX.values}>
            <p className="flex justify-between gap-3">
              <span className="text-texto-secundario">Subtotal</span>
              <Price cents={subtotalCents} />
            </p>
            <p className="flex justify-between gap-3">
              <span className="text-texto-secundario">Entrega</span>
              {shipping ? (
                <span className="text-right">
                  {shipping.name} <Price cents={shipping.cents} />
                </span>
              ) : (
                <span className="text-right">A escolher</span>
              )}
            </p>
            {method === 'pix' ? (
              // `.free-v`: verde e forte; o sinal some para o leitor e vira a palavra "menos".
              <p className="flex justify-between gap-3 font-semiforte text-feedback-sucesso-texto">
                <span>Desconto Pix</span>
                <span className="whitespace-nowrap">
                  <span aria-hidden>−</span>
                  <span className="sr-only">menos</span> <Price cents={totalCents - pixCents} />
                </span>
              </p>
            ) : null}
            <p className={BOX.total}>
              <span className={BOX.totalLabel}>Total</span>
              <Price cents={shownTotal} className={BOX.totalValue} />
            </p>
            <div
              data-slot="checkout-summary-notes"
              className={cn(
                'grid content-start gap-2 text-right text-texto-secundario',
                NOTES_RESERVE[method === 'pix' ? 'pix' : 'other'],
              )}
            >
              {method === null ? (
                shipping ? (
                  <Price as="p" variant="pixTotal" cents={pixCents} className="text-pretty" />
                ) : (
                  <Price as="p" variant="pix" cents={subtotalCents} />
                )
              ) : null}
              {method === 'pix' ? null : <Price as="p" variant="installments" cents={totalCents} />}
            </div>
          </div>
        </div>
      </aside>
      <TotalAnnouncer cents={shownTotal} ready={ready} quoting={quoting} />
    </>
  )
}
