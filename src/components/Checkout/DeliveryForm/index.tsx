'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState } from 'react'
import { useForm, useWatch, type FieldErrors } from 'react-hook-form'
import type { z } from 'zod'

import { keepChosenService, readSaved } from '@/components/Cart/useShippingQuote'
import { CHOOSE_AGAIN } from '@/components/Shipping/messages'
import { ShippingOptions } from '@/components/Shipping/ShippingOptions'
import { useShippingQuoteFor } from '@/components/Shipping/useShippingQuoteFor'
import { BrField, formatBrValue } from '@/components/store/BrField'
import { ErrorSummary } from '@/components/store/ErrorSummary'
import { keepFocusOnPress } from '@/components/store/keepFocusOnPress'
import { useFocusLeave } from '@/components/store/useFocusLeave'
import { Field, FieldShell, fieldControlClass } from '@/components/store/Field'
import { FieldErrorAnnouncer } from '@/components/store/FieldErrorAnnouncer'
import { LoadingAnnouncer } from '@/components/store/Skeleton'
import { Button, PENDING_LABEL } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Icon } from '@/components/ui/icon'
import { Label } from '@/components/ui/label'
import { cepSchema } from '@/lib/brFields'
import { BR_STATES } from '@/lib/brStates'
import type { CartLineData } from '@/lib/cart/lines'
import {
  contactSchema,
  deliverySchema,
  knownFields,
  type CheckoutContact,
  type CheckoutDelivery,
} from '@/lib/checkout/contract'
import { useAuth } from '@/providers/Auth'
import { cn } from '@/utilities/cn'

import { CardAlert } from '../CardAlert'
import { DELIVERY_COPY } from '../deliveryCopy'
import { useCheckoutState } from '../CheckoutState'
import { Card } from './DeliveryCard'
import { readDeliveryDraft, writeDeliveryDraft } from './deliveryDraft'
import {
  ACCOUNT_HINT,
  CEP_SEARCH_URL,
  CHOOSE_SHIPPING,
  CONFIRM_ADDRESS,
  NO_ADDRESS,
  EMPTY,
  FIELD_ORDER,
  LABEL,
  NO_NUMBER,
  PAYMENT_REFUSED,
  accountNameOf,
  draftNameOf,
  checkedOption,
  isWideStateError,
  optional,
  resolver,
  startValues,
  summaryText,
  type FilledBy,
  type Name,
  type schema,
  type Validation,
  type Values,
} from './deliveryFields'
import { useCepAddress } from './useCepAddress'
import { useShippingChoice } from './useShippingChoice'

