'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'

import { readSaved } from '@/components/Cart/useShippingQuote'
import { BrField } from '@/components/store/BrField'
import { ErrorSummary } from '@/components/store/ErrorSummary'
import { Field, FieldShell, fieldControlClass } from '@/components/store/Field'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Icon } from '@/components/ui/icon'
import { Label } from '@/components/ui/label'
import { cpfSchema } from '@/lib/brFields'
import { BR_STATES } from '@/lib/brStates'
import {
  contactSchema,
  deliverySchema,
  knownFields,
  type CheckoutContact,
  type CheckoutDelivery,
} from '@/lib/checkout/contract'
import { useAuth } from '@/providers/Auth'
import { cn } from '@/utilities/cn'

import { useCheckoutState, type CheckoutData } from './CheckoutState'

/** O número de quem marca "Sem número" (o contrato aceita; a etiqueta sai com ele). */
const NO_NUMBER = 'S/N'

const ACCOUNT_HINT = 'É o e-mail da sua conta.'

const CEP_SEARCH_URL = 'https://buscacepinter.correios.com.br/app/endereco/index.php'

/**
 * A regra do e-mail é da tela (o servidor confere de novo no `initiatePayment`).
 * Os outros campos: os esquemas do contrato e o do CPF. A UF nasce vazia no
 * `select` (texto) e só passa se for uma das 27.
 */
const schema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Digite seu e-mail.')
    .pipe(z.email('Digite um e-mail válido, como nome@exemplo.com.')),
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

/**
 * Textos só do resumo de erros: longe do campo, "Obrigatório." e "Selecione."
 * não dizem qual campo corrigir (WCAG 2.4.4). Ao lado do campo fica o texto do
 * contrato (o rótulo já diz qual é). Valem para o erro de campo vazio (`type`:
 * o código do Zod); outro erro do campo (ex.: o limite de caracteres) segue o
 * texto do contrato.
 */
const SUMMARY_TEXT: Partial<Record<Name, { type: string; message: string }>> = {
  number: { type: 'too_small', message: 'Digite o número ou marque "Sem número".' },
  state: { type: 'invalid_value', message: 'Selecione a UF.' },
}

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

