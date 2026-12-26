'use client'

import { type AccountOutcome, postAccount } from '@/components/Account/accountApi'
import { noteAccountChange, postSignOut } from '@/components/Account/signOutRequest'
import type { User } from '@/payload-types'

import React, { createContext, use, useCallback, useEffect, useRef, useState } from 'react'

import { useStoredPageGuard } from './useStoredPageGuard'

/** Texto para a cliente (aprovado pelo dono: D-0052). */
export const LOGIN_REFUSED = 'E-mail ou senha incorretos. Confira e tente de novo.'

type AuthContext = {
  /**
   * Entra na conta. Nunca lança: a recusa (`LOGIN_REFUSED`, a mesma para e-mail sem conta, senha
   * errada e conta por confirmar), o limite e a rede vêm como a mensagem para a tela.
   */
  login: (args: { email: string; password: string }) => Promise<AccountOutcome<User>>
  /**
   * Sai da conta (`POST /conta/sair`, que vence o cookie de login): `signedOut`, ou `alreadyOut`
   * quando não havia o cookie; nos dois, a loja vira visitante. Rede ou servidor fora: lança, e
   * a conta continua.
   */
  logout: () => Promise<'signedOut' | 'alreadyOut'>
  setUser: (user: User | null) => void
  /** `undefined` enquanto confere; `null` para o visitante. */
  user?: User | null
}

const Context = createContext({} as AuthContext)

/** A conta da resposta do login (e da nova senha): só com o `id`. */
export const userOf = (body: unknown): User | undefined => {
  const user = (body as { user?: unknown } | null)?.user as User | undefined
  return user && (typeof user.id === 'number' || typeof user.id === 'string') ? user : undefined
}

/** A espera antes de cada nova leitura do `/me` que falhou (rede, limite, servidor fora). */
export const ME_RETRY_MS = [1_000, 3_000] as const

/**
 * Quem está logado, lido uma vez de `/api/users/me` (a leitura que falha é tentada de novo,
 * `ME_RETRY_MS`; enquanto isso, `undefined`, "conferindo"). Caminhos relativos: a chamada sai da mesma
 * origem da página, e o cookie de login vai junto (com `www` × sem `www`, um endereço absoluto
 * mudaria a origem). As telas mostram a própria mensagem: o texto dos erros lançados aqui não
 * chega ao cliente.
 */
export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUserState] = useState<User | null>()
  // O servidor disse quem está logado, ou a loja decidiu aqui: só então `null` é visitante de verdade.
  const confirmed = useRef(false)
  useStoredPageGuard(user, confirmed)
  // Login, saída ou troca feita aqui vencem a 1ª leitura do `/me` ainda a caminho
  // (servidor frio): a resposta velha não apaga quem acabou de entrar.
  const decided = useRef(false)
  // A conta de agora: mudar o nome ou o e-mail dela não é trocar de conta.
  const current = useRef<User['id'] | null>(null)
  const setUser = useCallback((next: User | null) => {
    decided.current = true
    confirmed.current = true
    if (!next || next.id !== current.current) noteAccountChange()
    current.current = next?.id ?? null
    setUserState(next)
  }, [])

  const login = useCallback<AuthContext['login']>(
    async ({ email, password }) => {
      const outcome = await postAccount<User>(
        '/api/users/login',
        { email, password },
        { refused: LOGIN_REFUSED, read: userOf },
      )
      if (outcome.ok) setUser(outcome.data)
      return outcome
    },
    [setUser],
  )

  const logout = useCallback<AuthContext['logout']>(async () => {
    // A rota da loja, não o `/api/users/logout` do Payload: ela sempre vence o cookie de login,
    // também quando o servidor não acha a conta nele (`src/app/(app)/conta/sair/route.ts`).
    const res = await postSignOut()
    const status = res.ok
      ? ((await res.json().catch(() => null)) as { status?: unknown } | null)?.status
      : null
    if (status !== 'signedOut' && status !== 'alreadyOut') throw new Error('Falha ao sair')
    setUser(null)
    return status
  }, [setUser])

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const fetchMe = async (attempt: number) => {
      try {
        const res = await fetch('/api/users/me', { credentials: 'include', method: 'GET' })
        if (res.ok) {
          const me = ((await res.json()) as { user?: User | null }).user
          confirmed.current = true
          if (active && !decided.current) {
            current.current = me?.id ?? null
            setUserState(me ?? null)
          }
          return
        }
      } catch {
        // Sem rede: tenta de novo abaixo; nada a mostrar nem a lançar.
      }
      if (!active || decided.current) return
      // A leitura falhou (rede, limite, servidor): quem tem conta não pode virar visitante por
      // isso (o checkout trocaria a Entrega pelo login). Até o fim das novas tentativas, segue
      // "conferindo"; depois, visitante.
      const wait = ME_RETRY_MS[attempt]
      if (wait === undefined) setUserState(null)
      else timer = setTimeout(() => void fetchMe(attempt + 1), wait)
    }
    void fetchMe(0)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [])

  return <Context value={{ login, logout, setUser, user }}>{children}</Context>
}

export const useAuth = (): AuthContext => use(Context)
