'use client'

import type { User } from '@/payload-types'

import React, { createContext, use, useCallback, useEffect, useRef, useState } from 'react'

type AuthContext = {
  login: (args: { email: string; password: string }) => Promise<User>
  logout: () => Promise<void>
  setUser: (user: User | null) => void
  /** `undefined` enquanto confere; `null` para o visitante. */
  user?: User | null
}

const Context = createContext({} as AuthContext)

const JSON_HEADERS = { 'Content-Type': 'application/json' }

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
      const res = await fetch('/api/users/login', {
        body: JSON.stringify({ email, password }),
        credentials: 'include',
        headers: JSON_HEADERS,
        method: 'POST',
      })
      if (!res.ok) throw new Error('Falha ao entrar')
      const { user: loggedIn } = (await res.json()) as { user: User }
      setUser(loggedIn)
      return loggedIn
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
