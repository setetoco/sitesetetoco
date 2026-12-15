'use client'

import { type AccountOutcome, postAccount } from '@/components/Account/accountApi'
import type { User } from '@/payload-types'

import React, { createContext, use, useCallback, useEffect, useRef, useState } from 'react'

/** Texto para a cliente (lote da parte 3, para o dono). */
export const LOGIN_REFUSED = 'E-mail ou senha não conferem. Confira e tente de novo.'

type AuthContext = {
  /**
   * Entra na conta. Nunca lança: a recusa (`LOGIN_REFUSED`, a mesma para e-mail sem conta, senha
   * errada e conta por confirmar), o limite e a rede vêm como a mensagem para a tela.
   */
  login: (args: { email: string; password: string }) => Promise<AccountOutcome<User>>
  logout: () => Promise<void>
  setUser: (user: User | null) => void
  /** `undefined` enquanto confere; `null` para o visitante. */
  user?: User | null
}

const Context = createContext({} as AuthContext)

const JSON_HEADERS = { 'Content-Type': 'application/json' }

/** A conta da resposta do login (e da nova senha): só com o `id`. */
export const userOf = (body: unknown): User | undefined => {
  const user = (body as { user?: unknown } | null)?.user as User | undefined
  return user && (typeof user.id === 'number' || typeof user.id === 'string') ? user : undefined
}

/**
 * Quem está logado, lido uma vez de `/api/users/me`. Caminhos relativos: a chamada sai da mesma
 * origem da página, e o cookie de login vai junto (com `www` × sem `www`, um endereço absoluto
 * mudaria a origem). As telas mostram a própria mensagem: o texto dos erros lançados aqui não
 * chega ao cliente.
 */
export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUserState] = useState<User | null>()
  // Login, saída ou troca feita aqui vencem a 1ª leitura do `/me` ainda a caminho
  // (servidor frio): a resposta velha não apaga quem acabou de entrar.
  const decided = useRef(false)
  const setUser = useCallback((next: User | null) => {
    decided.current = true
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
    const res = await fetch('/api/users/logout', {
      credentials: 'include',
      headers: JSON_HEADERS,
      method: 'POST',
    })
    if (!res.ok) throw new Error('Falha ao sair')
    setUser(null)
  }, [setUser])

  useEffect(() => {
    let active = true
    const fetchMe = async () => {
      try {
        const res = await fetch('/api/users/me', { credentials: 'include', method: 'GET' })
        const me = res.ok ? ((await res.json()) as { user?: User | null }).user : null
        if (active && !decided.current) setUserState(me ?? null)
      } catch {
        // Sem rede: segue como visitante; nada a mostrar nem a lançar.
        if (active && !decided.current) setUserState(null)
      }
    }
    void fetchMe()
    return () => {
      active = false
    }
  }, [])

  return <Context value={{ login, logout, setUser, user }}>{children}</Context>
}

export const useAuth = (): AuthContext => use(Context)
