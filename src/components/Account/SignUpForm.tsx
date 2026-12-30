'use client'

import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'

import { noteGuestCart } from '@/components/Cart/useJoinGuestCart'
import { ErrorSummary } from '@/components/store/ErrorSummary'
import { Field } from '@/components/store/Field'
import { TurnstileSlot } from '@/components/Turnstile/TurnstileSlot'
import { useHumanToken } from '@/components/Turnstile/useHumanToken'
import { Button } from '@/components/ui/button'
import { ACCOUNT_NAME_MAX } from '@/lib/auth/accountName'
import { EMAIL_INVALID, EMAIL_MAX, emailSchema } from '@/lib/emailRule'
import { fullNameProblem } from '@/lib/nameRule'
import { useAuth } from '@/providers/Auth'

import { postAccount } from './accountApi'
import { forgetPendingSignUp, storePendingSignUp, usePendingSignUp } from './pendingSignUp'
import {
  AccountLinkTo,
  type AccountLink,
  AccountStatus,
  AccountTitle,
  type TitleLevel,
} from './parts'
import { useFinishSignIn } from './useFinishSignIn'
import { useLeaving } from './useLeaving'
import { TURNSTILE_ACTIONS } from '@/lib/turnstilePublic'

/** Textos para a cliente (aprovados pelo dono: D-0052). */
export const SIGN_UP_COPY = {
  title: 'Criar conta',
  name: 'Nome completo',
  email: 'E-mail',
  password: 'Senha',
  passwordHint: 'Pelo menos 8 caracteres.',
  emailRequired: 'Informe o seu e-mail.',
  passwordRequired: 'Crie uma senha.',
  submit: 'Criar conta',
  hasAccount: 'Já tem conta?',
  signIn: 'Entrar',
  forgot: 'Esqueci minha senha',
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
    'Se já passou 1 minuto do último envio, um novo código chega em instantes. Só o último código vale. Não chegou? Use "Esqueci minha senha".',
  changeEmail: 'Corrigir o e-mail',
  // A mesma frase da rota (`ACCOUNT_MESSAGES.wrongSignUpCode`, que a tela não importa).
  wrongCode:
    'Código incorreto ou expirado. Confira o código e a senha, ou peça um novo. Se não der certo, use "Esqueci minha senha": ao criar a senha nova pelo link, a sua conta fica confirmada.',
  // A página recarregada no passo do código: a senha nunca fica guardada no navegador.
  passwordAgain: 'Digite a sua senha de novo para confirmar o código.',
  passwordAgainRequired: 'Informe a sua senha.',
  passwordWait:
    'Para mudar a senha, espere 1 minuto e envie de novo. O código que você recebeu vale só com a senha anterior.',
} as const

/**
 * Intervalo entre dois e-mails da conta para o mesmo endereço (`CODE_RESEND_INTERVAL_MS` do
 * servidor, em `src/lib/auth/emailCode.ts`, que a tela não importa: ele usa `node:crypto`).
 */
export const RESEND_INTERVAL_MS = 60_000

const CODE = /^\d{6}$/
type CodeValues = { code: string; password: string }

type Values = { name: string; email: string; password: string }
/** O cadastro que espera o código. Sem a senha (`null`): a página recarregou, e o passo a pede. */
type Sent = { name: string; email: string; password: string | null }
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
  links: { signIn: AccountLink; forgot: AccountLink }
  idPrefix?: string
  /** O e-mail com que o campo abre: o já digitado noutra vista do bloco da conta. */
  startEmail?: string
}

/**
 * Criar conta (D-0047): nome, e-mail e senha vão a `/conta/cadastro`, que responde igual com ou
 * sem conta no e-mail (o e-mail que chega diz o que fazer). Depois, o código de 6 números do
 * e-mail, com a mesma senha (`/conta/codigo`): certo, a conta entra (`login`) e segue como no
 * "Entrar" (`useFinishSignIn`).
 *
 * O passo do código sobrevive à página recarregada (`pendingSignUp`): volta com o nome e o e-mail
 * guardados na aba e pede a senha de novo.
 */
