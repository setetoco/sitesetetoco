'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useForm } from 'react-hook-form'

import { noteGuestCart } from '@/components/Cart/useJoinGuestCart'
import { ErrorSummary } from '@/components/store/ErrorSummary'
import { Field } from '@/components/store/Field'
import { Button } from '@/components/ui/button'
import type { User } from '@/payload-types'
import { userOf, useAuth } from '@/providers/Auth'

import { postAccount } from './accountApi'
import { AccountLinkTo, AccountStatus, AccountTitle } from './parts'
import { useFinishSignIn } from './useFinishSignIn'
import { useLeaving } from './useLeaving'

/** Textos para a cliente (aprovados pelo dono: D-0052). */
export const RESET_COPY = {
  title: 'Criar nova senha',
  password: 'Nova senha',
  passwordHint: 'Pelo menos 8 caracteres.',
  passwordRequired: 'Crie a nova senha.',
  submit: 'Salvar e entrar',
  expired: 'Este link expirou ou já foi usado. Peça um novo.',
  incomplete: 'Este link está incompleto. Peça um novo.',
  askAgain: 'Pedir novo link',
} as const

const PASSWORD_ID = 'nova-senha'

/**
 * O token do link do e-mail (`/reset-password#token=…`), lido uma vez e tirado do endereço na
 * hora (`history.replaceState`): depois disso ele não fica no histórico, na barra nem no
 * `Referer`. Ele vem depois do `#`, que o navegador não manda ao servidor.
 */
function takeToken(): string | null {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token')
  if (window.location.hash) {
    // `null`, como no guia do Next: ele integra a troca ao roteador, que também esquece o `#`.
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
  }
  return token && token.length <= 200 ? token : null
}

/**
 * O token guardado para a tela, lido do endereço quando ela se liga (`subscribe` roda depois da
 * hidratação): o 1º render é igual ao do servidor (`undefined`), e montar de novo (o modo estrito)
 * não lê o endereço já limpo.
 */
function tokenStore() {
  let token: string | null | undefined
  return {
    subscribe: (changed: () => void) => {
      if (token === undefined) {
        token = takeToken()
        changed()
      }
      return () => {}
    },
    read: () => token,
  }
}
const beforeHydration = () => undefined

/**
 * Nova senha pelo link do "esqueci a senha" (`POST /api/users/reset-password`). Certo, o Payload
 * já entra na conta (o cookie vem na resposta), e a tela segue como no "Entrar".
 */
export function ResetPasswordForm() {
  const { setUser } = useAuth()
  const finish = useFinishSignIn()
  // `undefined`: ainda não leu o endereço (o 1º render, igual ao do servidor).
  const [store] = useState(tokenStore)
  const token = useSyncExternalStore(store.subscribe, store.read, beforeHydration)
  const [failure, setFailure] = useState('')
  const [expired, setExpired] = useState(false)
  const [leaving, leave] = useLeaving()
  // A conta que já entrou por este link: o token está gasto, e outro clique só segue ao destino.
  const [entered, setEntered] = useState<User | null>(null)

  const title = useRef<HTMLHeadingElement>(null)

  // O formulário saiu da tela com o foco no botão (o link venceu): o foco vai ao título, e o
  // leitor segue para o aviso.
  useEffect(() => {
    if (expired) title.current?.focus()
  }, [expired])

  const {
    formState: { errors, isSubmitting, submitCount },
    handleSubmit,
    register,
    setError,
  } = useForm<{ password: string }>({
    defaultValues: { password: '' },
    mode: 'onBlur',
    reValidateMode: 'onBlur',
  })

  const onSubmit = async ({ password }: { password: string }) => {
    if (!token) return
    setFailure('')
    if (entered) {
      leave()
      return finish(entered, '/account')
    }
    // A página pode recarregar entre a resposta, que abre a sessão, e a junção do carrinho.
    noteGuestCart()
    const outcome = await postAccount<User>(
      '/api/users/reset-password',
      { token, password },
      { refused: RESET_COPY.expired, read: userOf },
    )
    if (outcome.ok) {
      setUser(outcome.data)
      setEntered(outcome.data)
      leave()
      return finish(outcome.data, '/account')
    }
    if (outcome.field === 'password') return setError('password', { message: outcome.message })
    // O token que não vale (403) não volta a valer: a tela pede um link novo.
    if (outcome.status === 403) setExpired(true)
    setFailure(outcome.message)
  }

  const summary = errors.password
    ? [{ fieldId: PASSWORD_ID, message: errors.password.message ?? '' }]
    : []

  return (
    <div className="flex flex-col gap-6">
      <AccountTitle as="h1" ref={title}>
        {RESET_COPY.title}
      </AccountTitle>
      {token === null || expired ? (
        <>
          <AccountStatus message={token === null ? RESET_COPY.incomplete : failure} />
          <AccountLinkTo to={{ href: '/forgot-password' }}>{RESET_COPY.askAgain}</AccountLinkTo>
        </>
      ) : (
        <form noValidate className="flex flex-col gap-6" onSubmit={handleSubmit(onSubmit)}>
          <ErrorSummary errors={submitCount > 0 ? summary : []} focusKey={submitCount} />
          <Field
            aria-required
            id={PASSWORD_ID}
            label={RESET_COPY.password}
            hint={RESET_COPY.passwordHint}
            type="password"
            autoComplete="new-password"
            error={errors.password?.message}
            {...register('password', {
              validate: (value) => value !== '' || RESET_COPY.passwordRequired,
            })}
          />
          <AccountStatus message={failure} pending={isSubmitting || leaving} />
          <Button
            type="submit"
            variant="primary"
            size="md"
            className="self-start"
            pending={isSubmitting || leaving || token === undefined}
          >
            {RESET_COPY.submit}
          </Button>
        </form>
      )}
    </div>
  )
}
