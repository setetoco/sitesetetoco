'use client'

import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'

import { ErrorSummary } from '@/components/store/ErrorSummary'
import { Field } from '@/components/store/Field'
import { Button } from '@/components/ui/button'
import { ACCOUNT_NAME_MAX } from '@/lib/auth/accountName'
import { EMAIL_INVALID, EMAIL_MAX, emailSchema } from '@/lib/emailRule'
import { fullNameProblem } from '@/lib/nameRule'
import type { User } from '@/payload-types'
import { useAuth } from '@/providers/Auth'

import { postAccount } from './accountApi'
import { AccountLinkTo, AccountStatus, AccountTitle } from './parts'

/** Textos para a cliente (aprovados pelo dono: D-0052). */
export const SETTINGS_COPY = {
  title: 'Minha conta',
  nameTitle: 'Seu nome',
  name: 'Nome completo',
  saveName: 'Salvar nome',
  nameSaved: 'Nome salvo.',
  emailTitle: 'E-mail',
  currentEmail: (email: string) => `O e-mail da conta é ${email}.`,
  changeEmail: 'Trocar o e-mail',
  newEmail: 'Novo e-mail',
  newEmailRequired: 'Informe o novo e-mail.',
  sameEmail: 'Este já é o e-mail da conta. Informe outro.',
  currentPassword: 'Senha atual',
  currentPasswordRequired: 'Informe a senha atual.',
  sendCode: 'Enviar código',
  cancel: 'Cancelar',
  codeTitle: 'Confirme o novo e-mail',
  codeIntro: (email: string) =>
    `Se ${email} puder ser usado, enviamos para ele um código de 6 números, válido por 15 minutos. O e-mail da conta só muda com o código. Se não chegar, espere 1 minuto e peça outro.`,
  code: 'Código',
  codeRequired: 'Informe o código de 6 números.',
  codeFormat: 'O código tem 6 números.',
  confirmCode: 'Confirmar o novo e-mail',
  askAgain: 'Reenviar código',
  emailChanged: (email: string) => `Pronto. O e-mail da conta agora é ${email}.`,
  passwordTitle: 'Senha',
  newPassword: 'Nova senha',
  passwordHint: 'Pelo menos 8 caracteres.',
  newPasswordRequired: 'Crie a nova senha.',
  savePassword: 'Trocar a senha',
  passwordSaved: 'Senha trocada.',
} as const

const CODE = /^\d{6}$/

/** A conta da resposta do `PATCH /api/users/:id` (`doc`), só com o `id`. */
const docOf = (body: unknown): User | undefined => {
  const doc = (body as { doc?: unknown } | null)?.doc as User | undefined
  return doc && (typeof doc.id === 'number' || typeof doc.id === 'string') ? doc : undefined
}

/** O que a tela usa da conta. */
type Account = Pick<User, 'id' | 'name' | 'email'>

/**
 * Minha conta (passo 3.6.2): o nome, o e-mail (trocado só pelo código que vai ao endereço novo,
 * `/conta/email`) e a senha (só com a senha atual). A página do servidor garante a conta e a
 * manda (`account`), para a tela já abrir pronta; o que muda aqui passa a valer (`useAuth`).
 */
export function AccountSettings({ account }: { account: Account }) {
  const { user } = useAuth()
  const current: Account = user ?? account
  return (
    <div className="flex flex-col gap-10">
      <AccountTitle as="h1">{SETTINGS_COPY.title}</AccountTitle>
      <NameForm user={current} />
      <EmailSection user={current} />
      <PasswordForm user={current} />
    </div>
  )
}

const SECTION = 'flex max-w-xl flex-col gap-6'

function NameForm({ user }: { user: Account }) {
  const { setUser, user: signedIn } = useAuth()
  const [message, setMessage] = useState({ text: '', tone: 'error' as 'error' | 'info' })
  const {
    formState: { errors, isSubmitting, submitCount },
    handleSubmit,
    register,
  } = useForm<{ name: string }>({
    defaultValues: { name: user.name ?? '' },
    mode: 'onBlur',
    reValidateMode: 'onBlur',
  })

  const onSubmit = async ({ name }: { name: string }) => {
    setMessage({ text: '', tone: 'error' })
    const outcome = await postAccount<User>(
      `/api/users/${user.id}`,
      { name: name.trim() },
      { method: 'PATCH', read: docOf },
    )
    if (!outcome.ok) return setMessage({ text: outcome.message, tone: 'error' })
    // A resposta não traz tudo da conta (o papel, por exemplo): só o que ela traz muda.
    setUser(signedIn ? { ...signedIn, ...outcome.data } : outcome.data)
    setMessage({ text: SETTINGS_COPY.nameSaved, tone: 'info' })
  }

  const summary = errors.name ? [{ fieldId: 'conta-nome', message: errors.name.message ?? '' }] : []
  return (
    <section className={SECTION} aria-labelledby="conta-nome-titulo">
      <AccountTitle as="h2" id="conta-nome-titulo">
        {SETTINGS_COPY.nameTitle}
      </AccountTitle>
      <form noValidate className="flex flex-col gap-6" onSubmit={handleSubmit(onSubmit)}>
        <ErrorSummary errors={submitCount > 0 ? summary : []} focusKey={submitCount} />
        <Field
          aria-required
          id="conta-nome"
          label={SETTINGS_COPY.name}
          type="text"
          autoComplete="name"
          maxLength={ACCOUNT_NAME_MAX}
          error={errors.name?.message}
          {...register('name', {
            validate: fullNameProblem,
          })}
        />
        <AccountStatus message={message.text} tone={message.tone} pending={isSubmitting} />
        <Button
          type="submit"
          variant="primary"
          size="md"
          className="self-start"
          pending={isSubmitting}
        >
          {SETTINGS_COPY.saveName}
        </Button>
      </form>
    </section>
  )
}

