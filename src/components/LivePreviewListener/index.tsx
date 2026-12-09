'use client'

import dynamic from 'next/dynamic'
import { useSyncExternalStore } from 'react'

const subscribeNothing = () => () => {}

/** A página está dentro de uma moldura (a pré-visualização ao vivo do painel)? */
const inFrame = () => window.self !== window.top

// Só a pré-visualização baixa o ouvinte; fora dela, ele recarregaria a página à toa ao montar.
const RefreshOnSave = dynamic(() => import('./RefreshOnSave'), { ssr: false })

/**
 * Pré-visualização ao vivo do painel: a página aberta na moldura do admin se atualiza a cada
 * salvamento. Para o visitante (fora da moldura), nada.
 */
export function LivePreviewListener() {
  const framed = useSyncExternalStore(subscribeNothing, inFrame, () => false)
  return framed ? <RefreshOnSave /> : null
}
