import type { Metadata } from 'next'

import { NOINDEX } from '@/lib/catalog/pageSetup'

import { LogoutPage } from './LogoutPage'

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