type EmailStep =
  | { step: 'view'; changedTo?: string }
  | { step: 'ask'; email?: string }
  | {
      step: 'code'
      email: string
    }

function EmailSection({ user }: { user: Account }) {
  const [state, setState] = useState<EmailStep>({ step: 'view' })
  const title = useRef<HTMLHeadingElement>(null)
  // Cada troca de etapa leva o foco ao título da seção (o leitor de tela o lê); não na 1ª.
  const moved = useRef(false)
  useEffect(() => {
    if (moved.current) title.current?.focus()
    moved.current = true
  }, [state.step])

  return (
    <section className={SECTION} aria-labelledby="conta-email-titulo">
      <AccountTitle as="h2" ref={title} id="conta-email-titulo">
        {state.step === 'code' ? SETTINGS_COPY.codeTitle : SETTINGS_COPY.emailTitle}
      </AccountTitle>
      {state.step === 'view' ? (
        <>
          <p className="wrap-anywhere text-texto-secundario">
            {SETTINGS_COPY.currentEmail(user.email)}
          </p>
          <AccountStatus
            message={state.changedTo ? SETTINGS_COPY.emailChanged(state.changedTo) : ''}
            tone="info"
          />
          <Button
            type="button"
            variant="secondary"
            size="md"
            className="self-start"
            onClick={() => setState({ step: 'ask' })}
          >
            {SETTINGS_COPY.changeEmail}
          </Button>
        </>
      ) : state.step === 'ask' ? (
        <AskEmailChange
          user={user}
          initialEmail={state.email ?? ''}
          onSent={(email) => setState({ step: 'code', email })}
          onCancel={() => setState({ step: 'view' })}
        />
      ) : (
        <ConfirmEmailChange
          email={state.email}
          onChanged={() => setState({ step: 'view', changedTo: state.email })}
          onAskAgain={() => setState({ step: 'ask', email: state.email })}
        />
      )}
    </section>
  )
}

function AskEmailChange({
  user,
  initialEmail,
  onSent,
  onCancel,
}: {
  user: Account
  initialEmail: string
  onSent: (email: string) => void
  onCancel: () => void
}) {
  const [failure, setFailure] = useState('')
  const {
    formState: { errors, isSubmitting, submitCount },
    handleSubmit,
    register,
    setError,
  } = useForm<{ email: string; password: string }>({
    defaultValues: { email: initialEmail, password: '' },
    mode: 'onBlur',
    reValidateMode: 'onBlur',
  })

  const onSubmit = async ({ email, password }: { email: string; password: string }) => {
    setFailure('')
    const outcome = await postAccount('/conta/email', { email: email.trim(), password })
    if (outcome.ok) return onSent(email.trim())
    // Nesta rota, `password` é a senha atual.
    if (outcome.field === 'password') setError('password', { message: outcome.message })
    else setFailure(outcome.message)
  }

  const summary = [
    errors.email && { fieldId: 'conta-novo-email', message: errors.email.message ?? '' },
    errors.password && { fieldId: 'conta-email-senha', message: errors.password.message ?? '' },
  ].filter((item) => !!item)

  return (
    <form noValidate className="flex flex-col gap-6" onSubmit={handleSubmit(onSubmit)}>
      <ErrorSummary errors={submitCount > 0 ? summary : []} focusKey={submitCount} />
      <Field
        aria-required
        id="conta-novo-email"
        label={SETTINGS_COPY.newEmail}
        type="email"
        autoComplete="email"
        maxLength={EMAIL_MAX}
        error={errors.email?.message}
        {...register('email', {
          validate: (value) => {
            if (value.trim() === '') return SETTINGS_COPY.newEmailRequired
            if (value.trim().toLowerCase() === user.email.toLowerCase())
              return SETTINGS_COPY.sameEmail
            return emailSchema.safeParse(value).success || EMAIL_INVALID
          },
        })}
      />
      <Field
        aria-required
        id="conta-email-senha"
        label={SETTINGS_COPY.currentPassword}
        type="password"
        autoComplete="current-password"
        error={errors.password?.message}
        {...register('password', {
          validate: (value) => value !== '' || SETTINGS_COPY.currentPasswordRequired,
        })}
      />
      <AccountStatus message={failure} pending={isSubmitting} />
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" variant="primary" size="md" pending={isSubmitting}>
          {SETTINGS_COPY.sendCode}
        </Button>
        <AccountLinkTo to={{ onClick: onCancel }}>{SETTINGS_COPY.cancel}</AccountLinkTo>
      </div>
    </form>
  )
}

