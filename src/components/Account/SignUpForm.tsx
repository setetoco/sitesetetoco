'use client'

import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'

import { ErrorSummary } from '@/components/store/ErrorSummary'
import { Field } from '@/components/store/Field'
import { TurnstileSlot } from '@/components/Turnstile/TurnstileSlot'
import { useHumanToken } from '@/components/Turnstile/useHumanToken'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/providers/Auth'

import { postAccount } from './accountApi'
import {
  AccountLinkTo,
  type AccountLink,
  AccountStatus,
  AccountTitle,
  type TitleLevel,
} from './parts'
import { useFinishSignIn } from './useFinishSignIn'

/** Textos para a cliente (lote da parte 3, para o dono). */
export const SIGN_UP_COPY = {
  title: 'Criar conta',
  name: 'Nome completo',
  email: 'E-mail',
  password: 'Senha',
  passwordHint: 'Pelo menos 8 caracteres.',
  nameRequired: 'Informe o seu nome.',
  emailRequired: 'Informe o seu e-mail.',
  passwordRequired: 'Crie uma senha.',
  submit: 'Criar conta',
  hasAccount: 'Já tem conta?',
  signIn: 'Entrar',
  codeTitle: 'Confirme o seu e-mail',
  codeIntro: (email: string) =>
    `Enviamos um e-mail para ${email}. Se a conta é nova, ele traz um código de 6 números, válido por 15 minutos. Se o e-mail já tem conta, ele explica como entrar.`,
  code: 'Código',
  codeRequired: 'Informe o código de 6 números.',
  codeFormat: 'O código tem 6 números.',
  confirm: 'Confirmar e entrar',
  resend: 'Reenviar código',
  // Neutro: dentro de 1 minuto do último envio, nada sai (a resposta é a mesma).
  resent:
    'Se já passou 1 minuto do último envio, um novo código chega em instantes. Só o último código vale.',
  changeEmail: 'Corrigir o e-mail',
  wrongCode: 'Código incorreto ou expirado. Confira o código ou peça um novo.',
  passwordWait:
    'Para mudar a senha, espere 1 minuto e envie de novo. O código que você recebeu vale só com a senha anterior.',
} as const

/**
 * Intervalo entre dois e-mails da conta para o mesmo endereço (`CODE_RESEND_INTERVAL_MS` do
 * servidor, em `src/lib/auth/emailCode.ts`, que a tela não importa: ele usa `node:crypto`).
 */
export const RESEND_INTERVAL_MS = 60_000

const CODE = /^\d{6}$/

type Values = { name: string; email: string; password: string }
type Sent = { name: string; email: string; password: string }
/**
 * Os e-mails do cadastro que o servidor mandou nesta aba, por endereço (o `normalizeEmail` do
 * servidor): a senha que vale com o código e a hora do envio. Na memória do módulo, não no
 * componente: o bloco da conta do checkout desmonta o formulário ao trocar de vista. Segue a
 * regra do servidor: dentro de 1 minuto do último envio, ele não manda nem troca a senha.
 */
const sends = new Map<string, { password: string; at: number }>()
const addressKey = (email: string) => email.trim().toLowerCase()

/** Para os testes: esquece os envios. */
export function resetSignUpSends() {
  sends.clear()
}

/** Um pedido aceito (cadastro ou "Reenviar código"): conta como envio só fora do minuto. */
function recordSend(email: string, password: string) {
  const key = addressKey(email)
  const previous = sends.get(key)
  const now = Date.now()
  if (previous && now - previous.at < RESEND_INTERVAL_MS) return
  sends.set(key, { password, at: now })
}

/**
 * O mesmo endereço com outra senha antes de 1 minuto do último envio: o servidor não manda código
 * novo nem troca a senha (D-0052, P-1166).
 */
function tooSoonForNewPassword(email: string, password: string) {
  const previous = sends.get(addressKey(email))
  return (
    previous !== undefined &&
    previous.password !== password &&
    Date.now() - previous.at < RESEND_INTERVAL_MS
  )
}

type Props = {
  redirect: string
  titleAs: TitleLevel
  links: { signIn: AccountLink }
  idPrefix?: string
}

/**
 * Criar conta (D-0047): nome, e-mail e senha vão a `/conta/cadastro`, que responde igual com ou
 * sem conta no e-mail (o e-mail que chega diz o que fazer). Depois, o código de 6 números do
 * e-mail, com a mesma senha (`/conta/codigo`): certo, a conta entra (`login`) e segue como no
 * "Entrar" (`useFinishSignIn`).
 */
