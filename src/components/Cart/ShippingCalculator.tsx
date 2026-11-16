'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useId, useRef, type FormEvent, type RefObject } from 'react'
import { useForm, type Resolver } from 'react-hook-form'
import { z } from 'zod'

import { BrField } from '@/components/store/BrField'
import { Price } from '@/components/store/Price'
import { LoadingAnnouncer } from '@/components/store/Skeleton'
import { Button } from '@/components/ui/button'
import { Icon, type IconName } from '@/components/ui/icon'
import { cepSchema } from '@/lib/brFields'
import { formatBRL, TIME_ZONE } from '@/lib/locale'
import type { QuoteBody, ShippingOption } from '@/lib/shipping/contract'
import { DEFAULT_HANDLING_DAYS, type ShippingServiceKey } from '@/lib/shipping/services'
import { cn } from '@/utilities/cn'

import type { QuoteError, ShippingQuote, ShippingQuoteView } from './useShippingQuote'

const schema = z.object({ cep: cepSchema })
type Values = z.infer<typeof schema>

const validate = zodResolver(schema)

/** O que o `resolver` lê a cada validação (o `context` do useForm). */
type Validation = {
  /** É envio ("Calcular" ou Enter) ou só blur. */
  submitting: RefObject<boolean>
  /** O CEP que a rota recusou e a mensagem dela, enquanto essa for a resposta na tela. */
  rejected: { cep: string; message: string } | null
}

/**
 * O frete é opcional antes do checkout: quem só passa pelo campo vazio (Tab até
 * "Finalizar compra") não ouve "Informe o CEP."; o vazio só é erro no "Calcular"
 * ou Enter (`submitting`). Com algo digitado, o blur valida como os outros campos.
 *
 * O erro da rota ("CEP não encontrado…") é daquele CEP: no blur, ele fica enquanto
 * o campo tiver o CEP recusado (sem isto, a validação do blur o apagava: o CEP tem
 * 8 números); outro valor volta à regra comum, e o envio sempre cota de novo.
 */
const resolver: Resolver<Values, Validation> = (values, validation, options) => {
  if (!validation?.submitting.current) {
    if (!values.cep) return { values, errors: {} }
    const rejected = validation?.rejected
    if (rejected?.cep === values.cep) {
      return { values: {}, errors: { cep: { type: 'server', message: rejected.message } } }
    }
  }
  return validate(values, validation, options)
}

/** Erros do campo (o cliente corrige o CEP): ficam no campo, com `aria-invalid`. */
const FIELD_ERRORS: Partial<Record<QuoteError, string>> = {
  cep: 'Informe um CEP válido (8 números).',
  naoEncontrado: 'CEP não encontrado. Confira os números.',
}
const UNAVAILABLE = 'Não foi possível calcular o frete agora. Tente de novo em instantes.'
const NO_DELIVERY = 'Não entregamos neste CEP pelos Correios.'

/** Ícone de cada serviço, como o protótipo: caminhão no PAC, raio no SEDEX. */
const SERVICE_ICON: Record<ShippingServiceKey, IconName> = { pac: 'truck', sedex: 'bolt' }

const formatCep = (cep: string) => `${cep.slice(0, 5)}-${cep.slice(5)}`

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

const placeOf = (body: QuoteBody, cep: string) =>
  body.local ? `${body.local.cidade}/${body.local.uf}` : formatCep(cep)

/** O que a região viva diz quando a cotação volta. */
function announcementOf(view: ShippingQuoteView): string {
  if (view.status === 'error') return FIELD_ERRORS[view.erro] ?? UNAVAILABLE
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
  option,
  name,
  tags,
  checked,
  onChoose,
}: {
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
 * resumo não pula quando a cotação chega), "Carregando…" uma vez. Sem
 * `aria-busy` no módulo (o protótipo usava): ele calaria o anúncio e a região
 * viva do resultado, que moram dentro dele.
 */
