'use client'

import { useId } from 'react'

import { Price } from '@/components/store/Price'
import { LoadingAnnouncer } from '@/components/store/Skeleton'
import { Icon, type IconName } from '@/components/ui/icon'
import { formatBRL, TIME_ZONE } from '@/lib/locale'
import type { ShippingOption } from '@/lib/shipping/contract'
import { DEFAULT_HANDLING_DAYS, type ShippingServiceKey } from '@/lib/shipping/services'
import { cn } from '@/utilities/cn'

import { CEP_ERRORS, NO_DELIVERY, placeOf, UNAVAILABLE } from './messages'
import type { ShippingQuoteView } from './useShippingQuoteFor'

/** Ícone de cada serviço, como o protótipo: caminhão no PAC, raio no SEDEX. */
const SERVICE_ICON: Record<ShippingServiceKey, IconName> = { pac: 'truck', sedex: 'bolt' }

const businessDays = (days: number) => (days === 1 ? '1 dia útil' : `${days} dias úteis`)

/** "2 a 3 dias úteis" (ou "3 dias úteis" quando o mínimo e o máximo batem). */
const deliveryRange = ({ prazoMin, prazoMax }: ShippingOption) =>
  prazoMin === prazoMax ? businessDays(prazoMax) : `${prazoMin} a ${prazoMax} dias úteis`

const arrivalFormatter = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: TIME_ZONE,
})

/** `YYYY-MM-DD` (dia de São Paulo) → "qua., 18 de nov.": meio-dia UTC cai no mesmo dia em São Paulo. */
const arrival = (day: string) => arrivalFormatter.format(new Date(`${day}T12:00:00Z`))

/** A mais barata ("Econômico") e a mais rápida ("Mais rápido"): só com mais de uma opção e sem empate. */
function tagsOf(options: ShippingOption[]): Map<ShippingServiceKey, string[]> {
  const tags = new Map<ShippingServiceKey, string[]>()
  if (options.length < 2) return tags
  const only = (pick: (option: ShippingOption) => number) => {
    const best = Math.min(...options.map(pick))
    const winners = options.filter((option) => pick(option) === best)
    return winners.length === 1 ? winners[0]!.servico : null
  }
  const cheapest = only((option) => option.precoCentavos)
  const fastest = only((option) => option.prazoMax * 100 + option.prazoMin)
  for (const [servico, tag] of [
    [cheapest, 'Econômico'],
    [fastest, 'Mais rápido'],
  ] as const) {
    if (servico) tags.set(servico, [...(tags.get(servico) ?? []), tag])
  }
  return tags
}

/** O que a região viva diz quando a cotação volta. */
function announcementOf(view: ShippingQuoteView): string {
  if (view.status === 'error') return CEP_ERRORS[view.erro] ?? UNAVAILABLE
  if (view.status !== 'ready') return ''
  const count = view.body.opcoes.length
  if (count === 0) return NO_DELIVERY
  return `${count} ${count === 1 ? 'opção' : 'opções'} de entrega para ${placeOf(view.body, view.cep)}`
}

/** Selo de cada opção (`.o-tag`): "Mais rápido" no dourado, "Econômico" neutro. */
function OptionTag({ tag }: { tag: string }) {
  return (
    <span
      className={cn(
        'rounded-pill border bg-superficie-cartao px-1.75 py-px text-mini font-semiforte tracking-marcador whitespace-nowrap uppercase',
        tag === 'Mais rápido'
          ? 'border-acao-destaque-forte text-destaque-texto'
          : 'border-borda-padrao text-texto-secundario',
      )}
    >
      {tag}
    </span>
  )
}

/**
 * As caixas do cartão de opção, iguais no cartão e no esqueleto dele: com as
 * mesmas classes, os dois têm a mesma altura e o resumo não pula quando a
 * cotação chega. Cada linha tem a letra dela (o esqueleto usa `h-[1lh]`).
 * - `topo`: transportadora e preço (o preço no canto superior direito: não
 *   disputa a largura do nome e do selo, que cabem em 320 px);
 * - `nome`: nome e selos; `prazo`; `chegada` ("chega até …": a linha quebra se o
 *   texto crescer, WCAG 1.4.12; só a data fica inteira numa linha).
 */
const CARD = {
  box: 'relative flex min-w-0 items-center gap-3 rounded-controle border px-3 py-3 sm:px-3.5',
  icon: 'grid size-9.5 shrink-0 place-items-center rounded-controle',
  body: 'min-w-0 flex-1',
  top: 'flex items-baseline justify-between gap-2 text-sm',
  name: 'flex flex-wrap items-center gap-x-1.75 gap-y-0.75 text-sm',
  range: 'block text-xs',
  arrival: 'block text-xs',
} as const

