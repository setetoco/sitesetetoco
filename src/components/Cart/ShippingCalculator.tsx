'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useId, useMemo, useRef, type FormEvent } from 'react'
import { useForm, type FieldErrors } from 'react-hook-form'
import { z } from 'zod'

import { BrField } from '@/components/store/BrField'
import { Price } from '@/components/store/Price'
import { LoadingAnnouncer } from '@/components/store/Skeleton'
import { Button } from '@/components/ui/button'
import { Icon, type IconName } from '@/components/ui/icon'
import { cepSchema } from '@/lib/brFields'
import { formatBRL, TIME_ZONE } from '@/lib/locale'
import type { QuoteBody, ShippingOption } from '@/lib/shipping/contract'
import type { ShippingServiceKey } from '@/lib/shipping/services'
import { cn } from '@/utilities/cn'

import type { QuoteError, ShippingQuote, ShippingQuoteView } from './useShippingQuote'

const schema = z.object({ cep: cepSchema })
type Values = z.infer<typeof schema>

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
      className={cn(
        'group/opcao relative flex cursor-pointer items-center gap-3 rounded-controle border border-borda-enfase bg-superficie-base px-3.5 py-3 transicao-suave hover:border-acao-primaria',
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
        className="grid size-9.5 shrink-0 place-items-center rounded-controle bg-superficie-elevada text-acao-primaria transicao-suave group-has-[:checked]/opcao:bg-acao-destaque-forte group-has-[:checked]/opcao:text-texto-sobre-destaque"
      >
        <Icon name={SERVICE_ICON[option.servico]} size="md" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-mini font-semiforte tracking-marcador text-texto-secundario uppercase">
          {option.transportadora}
        </span>
        <span className="flex flex-wrap items-center gap-x-1.75 gap-y-0.75">
          <span className="text-sm font-semiforte text-texto-primario">{option.nome}</span>
          {tags.map((tag) => (
            <OptionTag key={tag} tag={tag} />
          ))}
        </span>
        {/* Prazo e "chega até" em linhas próprias: na coluna estreita do resumo, o "·" do
            protótipo sobrava no começo da 2ª linha. O nome do rádio já diz o prazo; a
            descrição soma o dia e os selos. */}
        <span className="mt-px block text-xs text-texto-secundario">{deliveryRange(option)}</span>
        <span id={detailsId} className="block text-xs font-medio text-destaque-texto">
          chega até <span className="whitespace-nowrap">{arrival(option.chegaAte)}</span>
          {tags.length > 0 ? <span className="sr-only">. {tags.join(', ')}</span> : null}
        </span>
      </span>
      <Price
        cents={option.precoCentavos}
        className="shrink-0 text-sm font-semiforte whitespace-nowrap text-texto-primario"
      />
      <span
        aria-hidden
        className="absolute -top-1.75 -right-1.75 hidden size-5 place-items-center rounded-pill border-2 border-superficie-cartao bg-acao-destaque-forte text-texto-sobre-destaque group-has-[:checked]/opcao:grid"
      >
        <Icon name="check" />
      </span>
    </label>
  )
}

/**
 * "Calculando": dois cartões falsos na altura das opções (nada pula), "Carregando…"
 * uma vez. Sem `aria-busy` no módulo (o protótipo usava): ele calaria o anúncio e a
 * região viva do resultado, que moram dentro dele.
 */
function OptionsSkeleton() {
  return (
    <>
      <LoadingAnnouncer />
      <div data-slot="shipping-skeleton" aria-hidden className="mt-2.5 grid gap-2">
        <div className="esqueleto h-15.5 rounded-controle" />
        <div className="esqueleto h-15.5 rounded-controle" />
      </div>
    </>
  )
}

/**
 * Módulo "Calcular entrega" do resumo do pedido (`.cep` de carrinho.html, spec
 * do frete "Como funciona" 5), em 3 estados: digitar o CEP (`BrField`, botão
 * "Calcular" marrom) → calculando (esqueleto) → opções (o CEP vira o chip
 * "Entrega para 09010-000 · Santo André/SP" com "Alterar" e as opções num grupo
 * de rádio, nenhuma marcada ao chegar). O resultado e os erros são anunciados
 * numa região educada que existe desde o 1º render.
 *
 * Sem linha vendável (`canQuote`), "Calcular" fica travado e ligado ao motivo
 * da trava do resumo (`lockedReasonId`): a rota não é chamada.
 *
 * Foco: depois de "Calcular" com opções, vai para a 1ª opção (o campo sai da
 * tela; o foco não marca o rádio); "Alterar" volta ao campo com o CEP
 * selecionado; uma recotação que tira da tela o controle em foco leva o foco ao
 * campo (nunca ao `body`).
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
  /** Para onde o foco vai quando a tela trocar (pedido pelo cliente). */
  const focusNext = useRef<'options' | 'input' | null>(null)
  /** O último controle do módulo com foco: se ele sai da tela, o foco não cai no `body`. */
  const lastFocused = useRef<HTMLElement | null>(null)

  const serverError = view.status === 'error' ? FIELD_ERRORS[view.erro] : undefined
  // Por resposta (`view`): uma resposta nova, mesmo com o mesmo erro, volta a marcar o campo.
  const errors = useMemo<FieldErrors<Values> | undefined>(() => {
    const message = view.status === 'error' ? FIELD_ERRORS[view.erro] : undefined
    return message ? { cep: { type: 'server', message } } : undefined
  }, [view])
  const { control, handleSubmit, setFocus } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { cep: quote.cep },
    errors,
    mode: 'onBlur',
    reValidateMode: 'onBlur',
  })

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
    if (wanted === 'options' && calculated) {
      focusNext.current = null
      root.querySelector<HTMLInputElement>('input[type="radio"]')?.focus()
    } else if (wanted === 'input' && !calculated) {
      focusNext.current = null
      setFocus('cep', { shouldSelect: true })
    } else if (
      lastFocused.current &&
      !lastFocused.current.isConnected &&
      (document.activeElement === document.body || document.activeElement === null)
    ) {
      lastFocused.current = null
      if (calculated) root.querySelector<HTMLInputElement>('input[type="radio"]')?.focus()
      else setFocus('cep')
    }
  }, [view, calculated, setFocus])

  const onSubmit = (event: FormEvent<HTMLFormElement>) =>
    handleSubmit(({ cep }) => {
      focusNext.current = 'options'
      quote.calculate(cep)
    })(event)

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
        <div
          data-slot="shipping-cep"
          className="flex items-center gap-2 rounded-controle border border-borda-padrao bg-superficie-elevada pl-3 text-sm text-texto-primario"
        >
          <Icon name="mapPin" className="shrink-0 text-destaque-texto" />
          {/* A cidade numa linha própria (o "·" fica só para o leitor): na coluna de 340 px
              ou em 320 px, "· Santo André/SP" quebrava no meio do chip. */}
          <p className="min-w-0 py-2">
            Entrega para{' '}
            <span className="font-semiforte tracking-marcador whitespace-nowrap tnum">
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
            className="ml-auto shrink-0 px-2.5 text-sm font-medio text-destaque-texto no-underline hover:text-acao-primaria-hover hover:underline"
          >
            Alterar
          </Button>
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
            <p className="mt-2.25 flex items-center gap-1.5 text-xs text-pretty text-texto-secundario">
              <Icon name="info" />
              Prazo já inclui {businessDays(ready.body.diasPostagem)} para postarmos.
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