export function SignUpForm({
  redirect,
  titleAs,
  links,
  idPrefix = 'cadastro',
  startEmail = '',
}: Props) {
  // O cadastro enviado nesta carga da página, com a senha (só na memória).
  const [typed, setTyped] = useState<Sent | null>(null)
  const stored = usePendingSignUp()
  // A conta que entra apaga o guardado antes de a página sair: o passo que voltou por ele segue
  // na tela, ocupado, até lá. O guardado que sai por outro caminho (o "Sair" de outra aba) leva
  // o passo junto.
  const [entering, setEntering] = useState<Sent | null>(null)
  // "Corrigir o e-mail": o formulário volta com o que a cliente digitou. A senha volta também: o
  // mesmo e-mail por confirmar, cadastrado de novo em 1 minuto, guarda a senha de antes (P-1166).
  const [previous, setPrevious] = useState<Sent | null>(null)
  const sent = typed ?? (stored ? { ...stored, password: null } : entering)
  if (sent)
    return (
      <CodeStep
        sent={sent}
        // A volta depois de recarregar não puxa o foco: a página acabou de abrir.
        arrived={typed !== null}
        redirect={redirect}
        titleAs={titleAs}
        links={links}
        idPrefix={idPrefix}
        onBack={() => {
          setPrevious(sent)
          setTyped(null)
          setEntering(null)
          forgetPendingSignUp()
        }}
        onEntering={() => setEntering(sent)}
        onResent={(password) => recordSend(sent.email, password)}
      />
    )
  return (
    <DetailsStep
      titleAs={titleAs}
      links={links}
      idPrefix={idPrefix}
      initial={previous}
      startEmail={startEmail}
      onSent={(next) => {
        recordSend(next.email, next.password)
        storePendingSignUp({ name: next.name, email: next.email })
        setTyped(next)
      }}
    />
  )
}