function ConfirmEmailChange({
  email,
  onChanged,
  onAskAgain,
}: {
  email: string
  onChanged: () => void
  onAskAgain: () => void
}) {
  const { setUser } = useAuth()
  const [failure, setFailure] = useState('')
  const {
    formState: { errors, isSubmitting, submitCount },
    handleSubmit,
    register,
  } = useForm<{ code: string }>({
    defaultValues: { code: '' },
    mode: 'onBlur',
    reValidateMode: 'onBlur',
  })

  const onSubmit = async ({ code }: { code: string }) => {
    setFailure('')
    const outcome = await postAccount('/conta/email/codigo', { code: code.trim() })
    if (!outcome.ok) return setFailure(outcome.message)
    // O e-mail mudou no servidor: a conta é lida de novo (o cabeçalho e o checkout a usam).
    const me = await fetch('/api/users/me', { credentials: 'include', cache: 'no-store' })
      .then((response) => response.json())
      .then((body: { user?: User | null }) => body.user)
      .catch(() => undefined)
    if (me) setUser(me)
    onChanged()
  }

  const summary = errors.code
    ? [{ fieldId: 'conta-email-codigo', message: errors.code.message ?? '' }]
    : []

  return (
    <>
      <p className="wrap-anywhere text-texto-secundario">{SETTINGS_COPY.codeIntro(email)}</p>
      <form noValidate className="flex flex-col gap-6" onSubmit={handleSubmit(onSubmit)}>
        <ErrorSummary errors={submitCount > 0 ? summary : []} focusKey={submitCount} />
        <Field
          aria-required
          id="conta-email-codigo"
          label={SETTINGS_COPY.code}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          className="max-w-48"
          error={errors.code?.message}
          {...register('code', {
            validate: (value) =>
              value.trim() === ''
                ? SETTINGS_COPY.codeRequired
                : CODE.test(value.trim()) || SETTINGS_COPY.codeFormat,
          })}
        />
        <AccountStatus message={failure} pending={isSubmitting} />
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" variant="primary" size="md" pending={isSubmitting}>
            {SETTINGS_COPY.confirmCode}
          </Button>
          <AccountLinkTo to={{ onClick: onAskAgain }}>{SETTINGS_COPY.askAgain}</AccountLinkTo>
        </div>
      </form>
    </>
  )
}

function PasswordForm({ user }: { user: Account }) {
  const [message, setMessage] = useState({ text: '', tone: 'error' as 'error' | 'info' })
  const {
    formState: { errors, isSubmitting, submitCount },
    handleSubmit,
    register,
    reset,
    setError,
  } = useForm<{ currentPassword: string; password: string }>({
    defaultValues: { currentPassword: '', password: '' },
    mode: 'onBlur',
    reValidateMode: 'onBlur',
  })

  const onSubmit = async (values: { currentPassword: string; password: string }) => {
    setMessage({ text: '', tone: 'error' })
    const outcome = await postAccount(`/api/users/${user.id}`, values, { method: 'PATCH' })
    if (outcome.ok) {
      reset()
      return setMessage({ text: SETTINGS_COPY.passwordSaved, tone: 'info' })
    }
    if (outcome.field) return setError(outcome.field, { message: outcome.message })
    setMessage({ text: outcome.message, tone: 'error' })
  }

  const summary = [
    errors.currentPassword && {
      fieldId: 'conta-senha-atual',
      message: errors.currentPassword.message ?? '',
    },
    errors.password && { fieldId: 'conta-senha-nova', message: errors.password.message ?? '' },
  ].filter((item) => !!item)

  return (
    <section className={SECTION} aria-labelledby="conta-senha-titulo">
      <AccountTitle as="h2" id="conta-senha-titulo">
        {SETTINGS_COPY.passwordTitle}
      </AccountTitle>
      <form noValidate className="flex flex-col gap-6" onSubmit={handleSubmit(onSubmit)}>
        <ErrorSummary errors={submitCount > 0 ? summary : []} focusKey={submitCount} />
        <Field
          aria-required
          id="conta-senha-atual"
          label={SETTINGS_COPY.currentPassword}
          type="password"
          autoComplete="current-password"
          error={errors.currentPassword?.message}
          {...register('currentPassword', {
            validate: (value) => value !== '' || SETTINGS_COPY.currentPasswordRequired,
          })}
        />
        <Field
          aria-required
          id="conta-senha-nova"
          label={SETTINGS_COPY.newPassword}
          hint={SETTINGS_COPY.passwordHint}
          type="password"
          autoComplete="new-password"
          error={errors.password?.message}
          {...register('password', {
            validate: (value) => value !== '' || SETTINGS_COPY.newPasswordRequired,
          })}
        />
        <AccountStatus message={message.text} tone={message.tone} pending={isSubmitting} />
        <Button
          type="submit"
          variant="primary"
          size="md"
          className="self-start"
          pending={isSubmitting}
        >
          {SETTINGS_COPY.savePassword}
        </Button>
      </form>
    </section>
  )
}