/** A dica abaixo das opções; o esqueleto reserva a mesma linha. */
const NOTE = 'mt-2.25 flex items-center gap-1.5 text-xs text-pretty'

const noteText = (days: number) => `Prazo já inclui ${businessDays(days)} para postarmos.`

/**
 * Uma opção (`.ship-opt` de carrinho.html): o rádio nativo, escondido, com o
 * nome completo ("Correios SEDEX, 2 a 3 dias úteis, R$ 9,94"); o cartão inteiro
 * é o rótulo. Escolhida: borda e anel dourados (`shadow-selecionado`, espessura e
 * não só cor), ícone em dourado e o visto no canto.
 */
function OptionCard({
  id,
  option,
  name,
  tags,
  checked,
  onChoose,
}: {
  id?: string
  option: ShippingOption
  name: string
  tags: string[]
  checked: boolean
  onChoose: () => void
}) {
  const detailsId = useId()
  return (
    <label
      data-slot="shipping-option"
      className={cn(
        CARD.box,
        'group/opcao cursor-pointer border-borda-enfase bg-superficie-base transicao-suave hover:border-acao-primaria',
        'has-[:checked]:border-acao-destaque-forte has-[:checked]:bg-superficie-cartao has-[:checked]:shadow-selecionado',
        'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-foco',
      )}
    >
      <input
        id={id}
        type="radio"
        name={name}
        value={option.servico}
        checked={checked}
        onChange={onChoose}
        aria-label={`${option.transportadora} ${option.nome}, ${deliveryRange(option)}, ${formatBRL(option.precoCentavos)}`}
        aria-describedby={detailsId}
        className="sr-only"
      />
      <span
        aria-hidden
        data-part="icone"
        className={cn(
          CARD.icon,
          'bg-superficie-elevada text-acao-primaria transicao-suave group-has-[:checked]/opcao:bg-acao-destaque-forte group-has-[:checked]/opcao:text-texto-sobre-destaque',
        )}
      >
        <Icon name={SERVICE_ICON[option.servico]} size="md" />
      </span>
      <span className={CARD.body}>
        <span data-line="topo" className={CARD.top}>
          <span className="text-mini font-semiforte tracking-marcador text-texto-secundario uppercase">
            {option.transportadora}
          </span>
          <Price
            cents={option.precoCentavos}
            className="font-semiforte whitespace-nowrap text-texto-primario"
          />
        </span>
        <span data-line="nome" className={CARD.name}>
          <span className="font-semiforte text-texto-primario">{option.nome}</span>
          {tags.map((tag) => (
            <OptionTag key={tag} tag={tag} />
          ))}
        </span>
        {/* Prazo e "chega até" em linhas próprias: na coluna estreita do resumo, o "·" do
            protótipo sobrava no começo da 2ª linha. O nome do rádio já diz o prazo; a
            descrição soma o dia e os selos. */}
        <span data-line="prazo" className={cn(CARD.range, 'mt-px text-texto-secundario')}>
          {deliveryRange(option)}
        </span>
        <span
          id={detailsId}
          data-line="chegada"
          className={cn(CARD.arrival, 'font-medio text-destaque-texto')}
        >
          chega até <span className="whitespace-nowrap">{arrival(option.chegaAte)}</span>
          {tags.length > 0 ? <span className="sr-only">, {tags.join(', ')}</span> : null}
        </span>
      </span>
      <span
        aria-hidden
        className="absolute -top-1.75 -right-1.75 hidden size-5 place-items-center rounded-pill border-2 border-superficie-cartao bg-acao-destaque-forte text-texto-sobre-destaque group-has-[:checked]/opcao:grid"
      >
        <Icon name="check" />
      </span>
    </label>
  )
}

/** Uma linha falsa na altura de uma linha da letra dela (`h-[1lh]`), como o `SkeletonText`. */
function SkeletonLine({ line, className, bar }: { line: string; className: string; bar: string }) {
  return (
    <span data-line={line} className={cn(className, 'flex h-[1lh] items-center')}>
      <span className={cn('esqueleto h-2.5 rounded-miudo', bar)} />
    </span>
  )
}

