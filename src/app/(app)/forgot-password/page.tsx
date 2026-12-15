import type { Metadata } from 'next'

import { ForgotPasswordForm } from '@/components/Account/ForgotPasswordForm'
import { NOINDEX } from '@/lib/catalog/pageSetup'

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
