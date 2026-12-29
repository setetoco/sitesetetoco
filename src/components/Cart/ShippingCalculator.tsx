'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useId, useRef, type FormEvent, type RefObject } from 'react'
import { useForm, type Resolver } from 'react-hook-form'
import { z } from 'zod'

import { CEP_ERRORS, placeOf, unavailableOf } from '@/components/Shipping/messages'
import { NO_DELIVERY } from '@/lib/shipping/messages'
import { ShippingOptions } from '@/components/Shipping/ShippingOptions'
import { BrField, formatBrValue } from '@/components/store/BrField'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { cepSchema } from '@/lib/brFields'

import type { ShippingQuote } from './useShippingQuote'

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

  const serverError = view.status === 'error' ? CEP_ERRORS[view.erro] : undefined
  const submitting = useRef(false)
  const {
    control,
    handleSubmit,
    setFocus,
    setError,
    clearErrors,
    getFieldState,
    getValues,
    setValue,
  } = useForm<Values, Validation>({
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

  // O CEP do módulo mudou sem passar pelo campo (a conta chegou depois da tela, ou entrou outra): o
  // campo o acompanha, menos o que o cliente já digitou por cima.
  const shownCep = useRef(quote.cep)
  useEffect(() => {
    const before = shownCep.current
    shownCep.current = quote.cep
    if (before === quote.cep || getValues('cep') !== before) return
    setValue('cep', quote.cep)
    clearErrors('cep')
  }, [quote.cep, getValues, setValue, clearErrors])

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
      ? unavailableOf(view)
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
    // Apertado com o ponteiro, o "Calcular" não recebe o foco (`keepFocusOnPress`, no
    // resumo). Com o foco fora do módulo (o "+" de uma linha), ele entra aqui ao pedir:
    // a resposta o leva às opções ou ao campo, como o pedido feito pelo teclado.
    if (!rootRef.current?.contains(document.activeElement)) setFocus('cep')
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
                {formatBrValue('cep', ready.cep)}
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
        <form noValidate onSubmit={onSubmit} onChange={() => quote.typed(getValues('cep'))}>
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
                // A consulta ainda roda: outro "Calcular" só a cancelaria e pediria a mesma
                // coisa. Outro CEP digitado já a cancela (`typed`), e o botão volta a valer.
                pending={quote.view.status === 'loading'}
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

      <ShippingOptions view={view} servico={quote.servico} choose={quote.choose} />
    </div>
  )
}
