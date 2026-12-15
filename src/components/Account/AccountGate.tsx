'use client'

import { useEffect, useRef, useState } from 'react'

import { CARD } from '@/components/Checkout/CheckoutStepLayout'

import { ForgotPasswordForm } from './ForgotPasswordForm'
import { SignInForm } from './SignInForm'
import { SignUpForm } from './SignUpForm'

/** Texto para a cliente (lote da parte 3, para o dono). */
export const GATE_COPY = {
  intro: 'Para finalizar a compra, entre na sua conta ou crie uma. Seu carrinho continua o mesmo.',
} as const

type View = 'entrar' | 'criar' | 'esqueci'

/**
 * A conta dentro do checkout (D-0036, passo 3.6.3): sem login, a Entrega mostra este bloco no
 * lugar do formulário. "Entrar", "Criar conta" (com o código) e "Esqueci a senha" trocam no
 * mesmo lugar, sem sair da página. Depois de entrar, a junção do carrinho e a página aberta de
 * novo em `redirect` (`useFinishSignIn`): a Entrega segue com o e-mail da conta.
 */
export function AccountGate({ redirect }: { redirect: string }) {
  const [view, setView] = useState<View>('entrar')
  const box = useRef<HTMLDivElement>(null)
  // A vista nova: o foco vai ao título dela (o leitor de tela o lê); não na 1ª (nem quando o
  // StrictMode roda o efeito de novo, com a mesma vista).
  const shown = useRef(view)
  useEffect(() => {
    if (shown.current === view) return
    shown.current = view
    box.current?.querySelector<HTMLElement>('h2')?.focus()
  }, [view])

  const to = (next: View) => ({ onClick: () => setView(next) })
  return (
    <div ref={box} className={CARD} data-slot="account-gate">
      <p className="mb-4.5 text-sm text-pretty text-texto-secundario">{GATE_COPY.intro}</p>
      {view === 'entrar' ? (
        <SignInForm
          titleAs="h2"
          redirect={redirect}
          idPrefix="checkout-entrar"
          links={{ signUp: to('criar'), forgot: to('esqueci') }}
        />
      ) : null}
      {view === 'criar' ? (
        <SignUpForm
          titleAs="h2"
          redirect={redirect}
          idPrefix="checkout-cadastro"
          links={{ signIn: to('entrar') }}
        />
      ) : null}
      {view === 'esqueci' ? (
        <ForgotPasswordForm
          titleAs="h2"
          idPrefix="checkout-esqueci"
          links={{ signIn: to('entrar') }}
        />
      ) : null}
    </div>
  )
}
