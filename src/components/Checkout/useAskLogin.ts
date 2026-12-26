'use client'

import { useRouter } from 'next/navigation'
import { useCallback } from 'react'

import { useAuth } from '@/providers/Auth'

/**
 * A sessão caiu com a cliente no Pagamento: a conta sai da memória (o cabeçalho e a guarda a veem fora) e a
 * Entrega pede o login, com o mesmo carrinho (P-1151).
 */
export function useAskLogin(): () => void {
  const { setUser } = useAuth()
  const router = useRouter()
  return useCallback(() => {
    setUser(null)
    router.push('/checkout/entrega')
  }, [setUser, router])
}