/** Cartão numerado do formulário (`.card` de checkout-entrega.html); o número é decorativo. */
function Card({
  step,
  title,
  intro,
  children,
}: {
  step: string
  title: string
  intro: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <section
      aria-labelledby={id}
      className="rounded-cartao border border-borda-padrao bg-superficie-cartao p-5 shadow-cartao sm:p-6.5"
    >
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
 */
export function DeliveryForm() {
  const uid = useId()
  const idOf = (name: Name) => `${uid}${name}`
  const router = useRouter()
  const checkout = useCheckoutState()
  const { hydrated, save, takeFocusRequest } = checkout
  const accountEmail = useAuth().user?.email ?? undefined
  const {
    control,
    register,
    handleSubmit,
    getValues,
    setValue,
    setFocus,
    clearErrors,
    formState: { errors, submitCount, isSubmitting, isSubmitSuccessful },
  } = useForm<Values, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { ...EMPTY, noNumber: false },
    mode: 'onBlur',
    reValidateMode: 'onBlur',
    // o foco vai ao resumo de erros, não ao 1º campo
    shouldFocusError: false,
  })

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
  }, [hydrated, checkout, accountEmail, getValues, setValue])

  // O e-mail da conta, quando o login chegar (pode ser depois da 1ª renderização).
  useEffect(() => {
    if (!accountEmail) return
    setValue('email', accountEmail)
    clearErrors('email')
  }, [accountEmail, setValue, clearErrors])

  // O pedido do Pagamento vale uma vez: o `ref` segura a 2ª rodada do StrictMode.
  const focusTaken = useRef(false)
  useEffect(() => {
    if (!hydrated || focusTaken.current) return
    focusTaken.current = true
    if (takeFocusRequest() === 'cpf') setFocus('cpf')
  }, [hydrated, takeFocusRequest, setFocus])

  const noNumber = useWatch({ control, name: 'noNumber' })
  const toggleNoNumber = (checked: boolean) => {
    setValue('noNumber', checked)
    setValue('number', checked ? NO_NUMBER : '', { shouldDirty: true })
    clearErrors('number')
  }

  // Antes do 1º envio, o erro do blur fica só no campo.
  const summaryErrors =
    submitCount === 0
      ? []
      : FIELD_ORDER.flatMap((name) => {
          const error = errors[name]
          if (!error?.message) return []
          const own = SUMMARY_TEXT[name]
          const message = own?.type === error.type ? own.message : error.message
          return [{ fieldId: idOf(name), message }]
        })

  const onValid = (values: z.output<typeof schema>) => {
    save({
      email: values.email,
      contact: knownFields(contactSchema, values) as CheckoutContact,
      cpf: values.cpf,
      delivery: knownFields(deliverySchema, values) as CheckoutDelivery,
    })
    router.push('/checkout/pagamento')
  }

  return (
    <form noValidate onSubmit={handleSubmit(onValid)} className="flex flex-col gap-4.5">
      <ErrorSummary errors={summaryErrors} focusKey={submitCount} />

      <Card
        step="01"
        title="Identificação"
        intro="Usamos o e-mail para confirmar a compra e acompanhar o pedido."
      >
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field
            id={idOf('email')}
            label="E-mail"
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
            label="Nome completo"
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
            label="Celular / WhatsApp"
            hint="Para a transportadora falar com você, se precisar."
            placeholder="(11) 99999-9999"
          />
          <BrField
            control={control}
            name="cpf"
            kind="cpf"
            id={idOf('cpf')}
            label="CPF"
            hint="Obrigatório para emissão da nota fiscal."
            placeholder="000.000.000-00"
          />
        </div>
      </Card>

      <Card
        step="02"
        title="Endereço de entrega"
        intro="Informe onde o pedido deve chegar. Nada é cobrado nesta etapa."
      >
        {/* `.cep-hero`: o CEP no topo, maior e com o espaçamento de código. */}
        <div className="mb-4.5 flex max-w-80 flex-col gap-1 [&_input]:min-h-13 [&_input]:text-lg [&_input]:font-semiforte [&_input]:tracking-codigo">
          <BrField
            control={control}
            name="postalCode"
            kind="cep"
            id={idOf('postalCode')}
            label={
              <>
                <Icon name="mapPin" className="text-destaque-texto" />
                Comece pelo CEP
              </>
            }
            placeholder="00000-000"
          />
          <a
            href={CEP_SEARCH_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center self-start text-sm text-destaque-texto underline underline-offset-4 hover:text-texto-primario"
          >
            Não sei meu CEP <span className="sr-only">(abre em nova aba)</span>
          </a>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field
            id={idOf('street')}
            label="Rua / Avenida"
            autoComplete="address-line1"
            error={errors.street?.message}
            className="sm:col-span-2"
            {...register('street')}
          />
          <div className="grid grid-cols-[minmax(0,8.125rem)_minmax(0,1fr)] gap-3.5 sm:col-span-2">
            <div className="flex flex-col gap-1">
              <Field
                id={idOf('number')}
                label="Número"
                error={errors.number?.message}
                {...register('number')}
                disabled={noNumber}
              />
              <div className="flex min-h-11 items-center gap-2">
                <Checkbox
                  id={`${uid}noNumber`}
                  checked={noNumber}
                  onCheckedChange={(checked) => toggleNoNumber(checked === true)}
                />
                <Label htmlFor={`${uid}noNumber`} className="text-texto-secundario">
                  Sem número
                </Label>
              </div>
            </div>
            <Field
              id={idOf('complement')}
              label="Complemento (opcional)"
              autoComplete="address-line2"
              placeholder="Apto, bloco, casa…"
              error={errors.complement?.message}
              {...register('complement')}
            />
          </div>
          <Field
            id={idOf('district')}
            label="Bairro"
            autoComplete="address-level3"
            error={errors.district?.message}
            {...register('district')}
          />
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,5.625rem)] gap-3.5">
            <Field
              id={idOf('city')}
              label="Cidade"
              autoComplete="address-level2"
              error={errors.city?.message}
              {...register('city')}
            />
            <FieldShell id={idOf('state')} label="UF" error={errors.state?.message}>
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
                    <option value="" />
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
            label="Quem vai receber (opcional)"
            autoComplete="off"
            autoCapitalize="words"
            placeholder="Se for presente ou entrega para outra pessoa"
            error={errors.recipient?.message}
            className="sm:col-span-2"
            {...register('recipient')}
          />
          <Field
            id={idOf('reference')}
            label="Ponto de referência (opcional)"
            placeholder="Ex.: perto do mercado, portão de madeira"
            error={errors.reference?.message}
            className="sm:col-span-2"
            {...register('reference')}
          />
        </div>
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
          <Button
            type="submit"
            variant="highlight"
            size="lg"
            pending={isSubmitting || isSubmitSuccessful}
          >
            Continuar para o pagamento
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
