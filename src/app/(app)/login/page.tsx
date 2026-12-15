import type { Metadata } from 'next'

import {
  type AccountSearch,
  leaveIfSignedIn,
  redirectOf,
  withRedirect,
} from '@/components/Account/pageSetup'
import { SignInForm } from '@/components/Account/SignInForm'
import { NOINDEX } from '@/lib/catalog/pageSetup'

export default async function LoginPage({ searchParams }: { searchParams: AccountSearch }) {
  const redirect = await redirectOf(searchParams)
  await leaveIfSignedIn(redirect)
  return (
    <div className="container py-12">
      <div className="mx-auto max-w-lg">
        <SignInForm
          titleAs="h1"
          redirect={redirect}
          links={{
            signUp: { href: withRedirect('/create-account', redirect) },
            forgot: { href: '/forgot-password' },
          }}
        />
      </div>
    </div>
  )
}

export const metadata: Metadata = {
  // Página pessoal: fora do Google.
  robots: NOINDEX,
  title: 'Entrar',
}
