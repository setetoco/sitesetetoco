'use client'

import { RefreshRouteOnSave } from '@payloadcms/live-preview-react'
import { useRouter } from 'next/navigation'

/**
 * Recarrega a rota quando o painel salva o documento em pré-visualização. O painel
 * abre a pré-visualização por caminho relativo (`generatePreviewPath`): ele e a
 * página têm o mesmo endereço, com ou sem `www`. Com um endereço fixo, a mensagem
 * de outro endereço seria descartada e a pré-visualização não atualizaria.
 */
export default function RefreshOnSave() {
  const router = useRouter()
  return <RefreshRouteOnSave refresh={router.refresh} serverURL={window.location.origin} />
}