function DetailsStep({
  titleAs,
  links,
  idPrefix,
  initial,
  startEmail,
  onSent,
}: {
  titleAs: TitleLevel
  links: Props['links']
  idPrefix: string
  initial: Sent | null
  startEmail: string
  onSent: (sent: Values) => void
}) {
  const [failure, setFailure] = useState('')
  // De volta do "Corrigir o e-mail": o link que tinha o foco saiu da tela, e o foco vai ao título.
  const title = useRef<HTMLHeadingElement>(null)
  const back = initial !== null
  useEffect(() => {
    if (back) title.current?.focus()
  }, [back])
  const { humanToken, container, interactive } = useHumanToken(TURNSTILE_ACTIONS.signup)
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
      email: initial?.email ?? startEmail,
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
      <AccountTitle as={titleAs} ref={title}>
        {SIGN_UP_COPY.title}
      </AccountTitle>
      <form noValidate className="flex flex-col gap-6" onSubmit={handleSubmit(onSubmit)}>
        <ErrorSummary errors={submitCount > 0 ? summary : []} focusKey={submitCount} />
        <Field
          aria-required
          id={ids.name}
          label={SIGN_UP_COPY.name}
          type="text"
          autoComplete="name"
          maxLength={ACCOUNT_NAME_MAX}
          error={errors.name?.message}
          {...register('name', {
            validate: fullNameProblem,
          })}
        />
        <Field
          aria-required
          id={ids.email}
          label={SIGN_UP_COPY.email}
          type="email"
          autoComplete="email"
          maxLength={EMAIL_MAX}
          error={errors.email?.message}
          {...register('email', {
            validate: (value) => {
              if (value.trim() === '') return SIGN_UP_COPY.emailRequired
              return emailSchema.safeParse(value).success || EMAIL_INVALID
            },
          })}
        />
        <Field
          aria-required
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
  arrived,
  redirect,
  titleAs,
  links,
  idPrefix,
  onBack,
  onEntering,
  onResent,
}: {
  sent: Sent
  /** A cliente chegou aqui pelo formulário, nesta carga da página. */
  arrived: boolean
  redirect: string
  titleAs: TitleLevel
  links: Props['links']
  idPrefix: string
  onBack: () => void
  /** A conta entrou e a página vai sair: o passo fica na tela até lá. */
  onEntering: () => void
  /** O "Reenviar código" pediu um e-mail com esta senha: o minuto entre envios recomeça. */
  onResent: (password: string) => void
}) {
  const { login } = useAuth()
  const finish = useFinishSignIn()
  const title = useRef<HTMLHeadingElement>(null)
  const [failure, setFailure] = useState('')
  const [info, setInfo] = useState('')
  const [resending, setResending] = useState(false)
  const resendBusy = useRef(false)
  const [leaving, leave] = useLeaving()
  const { humanToken, container, interactive } = useHumanToken(TURNSTILE_ACTIONS.resend)
  // O código já confirmou o e-mail e só a entrada falhou (limite, rede): o próximo envio só entra
  // (o código usado não vale de novo).
  const [confirmed, setConfirmed] = useState(false)
  const ids = { code: `${idPrefix}-codigo`, password: `${idPrefix}-senha-de-novo` }
  // A página recarregou: a senha não ficou guardada, e o passo a pede.
  const askPassword = sent.password === null

  // A tela troca inteira: o foco vai ao título novo, que o leitor de tela lê.
  useEffect(() => {
    if (arrived) title.current?.focus()
  }, [arrived])

  const {
    formState: { errors, isSubmitting, submitCount },
    getValues,
    handleSubmit,
    register,
    setError,
    setFocus,
    trigger,
  } = useForm<CodeValues>({
    defaultValues: { code: '', password: '' },
    mode: 'onBlur',
    reValidateMode: 'onBlur',
  })

  const onSubmit = async (values: CodeValues) => {
    setFailure('')
    setInfo('')
    const password = sent.password ?? values.password
    if (!confirmed) {
      const answer = await postAccount(
        '/conta/codigo',
        { email: sent.email, code: values.code.trim(), password },
        { refused: SIGN_UP_COPY.wrongCode },
      )
      if (!answer.ok) return setFailure(answer.message)
      setConfirmed(true)
    }
    // A página pode recarregar entre a resposta, que abre a sessão, e a junção do carrinho.
    noteGuestCart()
    const outcome = await login({ email: sent.email, password })
    if (!outcome.ok) return setFailure(outcome.message)
    leave()
    onEntering()
    await finish(outcome.data, redirect)
  }

  const sendAgain = async () => {
    setFailure('')
    setInfo('')
    // O código novo sai com o nome e a senha da tela: sem a senha, o erro no campo e nada enviado.
    if (askPassword && !(await trigger('password'))) return setFocus('password')
    const password = sent.password ?? getValues('password')
    // Outra senha cedo demais (a página ainda lembra o último envio): avisa, sem mandar.
    if (askPassword && tooSoonForNewPassword(sent.email, password)) {
      setError('password', { message: SIGN_UP_COPY.passwordWait })
      return setFocus('password')
    }
    setResending(true)
    // O anti-robô antes de pedir outro e-mail (decisão 7 da parte 6).
    const human = await humanToken()
    if (human.token === null) {
      setResending(false)
      return setFailure(human.message ?? '')
    }
    const outcome = await postAccount('/conta/reenviar', {
      name: sent.name,
      email: sent.email,
      password,
      turnstileToken: human.token,
    })
    setResending(false)
    if (outcome.ok) {
      onResent(password)
      setInfo(SIGN_UP_COPY.resent)
    } else if (outcome.field === 'password' && askPassword) {
      // A senha digitada na volta está fora da regra: a frase do servidor, no campo.
      setError('password', { message: outcome.message })
      setFocus('password')
    } else setFailure(outcome.message)
  }
  // Um reenvio por vez: o 2º clique que chega antes de a tela desenhar o botão ocupado (a
  // conferência da senha vem antes) não manda outro pedido.
  const resend = async () => {
    if (resendBusy.current) return
    resendBusy.current = true
    try {
      await sendAgain()
    } finally {
      resendBusy.current = false
    }
  }

  const summary = [
    errors.code && { fieldId: ids.code, message: errors.code.message ?? '' },
    errors.password && { fieldId: ids.password, message: errors.password.message ?? '' },
  ].filter((item) => !!item)

  return (
    <div className="flex flex-col gap-6">
      <AccountTitle as={titleAs} ref={title}>
        {SIGN_UP_COPY.codeTitle}
      </AccountTitle>
      <p className="wrap-anywhere text-texto-secundario">{SIGN_UP_COPY.codeIntro(sent.email)}</p>
      <form noValidate className="flex flex-col gap-6" onSubmit={handleSubmit(onSubmit)}>
        <ErrorSummary errors={submitCount > 0 ? summary : []} focusKey={submitCount} />
        <Field
          aria-required
          id={ids.code}
          label={SIGN_UP_COPY.code}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          className="max-w-48"
          error={errors.code?.message}
          {...register('code', {
            validate: (value) =>
              value.trim() === ''
                ? SIGN_UP_COPY.codeRequired
                : CODE.test(value.trim()) || SIGN_UP_COPY.codeFormat,
          })}
        />
        {askPassword ? (
          <Field
            aria-required
            id={ids.password}
            label={SIGN_UP_COPY.password}
            hint={SIGN_UP_COPY.passwordAgain}
            type="password"
            autoComplete="current-password"
            error={errors.password?.message}
            {...register('password', {
              validate: (value) => value !== '' || SIGN_UP_COPY.passwordAgainRequired,
            })}
          />
        ) : null}
        <AccountStatus message={failure} pending={isSubmitting || leaving || resending} />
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
      <ul className="flex flex-col">
        <li>
          <AccountLinkTo to={{ onClick: onBack }}>{SIGN_UP_COPY.changeEmail}</AccountLinkTo>
        </li>
        <li>
          <AccountLinkTo to={links.signIn}>{SIGN_UP_COPY.signIn}</AccountLinkTo>
        </li>
        <li>
          <AccountLinkTo to={links.forgot}>{SIGN_UP_COPY.forgot}</AccountLinkTo>
        </li>
      </ul>
    </div>
  )
}