export function SignUpForm({ redirect, titleAs, links, idPrefix = 'cadastro' }: Props) {
  const [sent, setSent] = useState<Sent | null>(null)
  // "Corrigir o e-mail": o formulário volta com o que a cliente digitou. A senha volta também: o
  // mesmo e-mail por confirmar, cadastrado de novo em 1 minuto, guarda a senha de antes (P-1166).
  const [previous, setPrevious] = useState<Sent | null>(null)
  if (sent)
    return (
      <CodeStep
        sent={sent}
        redirect={redirect}
        titleAs={titleAs}
        idPrefix={idPrefix}
        onBack={() => {
          setPrevious(sent)
          setSent(null)
        }}
        onResent={() => recordSend(sent.email, sent.password)}
      />
    )
  return (
    <DetailsStep
      titleAs={titleAs}
      links={links}
      idPrefix={idPrefix}
      initial={previous}
      onSent={(next) => {
        recordSend(next.email, next.password)
        setSent(next)
      }}
    />
  )
}

function DetailsStep({
  titleAs,
  links,
  idPrefix,
  initial,
  onSent,
}: {
  titleAs: TitleLevel
  links: Props['links']
  idPrefix: string
  initial: Sent | null
  onSent: (sent: Sent) => void
}) {
  const [failure, setFailure] = useState('')
  const { humanToken, container, interactive } = useHumanToken()
  const ids = {
    name: `${idPrefix}-nome`,
    email: `${idPrefix}-email`,
    password: `${idPrefix}-senha`,
  }
  const {
    formState: { errors, isSubmitting, submitCount },
    handleSubmit,
    register,
    setError,
  } = useForm<Values>({
    defaultValues: {
      name: initial?.name ?? '',
      email: initial?.email ?? '',
      password: initial?.password ?? '',
    },
    mode: 'onBlur',
    reValidateMode: 'onBlur',
  })

  const onSubmit = async ({ name, email, password }: Values) => {
    setFailure('')
    // Outra senha cedo demais: avisa, sem mandar.
    if (tooSoonForNewPassword(email, password))
      return setError('password', { message: SIGN_UP_COPY.passwordWait })
    // O anti-robô antes de mandar (decisão 7 da parte 6): sem token, o motivo e nada enviado.
    const human = await humanToken()
    if (human.token === null) return setFailure(human.message ?? '')
    const outcome = await postAccount('/conta/cadastro', {
      name: name.trim(),
      email: email.trim(),
      password,
      turnstileToken: human.token,
    })
    if (outcome.ok) return onSent({ name: name.trim(), email: email.trim(), password })
    // A senha fora da regra volta no campo (e no resumo); o resto, abaixo do formulário.
    if (outcome.field === 'password') setError('password', { message: outcome.message })
    else setFailure(outcome.message)
  }

  const summary = [
    errors.name && { fieldId: ids.name, message: errors.name.message ?? '' },
    errors.email && { fieldId: ids.email, message: errors.email.message ?? '' },
    errors.password && { fieldId: ids.password, message: errors.password.message ?? '' },
  ].filter((item) => !!item)

  return (
    <div className="flex flex-col gap-6">
      <AccountTitle as={titleAs}>{SIGN_UP_COPY.title}</AccountTitle>
      <form noValidate className="flex flex-col gap-6" onSubmit={handleSubmit(onSubmit)}>
        <ErrorSummary errors={summary} focusKey={submitCount} />
        <Field
          id={ids.name}
          label={SIGN_UP_COPY.name}
          type="text"
          autoComplete="name"
          maxLength={100}
          error={errors.name?.message}
          {...register('name', {
            validate: (value) => value.trim() !== '' || SIGN_UP_COPY.nameRequired,
          })}
        />
        <Field
          id={ids.email}
          label={SIGN_UP_COPY.email}
          type="email"
          autoComplete="email"
          maxLength={254}
          error={errors.email?.message}
          {...register('email', {
            validate: (value) => value.trim() !== '' || SIGN_UP_COPY.emailRequired,
          })}
        />
        <Field
          id={ids.password}
          label={SIGN_UP_COPY.password}
          hint={SIGN_UP_COPY.passwordHint}
          type="password"
          autoComplete="new-password"
          error={errors.password?.message}
          {...register('password', {
            validate: (value) => value !== '' || SIGN_UP_COPY.passwordRequired,
          })}
        />
        <AccountStatus message={failure} />
        {/* O desafio do anti-robô, só se a Cloudflare pedir interação. */}
        <TurnstileSlot container={container} interactive={interactive} />
        <Button
          type="submit"
          variant="primary"
          size="md"
          className="self-start"
          pending={isSubmitting}
        >
          {SIGN_UP_COPY.submit}
        </Button>
      </form>
      <p className="flex flex-wrap items-center gap-x-2 text-texto-secundario">
        {SIGN_UP_COPY.hasAccount}{' '}
        <AccountLinkTo to={links.signIn}>{SIGN_UP_COPY.signIn}</AccountLinkTo>
      </p>
    </div>
  )
}

