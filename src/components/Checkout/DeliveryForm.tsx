'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { useForm, useWatch, type FieldErrors, type Resolver } from 'react-hook-form'
import { z } from 'zod'

import { readSaved } from '@/components/Cart/useShippingQuote'
import { CEP_ERRORS } from '@/components/Shipping/messages'
import { NO_DELIVERY, UNAVAILABLE } from '@/lib/shipping/messages'
import { ShippingOptions } from '@/components/Shipping/ShippingOptions'
import { useShippingQuoteFor } from '@/components/Shipping/useShippingQuoteFor'
import { BrField, formatBrValue } from '@/components/store/BrField'
import { ErrorSummary } from '@/components/store/ErrorSummary'
import { keepFocusOnPress } from '@/components/store/keepFocusOnPress'
import { useFocusLeave } from '@/components/store/useFocusLeave'
import { Field, FieldShell, fieldControlClass } from '@/components/store/Field'
import { LoadingAnnouncer } from '@/components/store/Skeleton'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Icon } from '@/components/ui/icon'
import { Label } from '@/components/ui/label'
import { cepSchema, cpfSchema } from '@/lib/brFields'
import { BR_STATES } from '@/lib/brStates'
import type { CartLineData } from '@/lib/cart/lines'
import {
  contactSchema,
  deliverySchema,
  emailSchema,
  knownFields,
  type CheckoutContact,
  type CheckoutDelivery,
} from '@/lib/checkout/contract'
import { useAuth } from '@/providers/Auth'
import { cn } from '@/utilities/cn'

import { CardAlert } from './CardAlert'
import { CARD } from './CheckoutStepLayout'
import { DELIVERY_COPY } from './deliveryCopy'
import { useCheckoutState, type CheckoutData } from './CheckoutState'

/** O número de quem marca "Sem número" (o contrato aceita; a etiqueta sai com ele). */
const NO_NUMBER = 'S/N'

const ACCOUNT_HINT = 'É o e-mail da sua conta e não muda aqui.'

const CEP_SEARCH_URL = 'https://buscacepinter.correios.com.br/app/endereco/index.php'

const CHOOSE_SHIPPING = 'Escolha uma forma de envio.'

/** Um CEP inteiro como as pessoas o escrevem e colam: 01310100, 01310-100 ou 01.310-100. */
const CEP_SHAPE = /^\d{2}\.?\d{3}-?\d{3}$/

/** O envio válido com o endereço escondido só mostra o endereço: o aviso diz por quê. */
const CONFIRM_ADDRESS = 'Confira o endereço antes de continuar.'

/**
 * O e-mail vazio tem mensagem própria; a regra é a do contrato (`emailSchema`, a mesma
 * do servidor). Os outros campos: os esquemas do contrato e o do CPF. A UF nasce vazia no
 * `select` (texto) e só passa se for uma das 27.
 */
const schema = z.object({
  email: z.string().trim().min(1, 'Digite seu e-mail.').pipe(emailSchema),
  ...contactSchema.shape,
  cpf: cpfSchema,
  ...deliverySchema.shape,
  state: z.string().pipe(deliverySchema.shape.state),
  // A caixa "Sem número": fica no formulário (o `knownFields` a deixa fora do estado).
  noNumber: z.boolean(),
})

type Values = z.input<typeof schema>
/** Os campos com texto (com rótulo, id e erro). */
type Name = Exclude<keyof Values, 'noNumber'>

/**
 * O rótulo de cada campo: na tela (os opcionais com "(opcional)") e, no resumo de erros, na
 * frente do erro que sozinho não diz qual campo corrigir. O CEP grande tem rótulo próprio.
 */
const LABEL: Record<Exclude<Name, 'postalCode'>, string> = {
  email: 'E-mail',
  name: 'Nome completo',
  phone: 'Celular / WhatsApp',
  cpf: 'CPF',
  street: 'Rua / Avenida',
  number: 'Número',
  complement: 'Complemento',
  district: 'Bairro',
  city: 'Cidade',
  state: 'UF',
  recipient: 'Quem vai receber',
  reference: 'Ponto de referência',
}
const optional = (label: string) => `${label} (opcional)`

