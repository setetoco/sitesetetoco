import type { Metadata } from 'next'

import { ForgotPasswordForm } from '@/components/Account/ForgotPasswordForm'
import { NOINDEX } from '@/lib/catalog/pageSetup'

/**
 * Na hora, a cada pedido: o nonce da CSP rígida (`src/lib/csp.ts`) só entra nos scripts de uma
 * página renderizada agora (guia de CSP do Next).
 */
export const dynamic = 'force-dynamic'

export default function ForgotPasswordPage() {
  return (
    <div className="container py-12">
      <div className="mx-auto max-w-lg">
        <ForgotPasswordForm titleAs="h1" links={{ signIn: { href: '/login' } }} />
      </div>
    </div>
  )
}

export const metadata: Metadata = {
  // Página pessoal: fora do Google.
  robots: NOINDEX,
  title: 'Esqueci minha senha',
}
