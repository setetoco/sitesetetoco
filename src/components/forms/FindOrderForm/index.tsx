'use client'

import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'

import { ErrorSummary } from '@/components/store/ErrorSummary'
import { Field } from '@/components/store/Field'
import { Button } from '@/components/ui/button'
import { sendOrderAccessEmail } from '@/lib/orders/sendOrderAccessEmail'

type FormData = {
  email: string
  orderID: string
}

const COPY = {
  title: 'Acompanhar pedido',
  intro:
    'Informe o e-mail usado na compra e o número do pedido. Vamos enviar para esse e-mail um link para ver o pedido.',
  email: 'E-mail',
  orderID: 'Número do pedido',
  emailRequired: 'Informe o seu e-mail.',
  orderIDRequired: 'Informe o número do pedido.',
  submit: 'Enviar link',
  sentTitle: 'Confira o seu e-mail',
  sent: 'Se o e-mail e o número do pedido estiverem certos, você vai receber em instantes um link para ver o pedido.',
  failure: 'Não foi possível enviar agora. Tente de novo em alguns minutos.',
} as const

const TITLE =
  'mb-4 font-display text-2xl font-semiforte leading-titulo text-texto-primario md:text-3xl'

const FIELD_ID = { email: 'find-order-email', orderID: 'find-order-id' } as const

type Props = {
  /** E-mail da conta, quando o cliente está logado. */
  initialEmail?: string
}

/**
 * "Acompanhar pedido": manda ao e-mail do pedido o link para vê-lo. A resposta de sucesso é a
 * mesma exista ou não o pedido (o servidor não diz). A recusa do servidor (limite por IP) e a
 * falha de rede aparecem na região viva, que existe desde o 1º render.
 */
export function FindOrderForm({ initialEmail }: Props) {
  const [sent, setSent] = useState(false)
  const [failure, setFailure] = useState('')
  const sentTitle = useRef<HTMLHeadingElement>(null)

  const {
    formState: { errors, isSubmitting, submitCount },
    handleSubmit,
    register,
  } = useForm<FormData>({
    defaultValues: { email: initialEmail ?? '', orderID: '' },
    mode: 'onBlur',
    reValidateMode: 'onBlur',
  })

  // A tela troca inteira: o foco vai ao título novo, que o leitor de tela lê.
  useEffect(() => {
    if (sent) sentTitle.current?.focus()
  }, [sent])

  const onSubmit = async ({ email, orderID }: FormData) => {
    setFailure('')
    try {
      const result = await sendOrderAccessEmail({ email: email.trim(), orderID: orderID.trim() })
      if (result.success) setSent(true)
      else setFailure(result.error || COPY.failure)
    } catch {
      setFailure(COPY.failure)
    }
  }

  if (sent) {
    return (
      <>
        <h1 ref={sentTitle} tabIndex={-1} className={TITLE}>
          {COPY.sentTitle}
        </h1>
        <p className="max-w-lg text-texto-secundario">{COPY.sent}</p>
      </>
    )
  }

  const summary = [
    errors.email && { fieldId: FIELD_ID.email, message: COPY.emailRequired },
    errors.orderID && { fieldId: FIELD_ID.orderID, message: COPY.orderIDRequired },
  ].filter((item) => !!item)

  return (
    <>
      <h1 className={TITLE}>{COPY.title}</h1>
      <p className="mb-8 max-w-lg text-texto-secundario">{COPY.intro}</p>
      <form noValidate className="flex max-w-lg flex-col gap-6" onSubmit={handleSubmit(onSubmit)}>
        <ErrorSummary errors={summary} focusKey={submitCount} />
        <Field
          id={FIELD_ID.email}
          label={COPY.email}
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email', {
            validate: (value) => value.trim() !== '' || COPY.emailRequired,
          })}
        />
        <Field
          id={FIELD_ID.orderID}
          label={COPY.orderID}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          error={errors.orderID?.message}
          {...register('orderID', {
            validate: (value) => value.trim() !== '' || COPY.orderIDRequired,
          })}
        />
        <p role="status" className="text-sm text-feedback-erro-texto">
          {failure}
        </p>
        <Button type="submit" variant="primary" className="self-start" pending={isSubmitting}>
          {COPY.submit}
        </Button>
      </form>
    </>
  )
}