/** Valores vazios, na ordem dos campos na tela: a ordem do resumo de erros. */
const EMPTY: Record<Name, string> = {
  email: '',
  name: '',
  phone: '',
  cpf: '',
  postalCode: '',
  street: '',
  number: '',
  complement: '',
  district: '',
  city: '',
  state: '',
  recipient: '',
  reference: '',
}
const FIELD_ORDER = Object.keys(EMPTY) as Name[]

/** Os campos do cartão Endereço abaixo do CEP: escondidos até haver endereço. */
const ADDRESS_FIELDS: Name[] = [
  'street',
  'number',
  'complement',
  'district',
  'city',
  'state',
  'recipient',
  'reference',
]

/** O que a consulta do CEP preenche (`local` da cotação). */
type FilledName = 'street' | 'district' | 'city' | 'state'

/** A UF só se for uma das 27: a regra do contrato. */
const isUf = (uf: string) => deliverySchema.shape.state.safeParse(uf).success

/** O que o `resolver` lê a cada validação (o `context` do useForm). */
type Validation = {
  /** O CEP que a rota recusou e a mensagem dela, enquanto essa for a resposta na tela. */
  rejected: RefObject<{ cep: string; message: string } | null>
}

const validate = zodResolver(schema)

/**
 * O erro da rota ("CEP não encontrado…") é daquele CEP: o blur e o envio o
 * mantêm enquanto o campo tiver o CEP recusado. Sem isto, a validação o
 * apagava (o CEP tem 8 números válidos) e o envio passaria.
 */
const resolver: Resolver<Values, Validation, z.output<typeof schema>> = async (
  values,
  validation,
  options,
) => {
  const result = await validate(values, validation, options)
  const rejected = validation?.rejected.current
  if (!rejected || values.postalCode !== rejected.cep) return result
  return {
    values: {},
    errors: { ...result.errors, postalCode: { type: 'server', message: rejected.message } },
  }
}

/** O código do erro do Zod (o `type` do erro no react-hook-form). */
type IssueCode = z.core.$ZodIssue['code']

/**
 * Textos só do resumo de erros: longe do campo, "Obrigatório." e "Selecione."
 * não dizem qual campo corrigir (WCAG 2.4.4). Ao lado do campo fica o texto do
 * contrato (o rótulo já diz qual é). Valem para o erro de campo vazio (`type`:
 * o código do Zod).
 */
const SUMMARY_TEXT: Partial<Record<Name, { type: IssueCode; message: string }>> = {
  number: { type: 'too_small', message: 'Digite o número ou marque "Sem número".' },
  state: { type: 'invalid_value', message: 'Selecione a UF.' },
}
/** O limite de caracteres ("Use no máximo N caracteres."): no resumo, com o rótulo na frente. */
const TOO_LONG: IssueCode = 'too_big'

/** O texto do erro de um campo no resumo: o próprio do resumo, o do limite com o rótulo, ou o do campo. */
function summaryText(name: Name, error: { type?: string | number; message?: string }) {
  const own = SUMMARY_TEXT[name]
  if (own && own.type === error.type) return own.message
  const message = error.message ?? ''
  if (error.type !== TOO_LONG || name === 'postalCode') return message
  return `${LABEL[name]}: ${message.charAt(0).toLowerCase()}${message.slice(1)}`
}

/** O rádio marcado do grupo de opções de envio (achado pelo id da 1ª opção); `null` sem escolha. */
const checkedOption = (firstOptionId: string) =>
  document
    .getElementById(firstOptionId)
    ?.closest('[role="radiogroup"]')
    ?.querySelector<HTMLElement>('input:checked') ?? null

/**
 * De onde cada campo nasce ("Alterar" e F5, spec "Telas" 14): o estado do
 * checkout (o CPF só se ainda estiver em memória) e o e-mail da conta, que
 * vence. Sem CEP no estado, o do carrinho (`localStorage['frete']`, só leitura).
 */
const startValues = (data: CheckoutData, accountEmail: string | undefined): Partial<Values> => ({
  ...data.contact,
  ...data.delivery,
  email: accountEmail ?? data.email ?? undefined,
  cpf: data.cpf ?? undefined,
  postalCode: data.delivery?.postalCode ?? readSaved()?.cep,
})

/**
 * A entrada de cada cartão quando a tela fica pronta (`ck-rise`, `entrada-<n>` de
 * tokens.css): um depois do outro; o resumo da `DeliveryStep` é o 4º.
 */