/**
 * Formulário da Entrega (spec "Telas" 13; cartões Identificação e Endereço de
 * checkout-entrega.html): react-hook-form + Zod, validação no blur e no envio.
 * - Os campos nascem do estado do checkout depois da hidratação, uma vez só e
 *   só nos campos vazios (o que o cliente já digitou fica). O rascunho da aba
 *   (`deliveryDraft.ts`: o digitado e ainda não enviado, sem o CPF) vence o estado:
 *   é o mais novo. Daí em diante, cada mudança regrava o rascunho.
 * - Cliente logado: o e-mail da conta, só leitura (`readOnly`, segue focável),
 *   também quando o login chega depois.
 * - "Sem número": grava `S/N` e desliga o campo. O `disabled` vai só no input
 *   (o do react-hook-form tiraria o `S/N` do envio).
 * - Envio com erro: o resumo no topo recebe o foco (um link por erro, na ordem
 *   da tela); o erro do blur antes do 1º envio fica só no campo.
 * - Envio válido: o estado do checkout recebe só os campos do contrato (o CPF
 *   fica em memória) e a tela vai ao Pagamento.
 * - Pedido de foco do Pagamento, consumido uma vez: sem o CPF, foca o CPF; com a recusa do
 *   servidor, a mensagem e o foco na Cidade, na UF ou no cartão "Forma de envio", e a tela
 *   abre com o que foi enviado (sem o rascunho).
 * - Endereço "CEP primeiro" (`cep-hero`, `addr-skel` e `cep-loc` do protótipo): o
 *   CEP válido vai à cotação do frete (`lines`: as linhas da guarda); consultando,
 *   o esqueleto; a resposta preenche rua, bairro, cidade e UF e mostra os campos,
 *   com a linha do lugar e "Trocar CEP". Esses 4 campos são do CEP: outro CEP
 *   válido no campo os esvazia já (também os do endereço salvo e os que o cliente
 *   digitou) e a resposta dele os preenche; com o mesmo CEP, a resposta só mexe no
 *   campo vazio ou no que ela mesma preencheu, menos na Cidade e na UF, que são sempre as
 *   do CEP que as traz (só de leitura). Número, complemento, quem recebe e
 *   referência nunca mudam. Sem endereço na resposta ou com o frete fora: à mão. CEP
 *   recusado: erro no campo, e o CEP fica à vista até a resposta do CEP corrigido.
 *   Os campos escondidos ficam no formulário (`hidden`, fora do Tab, do leitor e
 *   do resumo); só "Trocar CEP" os esconde de novo.
 * - Envio com o endereço escondido nunca passa: os campos aparecem (com os
 *   erros deles no resumo, se não houver erro à vista). Sem erro nenhum, o aviso
 *   "Confira o endereço antes de continuar." no cartão e na região viva, até o próximo envio
 *   ou "Trocar CEP".
 * - Forma de envio (a mesma cotação): sem CEP, o texto de espera; consultando, o
 *   esqueleto (com "Carregando…", menos com `loadingAnnounced`); as opções num
 *   grupo de rádio, marcado ao abrir o serviço do estado,
 *   senão o do carrinho, se vier na cotação. Sem cotação (rota fora ou nenhuma
 *   opção): o aviso no cartão, com "Tentar de novo", e o "Continuar"
 *   travado com ele. Tentando de novo, o aviso e o botão ficam (com o esqueleto) até a
 *   resposta; ela leva o foco que estava no botão ao rádio marcado ou ao 1º (nunca ao
 *   `body`; apertado com o ponteiro, o botão não recebe o foco, que fica onde estava). Sem cotação,
 *   a tentativa de envio (o Enter num campo, o "Continuar" travado) leva o foco ao
 *   aviso. CEP recusado: nada à vista no cartão (o erro está no CEP); a região
 *   viva das opções o anuncia, como anuncia as opções.
 * - Envio sem frete escolhido com um CEP válido nunca passa: "Escolha uma forma de envio." no
 *   cartão e no resumo, até haver escolha. Consultando, o envio espera a resposta (`waitForQuote`). O envio
 *   válido grava o serviço, o preço e o prazo da opção marcada na tela.
 * - `onShippingChange` (o resumo do pedido): o nome e o preço da opção marcada a cada
 *   mudança, `null` quando nenhuma fica marcada.
 * - `onQuotingChange` (o resumo do pedido): `true` enquanto a cotação de um CEP novo (ou o
 *   "Tentar de novo") roda, `false` com a resposta; na mesma rodada do `onShippingChange`.
 * - `onRestored`: uma vez, quando o que estava salvo já voltou à tela: a 1ª cotação do
 *   CEP salvo respondeu (com o frete guardado já enviado ao `onShippingChange`), não há o
 *   que cotar, ou o cliente pôs outro CEP no campo antes dessa resposta. O que muda depois
 *   disso é ação do cliente.
 * - `loadingAnnounced`: quem monta o formulário acabou de anunciar "Carregando…" (o
 *   esqueleto da página) e a espera ainda é a mesma: o esqueleto das opções não repete.
 */
