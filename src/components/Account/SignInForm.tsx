'use client'

import { useState } from 'react'
import { useForm } from 'react-hook-form'

import { noteGuestCart } from '@/components/Cart/useJoinGuestCart'
import { ErrorSummary } from '@/components/store/ErrorSummary'
import { Field } from '@/components/store/Field'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/providers/Auth'

import {
  AccountLinkTo,
  type AccountLink,
  AccountStatus,
  AccountTitle,
  type TitleLevel,
} from './parts'
import { useFinishSignIn } from './useFinishSignIn'
import { useLeaving } from './useLeaving'

/** Textos para a cliente (aprovados pelo dono: D-0052). */
export const SIGN_IN_COPY = {
  title: 'Entrar',
  email: 'E-mail',
  password: 'Senha',
  emailRequired: 'Informe o seu e-mail.',
  passwordRequired: 'Informe a sua senha.',
  submit: 'Entrar',
  forgot: 'Esqueci minha senha',
  noAccount: 'Ainda não tem conta?',
  signUp: 'Criar conta',
  unconfirmed:
    'Criou a conta e não confirmou o e-mail? Faça o cadastro de novo com o mesmo e-mail e enviaremos um novo código.',
} as const

type Values = { email: string; password: string }

type Props = {
  /** Para onde a página vai depois de entrar (já conferido: só caminho da própria loja). */
  redirect: string
  titleAs: TitleLevel
  links: { signUp: AccountLink; forgot: AccountLink }
  /** Prefixo dos ids dos campos (duas telas da conta na mesma página não repetem ids). */
  idPrefix?: string
  /** O e-mail com que o campo abre: o já digitado noutra vista do bloco da conta. */
  startEmail?: string
}

/**
 * Entrar na conta. A recusa é a mesma para e-mail sem conta, senha errada e conta por confirmar
 * (o servidor não diz qual; `LOGIN_REFUSED`). Entrou: a junção do carrinho e a página inteira em
 * `redirect` (`useFinishSignIn`).
 */
export function SignInForm({
  redirect,
  titleAs,
  links,
  idPrefix = 'entrar',
  startEmail = '',
}: Props) {
  const { login } = useAuth()
  const finish = useFinishSignIn()
  const [failure, setFailure] = useState('')
  // Entrou: a página vai sair (a junção e a recarga); o botão segue ocupado até lá.
  const [leaving, leave] = useLeaving()
  const ids = { email: `${idPrefix}-email`, password: `${idPrefix}-senha` }

  const {
    formState: { errors, isSubmitting, submitCount },
    handleSubmit,
    register,
  } = useForm<Values>({
    defaultValues: { email: startEmail, password: '' },
    mode: 'onBlur',
    reValidateMode: 'onBlur',
  })

  const onSubmit = async ({ email, password }: Values) => {
    setFailure('')
    // A página pode recarregar entre a resposta, que abre a sessão, e a junção do carrinho.
    noteGuestCart()
    const outcome = await login({ email: email.trim(), password })
    if (!outcome.ok) {
      setFailure(outcome.message)
      return
    }
    leave()
    await finish(outcome.data, redirect)
  }

  const summary = [
    errors.email && { fieldId: ids.email, message: SIGN_IN_COPY.emailRequired },
    errors.password && { fieldId: ids.password, message: SIGN_IN_COPY.passwordRequired },
  ].filter((item) => !!item)

  return (
    <div className="flex flex-col gap-6">
      <AccountTitle as={titleAs}>{SIGN_IN_COPY.title}</AccountTitle>
      <form noValidate className="flex flex-col gap-6" onSubmit={handleSubmit(onSubmit)}>
        <ErrorSummary errors={submitCount > 0 ? summary : []} focusKey={submitCount} />
        <Field
          aria-required
          id={ids.email}
          label={SIGN_IN_COPY.email}
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email', {
            validate: (value) => value.trim() !== '' || SIGN_IN_COPY.emailRequired,
          })}
        />
        <Field
          aria-required
          id={ids.password}
          label={SIGN_IN_COPY.password}
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password', {
            validate: (value) => value !== '' || SIGN_IN_COPY.passwordRequired,
          })}
        />
        <AccountStatus message={failure} pending={isSubmitting || leaving} />
        <Button
          type="submit"
          variant="primary"
          size="md"
          className="self-start"
          pending={isSubmitting || leaving}
        >
          {SIGN_IN_COPY.submit}
        </Button>
      </form>
      <AccountLinkTo to={links.forgot}>{SIGN_IN_COPY.forgot}</AccountLinkTo>
      <p className="flex flex-wrap items-center gap-x-2 text-texto-secundario">
        {SIGN_IN_COPY.noAccount}{' '}
        <AccountLinkTo to={links.signUp}>{SIGN_IN_COPY.signUp}</AccountLinkTo>
      </p>
      <p className="text-sm text-texto-secundario">{SIGN_IN_COPY.unconfirmed}</p>
    </div>
  )
}
