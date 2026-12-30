'use client'

import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'

import { ErrorSummary } from '@/components/store/ErrorSummary'
import { Field } from '@/components/store/Field'
import { TurnstileSlot } from '@/components/Turnstile/TurnstileSlot'
import { useHumanToken } from '@/components/Turnstile/useHumanToken'
import { Button } from '@/components/ui/button'
import { EMAIL_MAX } from '@/lib/emailRule'

import { postAccount } from './accountApi'
import {
  AccountLinkTo,
  type AccountLink,
  AccountStatus,
  AccountTitle,
  type TitleLevel,
} from './parts'
import { TURNSTILE_ACTIONS } from '@/lib/turnstilePublic'

/** Textos para a cliente (aprovados pelo dono: D-0052). */
export const FORGOT_COPY = {
  title: 'Esqueci minha senha',
  intro: 'Informe o e-mail da sua conta. Vamos enviar um link para você criar uma nova senha.',
  email: 'E-mail',
  emailRequired: 'Informe o seu e-mail.',
  submit: 'Enviar link',
  sentTitle: 'Confira o seu e-mail',
  sent: (email: string) =>
    `Se ${email} tiver conta na loja, enviamos um link para criar uma nova senha. Ele é válido por 1 hora. Se você pedir mais de uma vez, só o último link vale.`,
  back: 'Voltar para o login',
} as const

type Props = {
  titleAs: TitleLevel
  links: { signIn: AccountLink }
  idPrefix?: string
  /** O e-mail com que o campo abre: o já digitado noutra vista do bloco da conta. */
  startEmail?: string
  /** O link foi pedido para este e-mail (o bloco da conta o leva às outras vistas). */
  onSent?: (email: string) => void
}

/**
 * "Esqueci a senha": `POST /api/users/forgot-password` (o endpoint da loja, que responde igual com
 * ou sem conta). A tela diz o mesmo nos dois casos.
 */
export function ForgotPasswordForm({
  titleAs,
  links,
  idPrefix = 'esqueci',
  startEmail = '',
  onSent,
}: Props) {
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [failure, setFailure] = useState('')
  const { humanToken, container, interactive } = useHumanToken(TURNSTILE_ACTIONS.forgot)
  const sentTitle = useRef<HTMLHeadingElement>(null)
  const emailID = `${idPrefix}-email`

  useEffect(() => {
    if (sentTo) sentTitle.current?.focus()
  }, [sentTo])

  const {
    formState: { errors, isSubmitting, submitCount },
    handleSubmit,
    register,
  } = useForm<{ email: string }>({
    defaultValues: { email: startEmail },
    mode: 'onBlur',
    reValidateMode: 'onBlur',
  })

  const onSubmit = async ({ email }: { email: string }) => {
    setFailure('')
    // O anti-robô antes de mandar (decisão 7 da parte 6): sem token, o motivo e nada enviado.
    const human = await humanToken()
    if (human.token === null) return setFailure(human.message ?? '')
    // As recusas do endpoint: o e-mail vazio (400) e o anti-robô (403, com o texto dele).
    const outcome = await postAccount(
      '/api/users/forgot-password',
      { email: email.trim(), turnstileToken: human.token },
      { refused: FORGOT_COPY.emailRequired },
    )
    if (!outcome.ok) return setFailure(outcome.message)
    setSentTo(email.trim())
    onSent?.(email.trim())
  }

  if (sentTo)
    return (
      <div className="flex flex-col gap-6">
        <AccountTitle as={titleAs} ref={sentTitle}>
          {FORGOT_COPY.sentTitle}
        </AccountTitle>
        <p className="max-w-lg wrap-anywhere text-texto-secundario">{FORGOT_COPY.sent(sentTo)}</p>
        <AccountLinkTo to={links.signIn}>{FORGOT_COPY.back}</AccountLinkTo>
      </div>
    )

  const summary = errors.email ? [{ fieldId: emailID, message: errors.email.message ?? '' }] : []

  return (
    <div className="flex flex-col gap-6">
      <AccountTitle as={titleAs}>{FORGOT_COPY.title}</AccountTitle>
      <p className="max-w-lg text-texto-secundario">{FORGOT_COPY.intro}</p>
      <form noValidate className="flex flex-col gap-6" onSubmit={handleSubmit(onSubmit)}>
        <ErrorSummary errors={submitCount > 0 ? summary : []} focusKey={submitCount} />
        <Field
          aria-required
          id={emailID}
          label={FORGOT_COPY.email}
          type="email"
          autoComplete="email"
          maxLength={EMAIL_MAX}
          error={errors.email?.message}
          {...register('email', {
            validate: (value) => value.trim() !== '' || FORGOT_COPY.emailRequired,
          })}
        />
        <AccountStatus message={failure} pending={isSubmitting} />
        {/* O desafio do anti-robô, só se a Cloudflare pedir interação. */}
        <TurnstileSlot container={container} interactive={interactive} />
        <Button
          type="submit"
          variant="primary"
          size="md"
          className="self-start"
          pending={isSubmitting}
        >
          {FORGOT_COPY.submit}
        </Button>
      </form>
      <AccountLinkTo to={links.signIn}>{FORGOT_COPY.back}</AccountLinkTo>
    </div>
  )
}
