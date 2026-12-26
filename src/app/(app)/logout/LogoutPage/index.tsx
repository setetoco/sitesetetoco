'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'

import { AccountLinkTo, AccountStatus, AccountTitle } from '@/components/Account/parts'
import { signOutRequest } from '@/components/Account/signOutRequest'
import { useSignOut } from '@/components/Account/useSignOut'
import { Button } from '@/components/ui/button'

/** Textos para a cliente (aprovados pelo dono: D-0052). */
export const LOGOUT_COPY = {
  title: 'Sair da conta',
  ask: 'Quer sair da sua conta neste aparelho?',
  confirm: 'Sair da conta',
  leaving: 'Saindo da sua conta…',
  signedOut: 'Você saiu da sua conta.',
  alreadyOut: 'Você já tinha saído da sua conta.',
  failed: 'Não foi possível sair da sua conta agora. Tente de novo.',
  retry: 'Tentar de novo',
  shop: 'Continuar comprando',
  signIn: 'Entrar de novo',
} as const

type State = 'opening' | 'ask' | 'leaving' | 'signedOut' | 'alreadyOut' | 'failed'

/**
 * A tela de saída (P-1143, P-1317, D-0052). Aberta pelo "Sair" do menu da conta
 * (`requestSignOut`), sai ao abrir (`useSignOut`, uma vez, também no StrictMode do `next dev`);
 * aberta por um link (outro site, favorito), pergunta e sai só com o clique. Diz o que houve numa
 * região viva desde o 1º render: saiu, já tinha saído, ou não saiu (rede, servidor), com "Tentar
 * de novo". Depois de sair, a vitrine ou entrar de novo.
 */
export const LogoutPage: React.FC = () => {
  const signOut = useSignOut()
  const [state, setState] = useState<State>('opening')
  const started = useRef(false)

  const leave = useCallback(() => {
    setState('leaving')
    signOut().then(setState, () => setState('failed'))
  }, [signOut])

  // Ao abrir, uma vez: o pedido do menu sai; sem ele, pergunta. O pedido mora num
  // cookie (`signOutRequest`), lido no efeito: no 1º render do servidor ele não existe.
  const open = useCallback(() => {
    if (signOutRequest()) leave()
    else setState('ask')
  }, [leave])

  useEffect(() => {
    if (started.current) return
    started.current = true
    open()
  }, [open])

  const done = state === 'signedOut' || state === 'alreadyOut'
  return (
    <div className="flex flex-col gap-4">
      <AccountTitle as="h1">{LOGOUT_COPY.title}</AccountTitle>
      <AccountStatus
        message={state === 'opening' || state === 'ask' ? '' : LOGOUT_COPY[state]}
        tone={state === 'failed' ? 'error' : 'info'}
      />
      {state === 'ask' ? (
        <div className="flex flex-col items-start gap-4">
          <p>{LOGOUT_COPY.ask}</p>
          <Button type="button" variant="primary" size="md" onClick={leave}>
            {LOGOUT_COPY.confirm}
          </Button>
        </div>
      ) : null}
      {state === 'failed' ? (
        <div>
          <Button type="button" variant="primary" size="md" onClick={leave}>
            {LOGOUT_COPY.retry}
          </Button>
        </div>
      ) : null}
      {done ? (
        <p className="flex flex-wrap gap-x-6">
          <AccountLinkTo to={{ href: '/shop' }}>{LOGOUT_COPY.shop}</AccountLinkTo>
          <AccountLinkTo to={{ href: '/login' }}>{LOGOUT_COPY.signIn}</AccountLinkTo>
        </p>
      ) : null}
    </div>
  )
}