function CodeStep({
  sent,
  redirect,
  titleAs,
  idPrefix,
  onBack,
  onResent,
}: {
  sent: Sent
  redirect: string
  titleAs: TitleLevel
  idPrefix: string
  onBack: () => void
  /** O "Reenviar código" pediu um e-mail: o minuto entre envios recomeça. */
  onResent: () => void
}) {
  const { login } = useAuth()
  const finish = useFinishSignIn()
  const title = useRef<HTMLHeadingElement>(null)
  const [failure, setFailure] = useState('')
  const [info, setInfo] = useState('')
  const [resending, setResending] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const { humanToken, container, interactive } = useHumanToken()
  // O código já confirmou o e-mail e só a entrada falhou (limite, rede): o próximo envio só entra
  // (o código usado não vale de novo).
  const [confirmed, setConfirmed] = useState(false)
  const codeID = `${idPrefix}-codigo`

  // A tela troca inteira: o foco vai ao título novo, que o leitor de tela lê.
  useEffect(() => {
    title.current?.focus()
  }, [])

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
    setInfo('')
    if (!confirmed) {
      const answer = await postAccount(
        '/conta/codigo',
        { email: sent.email, code: code.trim(), password: sent.password },
        { refused: SIGN_UP_COPY.wrongCode },
      )
      if (!answer.ok) return setFailure(answer.message)
      setConfirmed(true)
    }
    const outcome = await login({ email: sent.email, password: sent.password })
    if (!outcome.ok) return setFailure(outcome.message)
    setLeaving(true)
    await finish(outcome.data, redirect)
  }

  const resend = async () => {
    if (resending) return
    setResending(true)
    setFailure('')
    setInfo('')
    // O anti-robô antes de pedir outro e-mail (decisão 7 da parte 6).
    const human = await humanToken()
    if (human.token === null) {
      setResending(false)
      return setFailure(human.message ?? '')
    }
    const outcome = await postAccount('/conta/reenviar', {
      email: sent.email,
      turnstileToken: human.token,
    })
    setResending(false)
    if (outcome.ok) {
      onResent()
      setInfo(SIGN_UP_COPY.resent)
    } else setFailure(outcome.message)
  }

  const summary = errors.code ? [{ fieldId: codeID, message: errors.code.message ?? '' }] : []

  return (
    <div className="flex flex-col gap-6">
      <AccountTitle as={titleAs} ref={title}>
        {SIGN_UP_COPY.codeTitle}
      </AccountTitle>
      <p className="text-texto-secundario">{SIGN_UP_COPY.codeIntro(sent.email)}</p>
      <form noValidate className="flex flex-col gap-6" onSubmit={handleSubmit(onSubmit)}>
        <ErrorSummary errors={summary} focusKey={submitCount} />
        <Field
          id={codeID}
          label={SIGN_UP_COPY.code}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          className="max-w-48"
          error={errors.code?.message}
          {...register('code', {
            validate: (value) =>
              value.trim() === ''
                ? SIGN_UP_COPY.codeRequired
                : CODE.test(value.trim()) || SIGN_UP_COPY.codeFormat,
          })}
        />
        <AccountStatus message={failure} />
        <AccountStatus message={info} tone="info" />
        {/* O desafio do anti-robô do "Reenviar código", só se a Cloudflare pedir interação. */}
        <TurnstileSlot container={container} interactive={interactive} />
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" variant="primary" size="md" pending={isSubmitting || leaving}>
            {SIGN_UP_COPY.confirm}
          </Button>
          <Button type="button" variant="secondary" size="md" pending={resending} onClick={resend}>
            {SIGN_UP_COPY.resend}
          </Button>
        </div>
      </form>
      <AccountLinkTo to={{ onClick: onBack }}>{SIGN_UP_COPY.changeEmail}</AccountLinkTo>
    </div>
  )
}