export function DeliveryForm({
  lines,
  onStaleItems,
  onShippingChange,
  onQuotingChange,
  onRestored,
  loadingAnnounced = false,
}: {
  lines: CartLineData[]
  /** Lê de novo o carrinho e o estoque quando o frete recusa os itens (P-1118). */
  onStaleItems?: () => Promise<void>
  onShippingChange?: (shipping: { name: string; cents: number } | null) => void
  onQuotingChange?: (quoting: boolean) => void
  onRestored?: () => void
  loadingAnnounced?: boolean
}) {
  const uid = useId()
  const idOf = (name: Name) => `${uid}${name}`
  const noNumberId = `${uid}noNumber`
  const router = useRouter()
  const checkout = useCheckoutState()
  const { hydrated, save, takeFocusRequest, peekFocusRequest } = checkout
  const account = useAuth().user ?? null
  const accountID = account?.id ?? null
  const accountEmail = account?.email
  const accountName = accountNameOf(account)
  const sentName = checkout.contact?.name
  const rejectedCepRef = useRef<Validation['rejected']['current']>(null)
  const refusedRef = useRef<Validation['refused']['current']>(null)
  const unplacedRef = useRef<Validation['unplaced']['current']>(null)
  const {
    control,
    register,
    handleSubmit,
    getValues,
    setValue,
    setFocus,
    setError,
    clearErrors,
    getFieldState,
    subscribe,
    formState: { errors, submitCount, isSubmitting },
  } = useForm<Values, Validation, z.output<typeof schema>>({
    resolver,
    context: { rejected: rejectedCepRef, refused: refusedRef, unplaced: unplacedRef },
    defaultValues: { ...EMPTY, noNumber: false },
    mode: 'onBlur',
    reValidateMode: 'onBlur',
    // o foco vai ao resumo de erros, não ao 1º campo
    shouldFocusError: false,
  })

  /**
   * De qual CEP são rua, bairro, cidade e UF, e o que a consulta escreveu neles: o campo é
   * da consulta enquanto tiver esse valor.
   */
  const filledRef = useRef<FilledBy>({ cep: null, values: {} })

  // A cotação do frete pelo CEP do campo (só o válido): a mesma para o endereço e a Forma de envio.
  // `compute`: re-renderiza só quando o CEP válido muda, não a cada tecla.
  const cep = useWatch({
    control,
    name: 'postalCode',
    compute: (value) => {
      const parsed = cepSchema.safeParse(value)
      return parsed.success ? parsed.data : null
    },
  })
  const { view, canQuote, servico, choose, retry } = useShippingQuoteFor(cep, lines, {
    onStaleItems,
  })

  /** O CEP com que a tela abriu (o do rascunho, o do estado ou o do carrinho; vazio sem nenhum). */
  const openingCepRef = useRef('')
  // Valores iniciais: depois de ler o `sessionStorage` (`hydrated`), uma vez só.
  const startedRef = useRef(false)
  // O rascunho: cada mudança dos campos, só depois dos valores iniciais (antes, o e-mail da conta
  // ou um campo preenchido cedo gravariam um rascunho quase vazio por cima do guardado). O nome
  // que a conta pôs no campo fica fora (`draftNameOf`).
  useEffect(
    () =>
      subscribe({
        formState: { values: true },
        callback: ({ values }) => {
          if (!startedRef.current) return
          const name = draftNameOf(values.name, sentName, accountName)
          writeDeliveryDraft(accountID, { ...values, name })
        },
      }),
    [subscribe, accountID, accountName, sentName],
  )
  useEffect(() => {
    if (!hydrated || startedRef.current) return
    startedRef.current = true
    // O que o Pagamento recusou é o que ela enviou (o estado): a Entrega abre com isso, e a
    // mensagem fala do que está na tela. O rascunho mais novo, que não foi enviado, não entra.
    const request = peekFocusRequest()
    const refused = request !== null && request !== 'cpf'
    const draft = refused ? null : readDeliveryDraft(accountID)
    // O rascunho é o mais novo: vence o estado (o campo que ela apagou fica vazio).
    const start = { ...startValues(checkout, account), ...draft }
    for (const name of FIELD_ORDER) {
      const value = start[name]
      if (value && !getValues(name)) setValue(name, value)
    }
    if (getValues('number') === NO_NUMBER) setValue('noNumber', true)
    // O endereço na tela é do CEP que veio com ele: o do rascunho ou, se o rascunho voltou sem o
    // CEP (o carrinho cotou outro) ou não há rascunho, o do estado. A resposta desse CEP só
    // preenche o campo vazio, nunca apaga nem troca o que ela digitou (P-1324).
    const addressCep =
      draft && 'postalCode' in draft ? draft.postalCode : checkout.delivery?.postalCode
    filledRef.current.cep = addressCep || null
    openingCepRef.current = getValues('postalCode')
    // Com o mesmo CEP, vale a última escolha: a do carrinho (o envio da Entrega grava a dela lá,
    // `keepChosenService`). Senão a do estado, senão a do carrinho: o hook só marca a que vier na
    // cotação. O que o Pagamento recusou não volta marcado: a mensagem pede para ela escolher.
    const saved = readSaved(accountID)
    const cartChoice = saved?.cep === openingCepRef.current ? saved.servico : undefined
    const service = cartChoice ?? checkout.shipping?.service ?? saved?.servico
    if (service && !(refused && request.field === 'shipping')) choose(service)
  }, [hydrated, checkout, account, accountID, getValues, setValue, choose, peekFocusRequest])

  // O e-mail da conta, quando o login chegar (pode ser depois da 1ª renderização).
  useEffect(() => {
    if (!accountEmail) return
    setValue('email', accountEmail)
    clearErrors('email')
  }, [accountEmail, setValue, clearErrors])

  // O pedido do Pagamento vale uma vez: o `takeFocusRequest` o consome (a 2ª rodada do
  // StrictMode não acha mais nada). Depois dos valores iniciais (o efeito acima). A forma de
  // envio recusada: o foco vai à mensagem, que já está no cartão (`useShippingChoice`). A
  // Cidade ou a UF recusada: o campo recebe a mensagem do servidor e o foco; ela fica enquanto
  // o CEP e o valor forem os mesmos (`refusedRef`, lido pelo `resolver`: o blur não a apaga).
  useEffect(() => {
    if (!hydrated) return
    const request = takeFocusRequest()
    if (request === null) return
    if (request === 'cpf') setFocus('cpf')
    else if (request.field === 'shipping') {
      document.getElementById(`${uid}shippingRefusal`)?.focus()
    } else {
      const { field, message } = request
      const typed = cepSchema.safeParse(getValues('postalCode'))
      if (typed.success) {
        refusedRef.current = { field, cep: typed.data, value: getValues(field), message }
      }
      setError(field, { type: PAYMENT_REFUSED, message })
      document.getElementById(`${uid}${field}`)?.focus()
    }
  }, [hydrated, takeFocusRequest, setFocus, setError, getValues, uid])

  const {
    serverError,
    place,
    locked,
    setRevealed,
    confirming,
    setConfirming,
    noAddress,
    setFixingCep,
    addressShown,
    heroShown,
    isShown,
    focusNextRef,
    heroRef,
    placeRef,
    changeCep,
    confirmSameCep,
  } = useCepAddress({
    cep,
    view,
    canQuote,
    uid,
    noNumberId,
    checkout,
    rejectedCepRef,
    refusedRef,
    unplacedRef,
    filledRef,
    getValues,
    setValue,
    getFieldState,
    setError,
    clearErrors,
  })

  // O endereço salvo abre sem o CEP grande. Se o CEP que abriu a tela não é válido (ela saiu no
  // meio do "Trocar CEP", e o rascunho guardou o CEP pela metade ou vazio), ele fica à vista
  // para ela terminar. Depois dos valores iniciais (o efeito lá em cima roda antes deste).
  const cepCheckedRef = useRef(false)
  useEffect(() => {
    if (!hydrated || cepCheckedRef.current) return
    cepCheckedRef.current = true
    if (checkout.delivery && !cepSchema.safeParse(getValues('postalCode')).success) {
      setFixingCep(true)
    }
  }, [hydrated, checkout, getValues, setFixingCep])

  const noNumber = useWatch({ control, name: 'noNumber' })
  const typedNumberRef = useRef('')
  const toggleNoNumber = (checked: boolean) => {
    // A caixa desliga o Número. Com o ponteiro o foco não vem à caixa (`keepFocusOnPress`; no
    // Safari, nunca veio): se ele está no Número, vem agora, em vez de cair no `body`.
    if (checked && document.activeElement?.id === idOf('number')) {
      document.getElementById(noNumberId)?.focus()
    }
    // O número já digitado volta ao desmarcar: um toque errado não obriga a digitar de novo.
    if (checked) typedNumberRef.current = getValues('number')
    setValue('noNumber', checked)
    setValue('number', checked ? NO_NUMBER : typedNumberRef.current, { shouldDirty: true })
    clearErrors('number')
  }

  const {
    chosen,
    noQuote,
    setChoiceAsked,
    shippingMissing,
    hasOptions,
    shippingIds,
    shippingNotice,
    retryQuote,
    refusal,
    choiceDropped,
    refusalRef,
    refusalFocus,
    optionsRef,
    optionsFocus,
  } = useShippingChoice({
    view,
    servico,
    retry,
    canQuote,
    cep,
    serverError,
    uid,
    hydrated,
    startedRef,
    openingCepRef,
    checkout,
    getValues,
    onShippingChange,
    onRestored,
    onQuotingChange,
  })

  // Antes do 1º envio, o erro do blur fica só no campo. O da escolha vem depois do endereço.
  const summaryErrors =
    submitCount === 0
      ? []
      : [
          ...FIELD_ORDER.flatMap((name) => {
            const error = errors[name]
            // campo escondido: o link não teria onde focar
            if (!error?.message || !isShown(name)) return []
            return [{ fieldId: idOf(name), message: summaryText(name, error) }]
          }),
          // Sem rádios (consultando), o link leva ao erro do cartão.
          ...(shippingMissing
            ? [
                {
                  key: 'shipping',
                  fieldId: hasOptions ? shippingIds.firstOption : shippingIds.error,
                  message: CHOOSE_SHIPPING,
                },
              ]
            : []),
        ]

  /**
   * Sem cotação, toda tentativa de envio responde no aviso do cartão: o foco vai a ele (e a
   * tela rola até ele; no celular o cartão pode estar fora da vista). Nada é validado,
   * gravado nem navega.
   */
  const focusNoQuote = () => document.getElementById(shippingIds.noQuote)?.focus()

  /**
   * O resumo de erros ou o erro da escolha saiu da tela com o foco nele, sem ação do cliente
   * (a resposta da cotação chegou): o foco vai ao que a resposta trouxe. O CEP recusado → o
   * CEP, que voltou com o erro; o serviço marcado → o rádio dele; senão, o "Continuar".
   */
  const submitRef = useRef<HTMLButtonElement>(null)
  const focusAfterErrorLeft = () => {
    const target = serverError
      ? document.getElementById(`${uid}postalCode`)
      : (checkedOption(shippingIds.firstOption) ?? submitRef.current)
    target?.focus()
  }
  const choiceErrorRef = useRef<HTMLParagraphElement>(null)
  const choiceErrorFocus = useFocusLeave(choiceErrorRef, shippingMissing, focusAfterErrorLeft)
  // O aviso sem cotação e o "Tentar de novo" somem quando uma recotação que ela não pediu (os
  // itens mudaram) traz opções. `visible` falso: quem decide é sempre o `onLeave`.
  const noQuoteRef = useRef<HTMLDivElement>(null)
  const noQuoteFocus = useFocusLeave(noQuoteRef, false, focusAfterErrorLeft)

  /** Pedido de envio já aceito: o botão fica "Enviando…" até a troca de tela. */
  const [leaving, setLeaving] = useState(false)

  /**
   * "Continuar" com tudo válido e a cotação do CEP ainda rodando: em vez de acusar a escolha que
   * ela ainda não pôde fazer, o envio espera a resposta, com o botão ocupado, e sai sozinho
   * quando ela chega (aí é o envio comum: vai ao Pagamento com a opção que voltou marcada, ou
   * diz o que falta). Mexer no formulário no meio da espera a encerra.
   */
  const [waitingQuote, setWaitingQuote] = useState(false)
  const quoting = view.status === 'loading'
  const formRef = useRef<HTMLFormElement>(null)
  /** Quem espera a cotação: `true` quando ela responde, `false` se a espera caiu antes. */
  const quoteWaitRef = useRef<((answered: boolean) => void) | null>(null)
  const quotingRef = useRef(quoting)
  useEffect(() => {
    quotingRef.current = quoting
    // A resposta que trocou a cidade ou a UF que ela tinha liga o aviso de conferir o endereço:
    // a espera acaba sem enviar, e o envio seguinte é um gesto dela, depois de ver o aviso.
    if (!quoting) quoteWaitRef.current?.(!confirming)
  }, [quoting, confirming])
  useEffect(() => () => quoteWaitRef.current?.(false), [])
  const waitForQuote = async () => {
    quoteWaitRef.current?.(false)
    setWaitingQuote(true)
    const answered = await new Promise<boolean>((resolve) => {
      quoteWaitRef.current = (value) => {
        quoteWaitRef.current = null
        resolve(value)
      }
      // A resposta chegou entre o clique e esta espera (o `onValid` ainda era o do desenho
      // anterior): ninguém mais a avisaria, e o botão ficaria ocupado para sempre.
      if (!quotingRef.current) quoteWaitRef.current(true)
    })
    setWaitingQuote(false)
    // Pelo formulário: o envio lê o desenho de agora (a opção marcada, os erros), não o do clique.
    if (answered) formRef.current?.requestSubmit()
  }

  // Envio com o endereço escondido nunca passa: o cliente vê o endereço antes de seguir. Sem
  // opção marcada também não (o cartão e o resumo dizem por quê).
  const onValid = (values: z.output<typeof schema>) => {
    if (!addressShown) {
      focusNextRef.current = 'address'
      setRevealed(true)
      setConfirming(true)
      return
    }
    if (!chosen) {
      if (quoting) void waitForQuote()
      return
    }
    setLeaving(true)
    // O pedido de foco que chegou com esta tela já aberta (a resposta atrasada de um pagamento)
    // falava do envio anterior: não abre a próxima Entrega.
    takeFocusRequest()
    keepChosenService(accountID, values.postalCode, chosen.servico)
    save({
      email: values.email,
      contact: knownFields(contactSchema, values) as CheckoutContact,
      cpf: values.cpf,
      delivery: knownFields(deliverySchema, values) as CheckoutDelivery,
      shipping: {
        service: chosen.servico,
        seenCents: chosen.precoCentavos,
        minDays: chosen.prazoMin,
        maxDays: chosen.prazoMax,
        chegaAte: chosen.chegaAte,
      },
    })
    router.push('/checkout/pagamento')
  }

  // Com o endereço escondido e nenhum erro à vista, os campos aparecem com os erros deles.
  const onInvalid = (invalid: FieldErrors<Values>) => {
    // Rede de segurança: erro no CEP com o CEP grande escondido. Ele aparece e entra no resumo.
    if (invalid.postalCode && !heroShown) setFixingCep(true)
    if (!addressShown && !FIELD_ORDER.some((name) => invalid[name] && isShown(name))) {
      setRevealed(true)
    }
  }

  const hintId = `${uid}cepHint`

  // A UF troca de controle quando trava ou destrava (lista de escolher ↔ campo só de leitura,
  // com o mesmo id): se o foco estava nela, vai ao controle novo, nunca ao `body`.
  const stateBlockRef = useRef<HTMLDivElement>(null)
  const stateFocus = useFocusLeave(stateBlockRef, false, () =>
    document.getElementById(idOf('state'))?.focus(),
  )
  /** A frase longa da UF (a recusa do Pagamento, a faixa do CEP): na largura da Cidade e da UF. */
  const wideStateError = isWideStateError(errors.state?.type) ? errors.state?.message : undefined
  const stateErrorId = `${idOf('state')}-error`

  return (
    <form
      noValidate
      onMouseDownCapture={keepFocusOnPress}
      ref={formRef}
      onSubmit={(event) => {
        if (noQuote) {
          event.preventDefault()
          focusNoQuote()
          return
        }
        // Consultando, ela ainda não pôde escolher: o envio não acusa a escolha (`onValid` espera).
        setChoiceAsked(!chosen && cep !== null && !serverError && !quoting)
        setConfirming(false)
        // dentro do evento: o `onValid` grava o pedido de foco (um `ref`)
        return handleSubmit(onValid, onInvalid)(event)
      }}
      // Ela voltou a mexer no formulário: o envio que esperava a cotação não sai mais sozinho.
      onChange={() => quoteWaitRef.current?.(false)}
      className="flex flex-col gap-4.5"
    >
      <ErrorSummary errors={summaryErrors} focusKey={submitCount} onLeave={focusAfterErrorLeft} />

      <Card step="01" title="Identificação" intro={DELIVERY_COPY.identification}>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field
            id={idOf('email')}
            label={LABEL.email}
            type="email"
            autoComplete="email"
            placeholder="seu@email.com"
            // Sempre o da conta (o formulário só monta com login, D-0036): não se digita aqui.
            readOnly
            hint={ACCOUNT_HINT}
            error={errors.email?.message}
            className="sm:col-span-2"
            {...register('email')}
          />
          <Field
            id={idOf('name')}
            label={LABEL.name}
            autoComplete="name"
            autoCapitalize="words"
            error={errors.name?.message}
            className="sm:col-span-2"
            aria-required
            {...register('name')}
          />
          <BrField
            control={control}
            name="phone"
            kind="mobilePhone"
            id={idOf('phone')}
            label={LABEL.phone}
            hint={DELIVERY_COPY.phoneHint}
            placeholder="(11) 99999-9999"
            required
          />
          <BrField
            control={control}
            name="cpf"
            kind="cpf"
            id={idOf('cpf')}
            label={LABEL.cpf}
            hint={DELIVERY_COPY.cpfHint}
            placeholder="000.000.000-00"
            required
          />
        </div>
      </Card>

      <Card step="02" title="Endereço de entrega" intro={DELIVERY_COPY.address}>
        {/* `.cep-hero`: o CEP no topo, maior e com o espaçamento de código. */}
        <div
          ref={heroRef}
          hidden={!heroShown}
          onInput={confirmSameCep}
          className="mb-4.5 flex max-w-80 flex-col gap-1 [&_input]:min-h-13 [&_input]:text-lg [&_input]:font-semiforte [&_input]:tracking-codigo"
        >
          <BrField
            control={control}
            name="postalCode"
            kind="cep"
            id={idOf('postalCode')}
            label="Comece pelo CEP"
            icon="mapPin"
            placeholder="00000-000"
            describedBy={addressShown ? undefined : hintId}
            required
          />
          {/* `.ch-help`: a dica e o link na mesma linha (quebra em 320 px). */}
          <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-texto-secundario">
            {addressShown ? null : <span id={hintId}>{DELIVERY_COPY.cepHint}</span>}
            <a
              href={CEP_SEARCH_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center text-destaque-texto underline underline-offset-4 hover:text-texto-primario"
            >
              {DELIVERY_COPY.cepSearch} <span className="sr-only">(abre em nova aba)</span>
            </a>
          </p>
        </div>

        {/* `.addr-skel`: consultando, reserva o lugar do endereço. Sem `aria-busy` (calaria o
            anúncio da espera, que é da Forma de envio). */}
        {!addressShown && view.status === 'loading' ? (
          <div data-slot="address-skeleton" aria-hidden className="grid gap-3">
            <div className="esqueleto h-11 rounded-controle" />
            <div className="esqueleto h-11 w-11/20 rounded-controle" />
            <div className="esqueleto h-11 rounded-controle" />
          </div>
        ) : null}

        {/* `.cep-loc`: o lugar do CEP e "Trocar CEP", no lugar do CEP grande. */}
        <div
          ref={placeRef}
          data-slot="cep-place"
          hidden={heroShown}
          className="mb-4 flex min-h-11 items-center gap-2 rounded-controle border border-borda-padrao bg-superficie-elevada pl-3.5 text-sm"
        >
          <Icon name="mapPin" className="shrink-0 text-destaque-texto" />
          <p className="min-w-0 py-2 leading-compacta text-pretty">
            {place ? (
              <>
                <span className="font-semiforte text-texto-primario">{place}</span>
                {' · '}
              </>
            ) : null}
            <span className="whitespace-nowrap text-texto-secundario tnum">
              CEP {formatBrValue('cep', cep ?? '')}
            </span>
          </p>
          <Button
            variant="link"
            size="md"
            // Trocar o CEP é mexer no formulário: o envio que esperava a cotação não sai mais.
            onClick={() => {
              quoteWaitRef.current?.(false)
              changeCep()
            }}
            // 44 px por cima da borda da linha (`-my-px`): a linha fica com os 44 px do campo.
            className="-my-px ml-auto shrink-0 px-3 text-sm font-medio text-destaque-texto no-underline hover:text-acao-primaria-hover hover:underline"
          >
            Trocar CEP
          </Button>
        </div>

        {/* Na tela e, uma vez, na região viva: o foco vai a um campo do endereço, que sozinho
            não diz por que o envio parou. As regiões vivas dos avisos existem desde que o
            formulário abre, vazias: o leitor de tela anuncia o que muda, não o que nasce junto. */}
        <LoadingAnnouncer label={addressShown && confirming ? CONFIRM_ADDRESS : ''} />
        {addressShown && confirming ? (
          <CardAlert tone="warning" className="mb-3.5">
            {CONFIRM_ADDRESS}
          </CardAlert>
        ) : null}

        {/* O CEP não trouxe o endereço: na tela e, uma vez, na região viva (o foco vai à rua
            vazia, que sozinha não diz por que nada foi preenchido). */}
        <LoadingAnnouncer label={addressShown && noAddress ? NO_ADDRESS : ''} />
        {addressShown && noAddress ? (
          <CardAlert tone="warning" className="mb-3.5">
            {NO_ADDRESS}
          </CardAlert>
        ) : null}

        <div hidden={!addressShown} className="grid gap-3.5 sm:grid-cols-2">
          <Field
            id={idOf('street')}
            label={LABEL.street}
            autoComplete="address-line1"
            error={errors.street?.message}
            className="sm:col-span-2"
            aria-required
            {...register('street')}
          />
          <div className="grid grid-cols-[minmax(0,8.125rem)_minmax(0,1fr)] gap-3.5 sm:col-span-2">
            <div className="flex flex-col gap-1">
              <Field
                id={idOf('number')}
                label={LABEL.number}
                error={errors.number?.message}
                aria-required={!noNumber || undefined}
                {...register('number')}
                disabled={noNumber}
              />
              <div className="flex min-h-11 items-center gap-2">
                <Checkbox
                  id={noNumberId}
                  checked={noNumber}
                  onCheckedChange={(checked) => toggleNoNumber(checked === true)}
                />
                <Label htmlFor={noNumberId} className="text-texto-secundario">
                  Sem número
                </Label>
              </div>
            </div>
            <Field
              id={idOf('complement')}
              label={optional(LABEL.complement)}
              autoComplete="address-line2"
              placeholder="Apto, bloco, casa…"
              error={errors.complement?.message}
              {...register('complement')}
            />
          </div>
          <Field
            id={idOf('district')}
            label={LABEL.district}
            autoComplete="address-level3"
            error={errors.district?.message}
            aria-required
            {...register('district')}
          />
          {/* A Cidade e a UF que o CEP dá ficam só de leitura (seguem no Tab e no envio), com o
              fundo da linha do lugar: para mudar, "Trocar CEP". */}
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,5.625rem)] gap-3.5 [&_input[readonly]]:bg-superficie-elevada">
            <Field
              id={idOf('city')}
              label={LABEL.city}
              autoComplete="address-level2"
              error={errors.city?.message}
              aria-required
              {...register('city')}
              readOnly={locked.city}
            />
            <div ref={stateBlockRef} data-slot="state-field" {...stateFocus}>
              {/* A frase larga mora fora do bloco do campo: o erro que entra ao sair da UF é
                  dito por aqui (o rótulo e o `focusout` são os deste bloco). */}
              <FieldErrorAnnouncer
                error={wideStateError && !locked.state ? wideStateError : undefined}
              />
              {locked.state ? (
                <Field
                  id={idOf('state')}
                  label={LABEL.state}
                  autoComplete="address-level1"
                  aria-required
                  {...register('state')}
                  readOnly
                />
              ) : (
                <FieldShell
                  id={idOf('state')}
                  label={LABEL.state}
                  error={wideStateError ? undefined : errors.state?.message}
                  describedBy={wideStateError ? stateErrorId : undefined}
                >
                  {(a11y) => (
                    <div className="relative">
                      <select
                        {...register('state')}
                        {...a11y}
                        aria-invalid={errors.state ? true : undefined}
                        aria-required
                        autoComplete="address-level1"
                        className={cn(
                          fieldControlClass,
                          'min-h-11 w-full appearance-none border pr-8 text-base',
                        )}
                      >
                        {/* Vazia na tela ("Selecione" não cabe nos 90 px do campo: 73,5 px de
                            texto em 44 px); o nome é para o leitor de tela, que sem ele diz "em
                            branco". */}
                        <option value="" aria-label="Selecione" />
                        {BR_STATES.map(({ uf }) => (
                          <option key={uf} value={uf}>
                            {uf}
                          </option>
                        ))}
                      </select>
                      <Icon
                        name="chevronDown"
                        className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-texto-secundario"
                      />
                    </div>
                  )}
                </FieldShell>
              )}
            </div>
            {/* A frase não cabe nos 90 px da UF: fica abaixo dos dois, ligada à UF pelo id. */}
            {wideStateError && !locked.state ? (
              <p
                id={stateErrorId}
                className="col-span-2 flex items-start gap-1.5 text-sm text-feedback-erro-texto"
              >
                <Icon name="alert" className="mt-0.5 shrink-0" />
                <span>{wideStateError}</span>
              </p>
            ) : null}
          </div>
          <Field
            id={idOf('recipient')}
            label={optional(LABEL.recipient)}
            autoComplete="off"
            autoCapitalize="words"
            placeholder="Se for presente ou entrega para outra pessoa"
            error={errors.recipient?.message}
            className="sm:col-span-2"
            {...register('recipient')}
          />
          <Field
            id={idOf('reference')}
            label={optional(LABEL.reference)}
            placeholder="Ex.: perto do mercado, portão de madeira"
            error={errors.reference?.message}
            className="sm:col-span-2"
            {...register('reference')}
          />
        </div>
      </Card>

      <Card step="03" title="Forma de envio" intro={DELIVERY_COPY.shipping}>
        {view.status === 'idle' ? (
          // `.ship-wait`: sem CEP válido (ou sem linha vendável, por defesa).
          <p className="py-1 text-sm text-pretty text-texto-secundario">
            {DELIVERY_COPY.shippingWait}
          </p>
        ) : null}
        {shippingNotice ? (
          <div ref={noQuoteRef} className="flex flex-col items-start gap-3" {...noQuoteFocus}>
            <CardAlert id={shippingIds.noQuote} focusable className="text-pretty">
              {shippingNotice}
            </CardAlert>
            <Button id={shippingIds.retry} variant="primary" size="md" onClick={retryQuote}>
              Tentar de novo
            </Button>
          </div>
        ) : null}
        {/* A recusa do Pagamento: focável (o foco chega a ela ao abrir), sem `role="alert"`. */}
        {refusal ? (
          <div className="mb-2.5" {...refusalFocus}>
            <CardAlert id={shippingIds.refusal} ref={refusalRef} focusable className="text-pretty">
              {refusal}
            </CardAlert>
          </div>
        ) : null}
        {/* Na tela e, uma vez, na região viva: o rádio marcado saiu sem ela mexer. */}
        <LoadingAnnouncer label={choiceDropped ? CHOOSE_AGAIN : ''} />
        {choiceDropped ? (
          <CardAlert tone="warning" className="mb-2.5">
            {CHOOSE_AGAIN}
          </CardAlert>
        ) : null}
        {/* `contents`: só para ver o foco das opções (`optionsFocus`), sem caixa no desenho. */}
        <div ref={optionsRef} className="contents" {...optionsFocus}>
          <ShippingOptions
            view={view}
            servico={servico}
            choose={choose}
            describedBy={
              shippingMissing ? shippingIds.error : refusal ? shippingIds.refusal : undefined
            }
            firstOptionId={shippingIds.firstOption}
            silentLoading={loadingAnnounced}
            required
            invalid={shippingMissing}
          />
        </div>
        {/* `.ship-err-wrap`: sem `role="alert"` (quem anuncia é o resumo, que recebe o foco). */}
        {shippingMissing ? (
          // Focável: sem rádios, o link do resumo traz o foco para cá.
          <div className="mt-2.5" {...choiceErrorFocus}>
            <CardAlert id={shippingIds.error} ref={choiceErrorRef} focusable>
              {CHOOSE_SHIPPING}
            </CardAlert>
          </div>
        ) : null}
      </Card>

      <div>
        <div className="flex flex-col-reverse items-stretch gap-4 sm:flex-row sm:items-center sm:justify-between">
          <Link
            href="/carrinho"
            onClick={() => quoteWaitRef.current?.(false)}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 text-sm text-texto-secundario hover:text-texto-primario hover:underline"
          >
            <Icon name="arrowLeft" />
            Voltar ao carrinho
          </Link>
          {/* Sem cotação, travado com o motivo (como o "Finalizar compra"); segue focável. O
              Enter num campo chega como clique neste botão, e o `Button` travado o cancela
              antes do `submit` do formulário: o clique responde aqui (na captura).
              Apertar o botão com o ponteiro não tira o foco do campo (`keepFocusOnPress`, no
              formulário): quem confere o campo é o envio. */}
          {/* Com o Enter num campo, o foco não está no botão: a espera é dita por aqui. */}
          <LoadingAnnouncer label={waitingQuote ? PENDING_LABEL : ''} />
          <Button
            ref={submitRef}
            type="submit"
            variant="highlight"
            size="lg"
            pending={isSubmitting || leaving || waitingQuote}
            aria-disabled={noQuote !== null}
            aria-describedby={noQuote ? shippingIds.noQuote : undefined}
            onClickCapture={noQuote ? focusNoQuote : undefined}
          >
            {DELIVERY_COPY.submit}
            <Icon name="arrowRight" />
          </Button>
        </div>
        <p className="mt-2.5 text-center text-xs text-texto-secundario sm:text-right">
          Você ainda não será cobrado nesta etapa.
        </p>
      </div>
    </form>
  )
}
