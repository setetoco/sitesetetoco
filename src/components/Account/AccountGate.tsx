'use client'

import { useEffect, useRef, useState } from 'react'

import { CARD } from '@/components/Checkout/CheckoutStepLayout'

import { ForgotPasswordForm } from './ForgotPasswordForm'
import { usePendingSignUp } from './pendingSignUp'
import { SignInForm } from './SignInForm'
import { SignUpForm } from './SignUpForm'

/** Texto para a cliente (aprovado pelo dono: D-0052). */
export const GATE_COPY = {
  intro: 'Para finalizar a compra, entre na sua conta ou crie uma. Seu carrinho continua o mesmo.',
} as const

type View = 'entrar' | 'criar' | 'esqueci'

/**
 * A conta dentro do checkout (D-0036, passo 3.6.3): sem login, a Entrega mostra este bloco no
 * lugar do formulário. "Entrar", "Criar conta" (com o código) e "Esqueci a senha" trocam no
 * mesmo lugar, sem sair da página. Depois de entrar, a junção do carrinho e a página aberta de
 * novo em `redirect` (`useFinishSignIn`): a Entrega segue com o e-mail da conta.
 *
 * `intro`: a frase de cima, quando o bloco aparece por outro motivo (a sessão que acabou).
 *
 * O e-mail já digitado numa vista abre preenchido na seguinte, lido do campo na hora da troca
 * (também o que o navegador preencheu sozinho). Sem o campo na tela, o e-mail que ela enviou: o
 * do cadastro que espera o código e o do link pedido. Só o e-mail: a senha nunca segue.
 *
 * Com um cadastro esperando o código nesta aba (`pendingSignUp`, a página recarregada no passo do
 * código), abre no "Criar conta", que volta a esse passo.
 */
export function AccountGate({
  redirect,
  intro = GATE_COPY.intro,
}: {
  redirect: string
  intro?: string
}) {
  // A vista que a cliente escolheu; sem escolha, a da aba.
  const [chosen, setChosen] = useState<View | null>(null)
  // Aberto no "Criar conta" pela aba, fica nele depois que o guardado sai ("Corrigir o e-mail").
  const [resumed, setResumed] = useState(false)
  const pending = usePendingSignUp()
  if (pending && !resumed) setResumed(true)
  const view = chosen ?? (resumed ? 'criar' : 'entrar')
  const [email, setEmail] = useState('')
  const box = useRef<HTMLDivElement>(null)
  // A vista escolhida: o foco vai ao título dela (o leitor de tela o lê); não na que a página abre
  // (nem quando o StrictMode roda o efeito de novo, com a mesma vista).
  const shown = useRef(chosen)
  useEffect(() => {
    if (shown.current === chosen) return
    shown.current = chosen
    box.current?.querySelector<HTMLElement>('h2')?.focus()
  }, [chosen])

  const to = (next: View) => ({
    onClick: () => {
      const field = box.current?.querySelector<HTMLInputElement>('input[type="email"]')
      if (field) setEmail(field.value)
      // O passo do código não tem o campo: vale o e-mail do cadastro. O "link enviado" também
      // não: o "Esqueci" já avisou o dele (`onSent`).
      else if (pending) setEmail(pending.email)
      setChosen(next)
    },
  })
  return (
    <div ref={box} className={CARD} data-slot="account-gate">
      <p className="mb-4.5 text-sm text-pretty text-texto-secundario">{intro}</p>
      {view === 'entrar' ? (
        <SignInForm
          titleAs="h2"
          redirect={redirect}
          idPrefix="checkout-entrar"
          startEmail={email}
          links={{ signUp: to('criar'), forgot: to('esqueci') }}
        />
      ) : null}
      {view === 'criar' ? (
        <SignUpForm
          titleAs="h2"
          redirect={redirect}
          idPrefix="checkout-cadastro"
          startEmail={email}
          links={{ signIn: to('entrar'), forgot: to('esqueci') }}
        />
      ) : null}
      {view === 'esqueci' ? (
        <ForgotPasswordForm
          titleAs="h2"
          idPrefix="checkout-esqueci"
          startEmail={email}
          onSent={setEmail}
          links={{ signIn: to('entrar') }}
        />
      ) : null}
    </div>
  )
}
