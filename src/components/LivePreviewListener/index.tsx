'use client'

import dynamic from 'next/dynamic'
import { useSyncExternalStore } from 'react'

const subscribeNothing = () => () => {}

/**
 * A janela que abriu esta é do mesmo endereço (o painel)? Ler o `location` de uma
 * janela de outro endereço lança: outro site que abriu a loja não liga o ouvinte.
 */
const openedByPanel = () => {
  try {
    return window.opener?.location.origin === window.location.origin
  } catch {
    return false
  }
}

/**
 * A página foi aberta pela pré-visualização ao vivo do painel? Na moldura (`top` é o painel) ou
 * na janela separada do pop-out (`opener` é o painel, para onde o ouvinte manda o `ready`).
 */
const inPreview = () => window.self !== window.top || openedByPanel()

// Só a pré-visualização baixa o ouvinte; fora dela, ele recarregaria a página à toa ao montar.
const RefreshOnSave = dynamic(() => import('./RefreshOnSave'), { ssr: false })

/**
 * Pré-visualização ao vivo do painel: a página aberta na moldura ou no pop-out do admin se
 * atualiza a cada salvamento. Para o visitante, nada.
 */
export function LivePreviewListener() {
  const previewing = useSyncExternalStore(subscribeNothing, inPreview, () => false)
  return previewing ? <RefreshOnSave /> : null
}
