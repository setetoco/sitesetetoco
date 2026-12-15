import type { Metadata } from 'next'

import { ResetPasswordForm } from '@/components/Account/ResetPasswordForm'
import { NOINDEX } from '@/lib/catalog/pageSetup'

/**
 * Na hora, a cada pedido: o nonce da CSP rígida (`src/lib/csp.ts`) só entra nos scripts de uma
 * página renderizada agora (guia de CSP do Next).
 */
export const dynamic = 'force-dynamic'

/**
 * A nova senha pelo link do e-mail (`/reset-password#token=…`). O token fica no `#`: não chega ao
 * servidor nem ao log; a tela o lê e o tira do endereço. Página sem script de terceiros (sem
 * Turnstile nem o do Mercado Pago): nada além da loja lê o token.
 */
export default function ResetPasswordPage() {
  return (
    <div className="container py-12">
      <div className="mx-auto max-w-lg">
        <ResetPasswordForm />
      </div>
    </div>
  )
}

export const metadata: Metadata = {
  // Página pessoal: fora do Google; o link não leva o endereço a outro site.
  robots: NOINDEX,
  referrer: 'no-referrer',
  title: 'Criar nova senha',
}