/** Um cartão falso com as caixas do `OptionCard` (`CARD`), linha a linha. */
function OptionCardSkeleton() {
  return (
    <div data-slot="shipping-option-skeleton" className={cn(CARD.box, 'border-borda-padrao')}>
      <div data-part="icone" className={cn(CARD.icon, 'esqueleto')} />
      <div className={CARD.body}>
        <SkeletonLine line="topo" className={CARD.top} bar="w-14" />
        <SkeletonLine line="nome" className={CARD.name} bar="w-24" />
        <SkeletonLine line="prazo" className={cn(CARD.range, 'mt-px')} bar="w-20" />
        <SkeletonLine line="chegada" className={CARD.arrival} bar="w-32" />
      </div>
    </div>
  )
}

/**
 * "Calculando": dois cartões falsos com as caixas reais e a linha da dica (o
 * resumo não pula quando a cotação chega), "Carregando…" uma vez (`silent`: quem
 * usa a peça já anunciou a espera). Sem `aria-busy` no módulo (o protótipo usava):
 * ele calaria o anúncio e a região viva do resultado, que moram dentro dele.
 */
function OptionsSkeleton({ silent }: { silent: boolean }) {
  return (
    <>
      {silent ? null : <LoadingAnnouncer />}
      <div data-slot="shipping-skeleton" aria-hidden>
        <div className="mt-2.5 grid gap-2">
          <OptionCardSkeleton />
          <OptionCardSkeleton />
        </div>
        {/* O texto da dica (com os dias padrão), invisível debaixo do brilho: quebra nas
            mesmas linhas que a real, inclusive em 320 px. */}
        <div data-slot="shipping-note-skeleton" className={NOTE}>
          <span className="esqueleto size-4 shrink-0 rounded-pill" />
          <span className="relative">
            <span className="invisible">{noteText(DEFAULT_HANDLING_DAYS)}</span>
            <span className="esqueleto absolute inset-0 rounded-miudo" />
          </span>
        </div>
      </div>
    </>
  )
}

/**
 * A escolha do frete, a mesma no carrinho ("Calcular entrega") e na Entrega do
 * checkout: o esqueleto enquanto calcula, as opções num grupo de rádio (cartão,
 * etiquetas, prazo e "chega até") com a dica dos dias para postar, e a região
 * educada que anuncia o resultado ou o erro, desde o 1º render. Sem opção
 * (nenhuma ou erro), a mensagem visível é de quem usa a peça, junto do campo.
 */
export function ShippingOptions({
  view,
  servico,
  choose,
  describedBy,
  firstOptionId,
  silentLoading = false,
}: {
  view: ShippingQuoteView
  /** O serviço marcado (nenhum ao chegar a cotação, até o cliente escolher). */
  servico: ShippingServiceKey | null
  choose: (servico: ShippingServiceKey) => void
  /** O erro da escolha, de quem usa a peça, ligado ao grupo (a Entrega: "Escolha uma forma de envio."). */
  describedBy?: string
  /** O `id` do 1º rádio: o link do resumo de erros leva o foco a ele. */
  firstOptionId?: string
  /**
   * Esta espera já foi anunciada por quem usa a peça (a Entrega ao abrir, pelo esqueleto
   * da página): o esqueleto das opções não repete o "Carregando…". O resultado é anunciado igual.
   */
  silentLoading?: boolean
}) {
  const name = `${useId()}-opcao`
  const ready = view.status === 'ready' ? view : null
  const options = ready?.body.opcoes ?? []
  const tags = tagsOf(options)

  return (
    <>
      {view.status === 'loading' ? <OptionsSkeleton silent={silentLoading} /> : null}

      {ready && options.length > 0 ? (
        <>
          <div
            role="radiogroup"
            aria-label="Opções de entrega"
            aria-describedby={describedBy}
            className="mt-2.5 grid gap-2"
          >
            {options.map((option, index) => (
              <OptionCard
                key={option.servico}
                id={index === 0 ? firstOptionId : undefined}
                option={option}
                name={name}
                tags={tags.get(option.servico) ?? []}
                checked={servico === option.servico}
                onChoose={() => choose(option.servico)}
              />
            ))}
          </div>
          {ready.body.diasPostagem > 0 ? (
            <p data-slot="shipping-note" className={cn(NOTE, 'text-texto-secundario')}>
              <Icon name="info" />
              {noteText(ready.body.diasPostagem)}
            </p>
          ) : null}
        </>
      ) : null}

      <p data-slot="shipping-announcer" aria-live="polite" className="sr-only">
        {announcementOf(view)}
      </p>
    </>
  )
}
