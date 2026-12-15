import type { Metadata } from 'next'

import { NOINDEX } from '@/lib/catalog/pageSetup'

import { LogoutPage } from './LogoutPage'

/**
 * Na hora, a cada pedido: o nonce da CSP rígida (`src/lib/csp.ts`) só entra nos scripts de uma
 * página renderizada agora (guia de CSP do Next).
 */
export const dynamic = 'force-dynamic'

export default function Logout() {
  return (
    <div className="container py-12">
      <div className="mx-auto max-w-lg">
        <LogoutPage />
      </div>
    </div>
  )
}

export const metadata: Metadata = {
  // Página pessoal: fora do Google.
  robots: NOINDEX,
  title: 'Sair da conta',
}