function OptionsSkeleton() {
  return (
    <>
      <LoadingAnnouncer />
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
 * Módulo "Calcular entrega" do resumo do pedido (`.cep` de carrinho.html, spec
 * do frete "Como funciona" 5), em 3 estados: digitar o CEP (`BrField`, botão
 * "Calcular" marrom) → calculando (esqueleto) → opções (no lugar do campo, o
 * rótulo "Entrega para" + a caixa com o CEP, a cidade/UF e "Alterar"; as opções
 * num grupo de rádio, nenhuma marcada ao chegar). O resultado e os erros são
 * anunciados numa região educada que existe desde o 1º render.
 *
 * Sem linha vendável (`canQuote`), "Calcular" fica travado e ligado ao motivo
 * da trava do resumo (`lockedReasonId`): a rota não é chamada.
 *
 * Foco: depois de "Calcular" com opções, vai para a 1ª opção (o campo sai da
 * tela; o foco não marca o rádio) e, se a rota recusar o CEP, para o campo, a
 * não ser que o cliente já esteja noutro controle da página (aí o foco fica
 * com ele); "Alterar" volta ao campo com o CEP selecionado; uma recotação que
 * tira da tela o controle em foco leva o foco ao campo (nunca ao `body`). A
 * recotação que o cliente não pediu (o "+") nunca move o foco, nem com erro.
 */
export function ShippingCalculator({
  quote,
  lockedReasonId,
}: {
  quote: ShippingQuote
  lockedReasonId?: string
}) {
  const { view } = quote
  const id = useId()
  const messageId = `${id}-mensagem`
  const rootRef = useRef<HTMLDivElement>(null)
  /**
   * Para onde o foco vai quando a tela trocar (pedido pelo cliente): ao resultado do
   * "Calcular" (a 1ª opção, ou o campo se a rota recusar o CEP) ou ao campo ("Alterar").
   */
  const focusNext = useRef<'result' | 'input' | null>(null)
  /** O último controle do módulo com foco: se ele sai da tela, o foco não cai no `body`. */
  const lastFocused = useRef<HTMLElement | null>(null)

  const serverError = view.status === 'error' ? FIELD_ERRORS[view.erro] : undefined
  const submitting = useRef(false)
  const { control, handleSubmit, setFocus, setError, clearErrors, getFieldState } = useForm<
    Values,
    Validation
  >({
    resolver,
    context: {
      submitting,
      rejected:
        view.status === 'error' && serverError ? { cep: view.cep, message: serverError } : null,
    },
    defaultValues: { cep: quote.cep },
    mode: 'onBlur',
    reValidateMode: 'onBlur',
  })

  // O erro da rota é da resposta na tela (`view`): cada resposta com ele marca o campo, a
  // seguinte sem ele o tira (o erro de digitação, do `resolver`, não é mexido). Por
  // `setError`, que não toca no foco: a prop `errors` do useForm leva o foco ao campo a
  // cada resposta, até na recotação que o cliente não pediu (WCAG 3.2).
  useEffect(() => {
    if (serverError) setError('cep', { type: 'server', message: serverError })
    else if (getFieldState('cep').error?.type === 'server') clearErrors('cep')
  }, [view, serverError, setError, clearErrors, getFieldState])

  const ready = view.status === 'ready' ? view : null
  const options = ready?.body.opcoes ?? []
  const calculated = options.length > 0
  const message =
    view.status === 'error' && !serverError
      ? UNAVAILABLE
      : ready && options.length === 0
        ? NO_DELIVERY
        : null

  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const wanted = focusNext.current
    // O pedido de foco vale só para a resposta que o cliente pediu: terminada a espera
    // (opções, erro ou "não entregamos"), ele cai. Uma recotação sozinha depois (o "+")
    // nunca leva o foco às opções (WCAG 3.2).
    if (view.status !== 'loading') focusNext.current = null
    const active = document.activeElement
    /** O foco ficou sem dono (o controle em foco saiu da tela). */
    const lost = active === null || active === document.body
    if (wanted === 'result' && (calculated || serverError)) {
      // Quem foi para outro controle da página enquanto calculava (o "+", "Finalizar
      // compra") fica onde está: o pedido de foco cai (WCAG 3.2, 2.4.3).
      if (lost || root.contains(active)) {
        if (calculated) root.querySelector<HTMLInputElement>('input[type="radio"]')?.focus()
        else setFocus('cep')
      }
    } else if (wanted === 'input' && !calculated) {
      setFocus('cep', { shouldSelect: true })
    } else if (lastFocused.current && !lastFocused.current.isConnected && lost) {
      lastFocused.current = null
      if (calculated) root.querySelector<HTMLInputElement>('input[type="radio"]')?.focus()
      else setFocus('cep')
    }
  }, [view, calculated, serverError, setFocus])

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    submitting.current = true
    try {
      await handleSubmit(({ cep }) => {
        focusNext.current = 'result'
        quote.calculate(cep)
      })(event)
    } finally {
      submitting.current = false
    }
  }

  const tags = tagsOf(options)

  return (
    <div
      ref={rootRef}
      data-slot="shipping-calculator"
      // a mesma margem da caixa do esqueleto do resumo (`CartSummarySkeleton`)
      className="mb-3.5"
      onFocus={(event) => {
        lastFocused.current = event.target
      }}
      onBlur={(event) => {
        // Saiu de verdade (o elemento segue na tela): não há foco a devolver.
        if (event.target.isConnected) lastFocused.current = null
      }}
    >
      {calculated && ready ? (
        // Ocupa o lugar do campo com as mesmas caixas (o `FieldShell` do CEP: rótulo na mesma
        // letra, vão de 6 px e a linha de 44 px): na troca campo ↔ CEP calculado, o resumo
        // não pula. O protótipo usava uma faixa única, mais baixa que o campo.
        <div data-slot="shipping-cep" className="flex flex-col gap-1.5">
          <p className="flex items-center gap-2 text-sm leading-compacta font-semiforte text-texto-primario">
            <Icon name="mapPin" className="text-destaque-texto" />
            Entrega para{' '}
          </p>
          <div className="flex min-h-11 items-center gap-2 rounded-controle border border-borda-padrao bg-superficie-elevada pl-3 text-sm text-texto-primario">
            {/* CEP e cidade em linhas próprias (o "·" fica só para o leitor): cabem nos 44 px
                em 320 px e na coluna de 340 px. */}
            <p className="min-w-0 leading-compacta">
              <span className="block font-semiforte whitespace-nowrap tnum">
                {formatCep(ready.cep)}
              </span>
              {ready.body.local ? (
                <>
                  <span className="sr-only"> · </span>
                  <span className="block text-xs text-texto-secundario">
                    {placeOf(ready.body, ready.cep)}
                  </span>
                </>
              ) : null}
            </p>
            <Button
              variant="link"
              size="md"
              aria-label="Alterar CEP"
              onClick={() => {
                focusNext.current = 'input'
                quote.edit()
              }}
              // 44 px por cima da borda da linha (`-my-px`): a linha fica com os 44 px do campo.
              className="-my-px ml-auto shrink-0 px-3 text-sm font-medio text-destaque-texto no-underline hover:text-acao-primaria-hover hover:underline"
            >
              Alterar
            </Button>
          </div>
        </div>
      ) : (
        <form noValidate onSubmit={onSubmit}>
          <BrField
            control={control}
            name="cep"
            kind="cep"
            id={`${id}-cep`}
            label={
              <>
                <Icon name="mapPin" className="text-destaque-texto" />
                Calcular entrega
              </>
            }
            placeholder="Seu CEP"
            describedBy={message ? messageId : undefined}
            action={
              <Button
                type="submit"
                variant="primary"
                size="md"
                aria-disabled={!quote.canQuote || undefined}
                aria-describedby={quote.canQuote ? undefined : lockedReasonId}
                className="shrink-0 px-4 text-sm"
              >
                Calcular
              </Button>
            }
          />
          {message ? (
            <p
              id={messageId}
              className="mt-1.5 flex items-start gap-1.5 text-sm text-pretty text-feedback-erro-texto"
            >
              <Icon name="alert" className="mt-0.5 shrink-0" />
              <span>{message}</span>
            </p>
          ) : null}
        </form>
      )}

      {view.status === 'loading' ? <OptionsSkeleton /> : null}

      {calculated && ready ? (
        <>
          <div role="radiogroup" aria-label="Opções de entrega" className="mt-2.5 grid gap-2">
            {options.map((option) => (
              <OptionCard
                key={option.servico}
                option={option}
                name={`${id}-opcao`}
                tags={tags.get(option.servico) ?? []}
                checked={quote.servico === option.servico}
                onChoose={() => quote.choose(option.servico)}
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
    </div>
  )
}