const ENTRY = { '01': 'entrada-0', '02': 'entrada-1', '03': 'entrada-2' } as const

/** Cartão numerado do formulário (`.card` de checkout-entrega.html); o número é decorativo. */
function Card({
  step,
  title,
  intro,
  children,
}: {
  step: keyof typeof ENTRY
  title: string
  intro: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={cn(CARD, ENTRY[step])}>
      <h2
        id={id}
        className="flex items-center gap-3 font-display text-xl font-semiforte leading-titulo text-balance text-texto-primario"
      >
        <span
          aria-hidden
          className="grid size-7.5 shrink-0 place-items-center rounded-controle border border-borda-destaque bg-linear-135 from-superficie-elevada to-superficie-base font-texto text-xs font-forte tracking-marcador text-destaque-texto"
        >
          {step}
        </span>
        {title}
      </h2>
      <p className="mt-1.5 mb-4.5 text-sm text-pretty text-texto-secundario sm:ml-10.5">{intro}</p>
      {children}
    </section>
  )
}

/**
 * Formulário da Entrega (spec "Telas" 13; cartões Identificação e Endereço de
 * checkout-entrega.html): react-hook-form + Zod, validação no blur e no envio.
 * - Os campos nascem do estado do checkout depois da hidratação, uma vez só e
 *   só nos campos vazios (o que o cliente já digitou fica).
 * - Cliente logado: o e-mail da conta, só leitura (`readOnly`, segue focável),
 *   também quando o login chega depois.
 * - "Sem número": grava `S/N` e desliga o campo. O `disabled` vai só no input
 *   (o do react-hook-form tiraria o `S/N` do envio).
 * - Envio com erro: o resumo no topo recebe o foco (um link por erro, na ordem
 *   da tela); o erro do blur antes do 1º envio fica só no campo.
 * - Envio válido: o estado do checkout recebe só os campos do contrato (o CPF
 *   fica em memória) e a tela vai ao Pagamento.
 * - Pedido de foco do Pagamento (sem o CPF): consumido uma vez, foca o CPF.
 * - Endereço "CEP primeiro" (`cep-hero`, `addr-skel` e `cep-loc` do protótipo): o
 *   CEP válido vai à cotação do frete (`lines`: as linhas da guarda); consultando,
 *   o esqueleto; a resposta preenche rua, bairro, cidade e UF e mostra os campos,
 *   com a linha do lugar e "Trocar CEP". Esses 4 campos são do CEP: outro CEP
 *   válido no campo os esvazia já (também os do endereço salvo e os que o cliente
 *   digitou) e a resposta dele os preenche; com o mesmo CEP, a resposta só mexe no
 *   campo vazio ou no que ela mesma preencheu. Número, complemento, quem recebe e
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
 *   opção): o aviso no cartão ("Tentar de novo" com a rota fora) e o "Continuar"
 *   travado com ele. Tentando de novo, o aviso e o botão ficam (com o esqueleto) até a
 *   resposta; ela leva o foco que estava no botão ao rádio marcado ou ao 1º (nunca ao
 *   `body`; apertado com o ponteiro, o botão não recebe o foco, que fica onde estava). Sem cotação,
 *   a tentativa de envio (o Enter num campo, o "Continuar" travado) leva o foco ao
 *   aviso. CEP recusado: nada à vista no cartão (o erro está no CEP); a região
 *   viva das opções o anuncia, como anuncia as opções.
 * - Envio sem frete escolhido com um CEP válido (também consultando) nunca passa:
 *   "Escolha uma forma de envio." no cartão e no resumo, até haver escolha. O envio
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
  onShippingChange,
  onQuotingChange,
  onRestored,
  loadingAnnounced = false,
}: {
  lines: CartLineData[]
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
  const accountEmail = useAuth().user?.email ?? undefined
  const rejectedCep = useRef<{ cep: string; message: string } | null>(null)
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
    formState: { errors, submitCount, isSubmitting },
  } = useForm<Values, Validation, z.output<typeof schema>>({
    resolver,
    context: { rejected: rejectedCep },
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
  const filled = useRef<{ cep: string | null; values: Partial<Record<FilledName, string>> }>({
    cep: null,
    values: {},
  })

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
  const { view, canQuote, servico, choose, retry } = useShippingQuoteFor(cep, lines)

  /** O CEP com que a tela abriu (o do estado ou o do carrinho; vazio sem nenhum). */
  const openingCep = useRef('')
  // Valores iniciais: depois de ler o `sessionStorage` (`hydrated`), uma vez só.
  const started = useRef(false)
  useEffect(() => {
    if (!hydrated || started.current) return
    started.current = true
    const start = startValues(checkout, accountEmail)
    for (const name of FIELD_ORDER) {
      const value = start[name]
      if (value && !getValues(name)) setValue(name, value)
    }
    if (getValues('number') === NO_NUMBER) setValue('noNumber', true)
    // O endereço salvo é do CEP salvo.
    filled.current.cep = checkout.delivery?.postalCode ?? null
    openingCep.current = getValues('postalCode')
    // O serviço do estado, senão o do carrinho: o hook só o marca se vier na cotação.
    const service = checkout.shipping?.service ?? readSaved()?.servico
    if (service) choose(service)
  }, [hydrated, checkout, accountEmail, getValues, setValue, choose])

  // O e-mail da conta, quando o login chegar (pode ser depois da 1ª renderização).
  useEffect(() => {
    if (!accountEmail) return
    setValue('email', accountEmail)
    clearErrors('email')
  }, [accountEmail, setValue, clearErrors])

  // O pedido do Pagamento vale uma vez: o `takeFocusRequest` o consome (a 2ª rodada do
  // StrictMode não acha mais nada). O CEP que o servidor recusou ao pagar recebe a mensagem
  // dele e o foco (o CEP grande já está à vista: `paymentRefused`), por `setError` de tipo
  // próprio, que a resposta da cotação não apaga (o blur e o envio, sim).
  useEffect(() => {
    if (!hydrated) return
    const request = takeFocusRequest()
    if (request === 'cpf') setFocus('cpf')
    else if (request) {
      setError('postalCode', { type: 'payment', message: request.message })
      document.getElementById(`${uid}postalCode`)?.focus()
    }
  }, [hydrated, takeFocusRequest, setFocus, setError, uid])

  // O CEP válido que chega ao campo tira o erro de formato ou de campo vazio do envio anterior
  // (o formulário só confere de novo no blur, e a cotação deste CEP já está na tela). O da
  // rota e o do Pagamento têm dono: a resposta da cotação e o blur.
  useEffect(() => {
    if (cep === null) return
    const type = getFieldState('postalCode').error?.type
    if (type && type !== 'server' && type !== 'payment') clearErrors('postalCode')
  }, [cep, getFieldState, clearErrors])

  /** A rota respondeu por este CEP com endereço (ou sem) para preencher à mão. */
  const answered =
    view.status === 'ready' || (view.status === 'error' && view.erro === 'indisponivel')
  const serverError = view.status === 'error' ? CEP_ERRORS[view.erro] : undefined
  /** O endereço da resposta na tela (`null` sem resposta ou sem ViaCEP). */
  const local = view.status === 'ready' ? view.body.local : null

  // O erro da rota é da resposta na tela: cada resposta com ele marca o campo, a seguinte sem
  // ele o tira. Por `setError`, que não move o foco (o padrão do carrinho).
  useEffect(() => {
    rejectedCep.current =
      view.status === 'error' && serverError ? { cep: view.cep, message: serverError } : null
    if (serverError) setError('postalCode', { type: 'server', message: serverError })
    else if (getFieldState('postalCode').error?.type === 'server') clearErrors('postalCode')
  }, [view, serverError, setError, clearErrors, getFieldState])

  /**
   * Rua, bairro, cidade e UF são do CEP (`filled`):
   * - outro CEP válido: os 4 saem já, no `loading`, sem esperar a resposta (ela pode não vir,
   *   e o envio gravaria o endereço antigo com o CEP novo), e passam a ser do CEP novo; a
   *   resposta dele os preenche (vazio onde ela não traz);
   * - o mesmo CEP (recotação, "Tentar de novo", o CEP salvo ao abrir): a resposta só mexe no
   *   campo vazio ou no que a consulta escreveu e o cliente não mudou. O que veio do estado ou
   *   o cliente digitou para este CEP (também durante a consulta dele) nunca é trocado.
   * Antes da pintura e antes do efeito do foco: os campos aparecem já preenchidos e o foco
   * acha o 1º vazio de verdade.
   */
  useLayoutEffect(() => {
    // CEP incompleto: nada muda.
    if (view.status === 'idle') return
    const sameCep = filled.current.cep === view.cep
    // O mesmo CEP sem endereço novo (consultando, ViaCEP ou frete fora): nada muda.
    if (!local && sameCep) return
    const next: Record<FilledName, string> = {
      street: local?.rua ?? '',
      district: local?.bairro ?? '',
      city: local?.cidade ?? '',
      state: local && isUf(local.uf) ? local.uf : '',
    }
    for (const name of Object.keys(next) as FilledName[]) {
      const current = getValues(name)
      if (sameCep && current !== '' && current !== filled.current.values[name]) continue
      filled.current.values[name] = next[name]
      if (current !== next[name]) {
        setValue(name, next[name], { shouldValidate: !!getFieldState(name).error })
      }
    }
    filled.current.cep = view.cep
  }, [view, local, getValues, setValue, getFieldState])

  /** Os campos do endereço à vista: pela resposta, pelo endereço salvo ou pelo envio. */
  const [revealed, setRevealed] = useState(false)
  /** O último envio era válido e só mostrou o endereço escondido: o aviso de conferir, até o próximo envio. */
  const [confirming, setConfirming] = useState(false)
  /** "Trocar CEP" com este CEP no campo: a resposta dele só revela de novo depois de o CEP mudar. */
  const [changing, setChanging] = useState<{ cep: string | null } | null>(null)
  /** O endereço salvo ("Alterar", F5) é lido uma vez, depois do `hydrated`. */
  const [savedRead, setSavedRead] = useState(false)
  if (hydrated && !savedRead) {
    setSavedRead(true)
    if (checkout.delivery) setRevealed(true)
  }
  if (changing && changing.cep !== cep) setChanging(null)
  if (!revealed && !changing && answered) setRevealed(true)
  /**
   * O cliente está corrigindo o CEP: desde a recusa da rota até a próxima resposta que não
   * o recuse (`answered`). O erro sumir ou o CEP ficar incompleto no meio da correção não o
   * encerra.
   */
  const [fixingCep, setFixingCep] = useState(false)
  if (serverError && !fixingCep) setFixingCep(true)
  if (answered && fixingCep) setFixingCep(false)
  /**
   * O Pagamento recusou o CEP (pedido de foco com a mensagem do servidor): o CEP grande à
   * vista desde a montagem, até a resposta de outro CEP. Lido sem consumir o pedido (quem
   * o consome é o efeito do foco).
   */
  const [paymentRefused, setPaymentRefused] = useState(() => {
    const request = peekFocusRequest()
    return request !== null && request !== 'cpf'
  })
  if (paymentRefused && answered && view.cep !== checkout.delivery?.postalCode) {
    setPaymentRefused(false)
  }

  /**
   * Sem linha vendável a rota não é chamada (a guarda da 13D já leva ao carrinho): o endereço
   * e o CEP à vista, por defesa. Uma vez à vista assim, ficam (a cotação passar a ser possível
   * não os esconde: o foco pode estar neles) até a resposta do CEP, que troca a tela como sempre.
   */
  const [unquoted, setUnquoted] = useState(false)
  if (!canQuote && !unquoted) setUnquoted(true)
  if (unquoted && canQuote && answered) setUnquoted(false)
  const addressShown = unquoted || revealed
  /**
   * O CEP grande: até haver endereço, sem cotação possível, com o CEP em correção ou
   * recusado no Pagamento.
   */
  const heroShown = !revealed || unquoted || fixingCep || paymentRefused
  const isShown = (name: Name) =>
    name === 'postalCode' ? heroShown : ADDRESS_FIELDS.includes(name) ? addressShown : true

  /** O pedido de foco para quando a tela trocar: o CEP ("Trocar CEP") ou o endereço (envio). */
  const focusNext = useRef<'cep' | 'address' | null>(null)
  const heroRef = useRef<HTMLDivElement>(null)
  const placeRef = useRef<HTMLDivElement>(null)
  // Antes da pintura (o navegador ainda não tirou o foco do campo escondido): o foco nunca cai no `body`.
  useLayoutEffect(() => {
    const wanted = focusNext.current
    if (heroShown) {
      // A linha do lugar saiu da tela com o foco em "Trocar CEP" (a recotação do mesmo CEP
      // foi recusada): o foco vai ao CEP, que voltou com o erro. Fora dela, fica onde está.
      const fromPlace = placeRef.current?.contains(document.activeElement) ?? false
      if (wanted !== 'cep' && !fromPlace) return
      focusNext.current = null
      // Direto no input: o `setFocus` do react-hook-form espera um `setTimeout`, e até lá o
      // foco cairia no `body` (o botão em foco acabou de sair da tela).
      const input = document.getElementById(`${uid}postalCode`) as HTMLInputElement | null
      input?.focus()
      // "Trocar CEP": o texto selecionado, para digitar por cima.
      if (wanted === 'cep') input?.select()
      return
    }
    // O CEP grande saiu da tela com o foco nele: vai ao 1º campo vazio do endereço (o Número
    // depois da consulta, a Rua à mão); fora dele, o foco fica onde está (WCAG 3.2.2).
    if (wanted !== 'address' && !heroRef.current?.contains(document.activeElement)) return
    focusNext.current = null
    const empty = (['street', 'number', 'district', 'city', 'state'] as const).find(
      (name) => !getValues(name),
    )
    const target = empty ?? 'number'
    // Com "Sem número" o campo fica desligado: o foco vai à caixa.
    const id = target === 'number' && getValues('noNumber') ? noNumberId : `${uid}${target}`
    document.getElementById(id)?.focus()
  }, [heroShown, getValues, uid, noNumberId])

  const changeCep = () => {
    focusNext.current = 'cep'
    setChanging({ cep })
    setRevealed(false)
    setConfirming(false)
  }
  /**
   * Depois de "Trocar CEP", o mesmo CEP de novo no campo (colado por cima, ou o preenchimento
   * do navegador): o valor não muda, então o `cep` também não, e só o evento `input` avisa. O
   * endereço volta, e o foco vai a ele (o CEP grande sai da tela). Só o CEP inteiro, num dos
   * jeitos de escrevê-lo (`CEP_SHAPE`): a tecla que a máscara recusa (uma letra depois do
   * CEP) também dispara o `input` e não conta. Sair do campo sem mexer nele não o traz: aí
   * quem mostra o endereço é o envio.
   */
  const confirmSameCep = (event: FormEvent<HTMLElement>) => {
    if (!changing?.cep || !(event.target instanceof HTMLInputElement)) return
    const typed = event.target.value.trim()
    if (CEP_SHAPE.test(typed) && typed.replace(/\D/g, '') === changing.cep) setChanging(null)
  }

  const noNumber = useWatch({ control, name: 'noNumber' })
  const toggleNoNumber = (checked: boolean) => {
    // A caixa desliga o Número. Com o ponteiro o foco não vem à caixa (`keepFocusOnPress`; no
    // Safari, nunca veio): se ele está no Número, vem agora, em vez de cair no `body`.
    if (checked && document.activeElement?.id === idOf('number')) {
      document.getElementById(noNumberId)?.focus()
    }
    setValue('noNumber', checked)
    setValue('number', checked ? NO_NUMBER : '', { shouldDirty: true })
    clearErrors('number')
  }

  /** A opção marcada na tela (a da última cotação). */
  const chosen =
    view.status === 'ready'
      ? view.body.opcoes.find((option) => option.servico === servico)
      : undefined
  /** Sem cotação para escolher: o aviso do cartão, que também trava o "Continuar". */
  const noQuote =
    view.status === 'error' && view.erro === 'indisponivel'
      ? UNAVAILABLE
      : view.status === 'ready' && view.body.opcoes.length === 0
        ? NO_DELIVERY
        : null
  /**
   * O último envio foi feito com um CEP válido, que a rota não recusou, e sem opção marcada
   * (consultando também). O envio com escolha, sem CEP ou com o CEP recusado não cobra a
   * escolha depois: trocar o CEP não traz o erro
   * de volta, e o CEP digitado depois do envio espera o próximo.
   */
  const [choiceAsked, setChoiceAsked] = useState(false)
  if (choiceAsked && chosen) setChoiceAsked(false)
  /**
   * O erro da escolha: desde esse envio até haver escolha, com um CEP válido que a rota não
   * recusou. Sem cotação, quem fala é o aviso do cartão.
   */
  const shippingMissing = choiceAsked && !chosen && cep !== null && !noQuote && !serverError
  /** Há rádios na tela (a cotação respondeu com opções). */
  const hasOptions = view.status === 'ready' && view.body.opcoes.length > 0
  const shippingIds = useMemo(
    () => ({
      firstOption: `${uid}shipping`,
      error: `${uid}shippingError`,
      noQuote: `${uid}shippingNoQuote`,
      retry: `${uid}shippingRetry`,
    }),
    [uid],
  )

  /**
   * "Tentar de novo" em andamento (o CEP dele): até a resposta, o aviso e o botão ficam na
   * tela, e o foco fica no botão. O botão não gira: quem diz a espera é o esqueleto das
   * opções (um indicador por bloco). Outro CEP no meio encerra.
   */
  const [retrying, setRetrying] = useState<string | null>(null)
  const retryPending = retrying !== null && view.status === 'loading' && view.cep === retrying
  if (retrying !== null && !retryPending) setRetrying(null)
  /** O aviso do cartão: sem cotação, ou tentando de novo. */
  const shippingNotice = noQuote ?? (retryPending ? UNAVAILABLE : null)
  /** O pedido de foco do "Tentar de novo": vale só para a resposta dele. */
  const retryFocus = useRef(false)
  const retryQuote = () => {
    // Consultando, o botão segue na tela: outro clique não cota de novo.
    if (view.status !== 'error') return
    retryFocus.current = true
    setRetrying(view.cep)
    retry()
  }
  // A resposta do "Tentar de novo" pode tirar da tela o botão em foco. Antes da pintura: o
  // foco nunca cai no `body`.
  useLayoutEffect(() => {
    if (!retryFocus.current || retryPending) return
    retryFocus.current = false
    // O foco tem dono: o botão que ficou (a rota fora de novo) ou o controle aonde o cliente
    // foi enquanto consultava (WCAG 3.2.2).
    const active = document.activeElement
    if (active && active !== document.body) return
    // O rádio marcado ou o 1º; sem opções, o que sobrou: o botão, o aviso ou o CEP recusado.
    const target =
      checkedOption(shippingIds.firstOption) ??
      document.getElementById(shippingIds.firstOption) ??
      document.getElementById(shippingIds.retry) ??
      document.getElementById(shippingIds.noQuote) ??
      document.getElementById(`${uid}postalCode`)
    target?.focus()
  }, [retryPending, shippingIds, uid])

  // O resumo do pedido acompanha a opção marcada: nome e preço (a recotação pode mudar o
  // preço) ou `null`. Só quando muda: o `ref` guarda o último enviado.
  const chosenName = chosen ? `${chosen.transportadora} ${chosen.nome}` : null
  const chosenCents = chosen?.precoCentavos ?? 0
  const reported = useRef<string | null>(null)
  useEffect(() => {
    if (!onShippingChange) return
    const key = chosenName === null ? null : `${chosenName}|${chosenCents}`
    if (reported.current === key) return
    reported.current = key
    onShippingChange(chosenName === null ? null : { name: chosenName, cents: chosenCents })
  }, [chosenName, chosenCents, onShippingChange])

  // Depois do efeito acima: o frete restaurado e este aviso saem na mesma rodada. Espera os
  // valores iniciais e, com o CEP da abertura ainda no campo e válido (lido dele: o `cep`
  // deste desenho ainda pode ser o de antes deles), a 1ª resposta da cotação. Outro CEP no
  // campo antes dela: o que estava salvo não volta mais, e a espera já é ação do cliente.
  const restoredSent = useRef(false)
  useEffect(() => {
    if (!onRestored || restoredSent.current || !started.current) return
    const typed = getValues('postalCode')
    const quoting = canQuote && typed === openingCep.current && cepSchema.safeParse(typed).success
    if (quoting && (view.status === 'idle' || view.status === 'loading')) return
    restoredSent.current = true
    onRestored()
  }, [hydrated, view, canQuote, getValues, onRestored])

  // A cotação rodando, para o resumo. Na mesma rodada do `onShippingChange`: o frete que sai
  // da tela com o CEP novo e este aviso chegam juntos (o Total sem frete não é anunciado).
  const quoteRunning = view.status === 'loading'
  useEffect(() => {
    onQuotingChange?.(quoteRunning)
  }, [quoteRunning, onQuotingChange])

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

  /** Pedido de envio já aceito: o botão fica "Enviando…" até a troca de tela. */
  const [leaving, setLeaving] = useState(false)

  // Envio com o endereço escondido nunca passa: o cliente vê o endereço antes de seguir. Sem
  // opção marcada também não (o cartão e o resumo dizem por quê).
  const onValid = (values: z.output<typeof schema>) => {
    if (!addressShown) {
      focusNext.current = 'address'
      setRevealed(true)
      setConfirming(true)
      return
    }
    if (!chosen) return
    setLeaving(true)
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

  const place = local
    ? `${local.bairro ? `${local.bairro}, ` : ''}${local.cidade} — ${local.uf}`
    : null
  const hintId = `${uid}cepHint`

  return (
    <form
      noValidate
      onMouseDownCapture={keepFocusOnPress}
      onSubmit={(event) => {
        if (noQuote) {
          event.preventDefault()
          focusNoQuote()
          return
        }
        setChoiceAsked(!chosen && cep !== null && !serverError)
        setConfirming(false)
        // dentro do evento: o `onValid` grava o pedido de foco (um `ref`)
        return handleSubmit(onValid, onInvalid)(event)
      }}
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
            readOnly={!!accountEmail}
            hint={accountEmail ? ACCOUNT_HINT : undefined}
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
          />
          <BrField
            control={control}
            name="cpf"
            kind="cpf"
            id={idOf('cpf')}
            label={LABEL.cpf}
            hint={DELIVERY_COPY.cpfHint}
            placeholder="000.000.000-00"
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
            onClick={changeCep}
            // 44 px por cima da borda da linha (`-my-px`): a linha fica com os 44 px do campo.
            className="-my-px ml-auto shrink-0 px-3 text-sm font-medio text-destaque-texto no-underline hover:text-acao-primaria-hover hover:underline"
          >
            Trocar CEP
          </Button>
        </div>

        {/* Na tela e, uma vez, na região viva: o foco vai a um campo do endereço, que sozinho
            não diz por que o envio parou. */}
        {addressShown && confirming ? (
          <>
            <LoadingAnnouncer label={CONFIRM_ADDRESS} />
            <CardAlert tone="warning" className="mb-3.5">
              {CONFIRM_ADDRESS}
            </CardAlert>
          </>
        ) : null}

        <div hidden={!addressShown} className="grid gap-3.5 sm:grid-cols-2">
          <Field
            id={idOf('street')}
            label={LABEL.street}
            autoComplete="address-line1"
            error={errors.street?.message}
            className="sm:col-span-2"
            {...register('street')}
          />
          <div className="grid grid-cols-[minmax(0,8.125rem)_minmax(0,1fr)] gap-3.5 sm:col-span-2">
            <div className="flex flex-col gap-1">
              <Field
                id={idOf('number')}
                label={LABEL.number}
                error={errors.number?.message}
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
            {...register('district')}
          />
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,5.625rem)] gap-3.5">
            <Field
              id={idOf('city')}
              label={LABEL.city}
              autoComplete="address-level2"
              error={errors.city?.message}
              {...register('city')}
            />
            <FieldShell id={idOf('state')} label={LABEL.state} error={errors.state?.message}>
              {(a11y) => (
                <div className="relative">
                  <select
                    {...register('state')}
                    {...a11y}
                    autoComplete="address-level1"
                    className={cn(
                      fieldControlClass,
                      'min-h-11 w-full appearance-none border pr-8 text-base',
                    )}
                  >
                    {/* Vazia na tela ("Selecione" não cabe nos 90 px do campo: 73,5 px de texto
                        em 44 px); o nome é para o leitor de tela, que sem ele diz "em branco". */}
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
          <div className="flex flex-col items-start gap-3">
            <CardAlert id={shippingIds.noQuote} focusable className="text-pretty">
              {shippingNotice}
            </CardAlert>
            {view.status === 'error' || retryPending ? (
              <Button id={shippingIds.retry} variant="primary" size="md" onClick={retryQuote}>
                Tentar de novo
              </Button>
            ) : null}
          </div>
        ) : null}
        <ShippingOptions
          view={view}
          servico={servico}
          choose={choose}
          describedBy={shippingMissing ? shippingIds.error : undefined}
          firstOptionId={shippingIds.firstOption}
          silentLoading={loadingAnnounced}
        />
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
          <Button
            ref={submitRef}
            type="submit"
            variant="highlight"
            size="lg"
            pending={isSubmitting || leaving}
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
