'use client'

import dynamic from 'next/dynamic'

import { useAuth } from '@/providers/Auth'

// Só o admin baixa o código da barra (e o pedido de usuário que ela faz).
const AdminBarContent = dynamic(() => import('./AdminBarContent'), { ssr: false })

/** Barra do painel no topo da loja, só para o admin logado. */
export function AdminBar() {
  const { user } = useAuth()
  return user?.roles?.includes('admin') ? <AdminBarContent /> : null
}
