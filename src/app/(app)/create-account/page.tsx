import type { Metadata } from 'next'

import {
  type AccountSearch,
  leaveIfSignedIn,
  redirectOf,
  withRedirect,
} from '@/components/Account/pageSetup'
import { SignUpForm } from '@/components/Account/SignUpForm'
import { NOINDEX } from '@/lib/catalog/pageSetup'

export default async function CreateAccountPage({ searchParams }: { searchParams: AccountSearch }) {
  const redirect = await redirectOf(searchParams)
  await leaveIfSignedIn(redirect)
  return (
    <div className="container py-12">
      <div className="mx-auto max-w-lg">
        <SignUpForm
          titleAs="h1"
          redirect={redirect}
          links={{
            signIn: { href: withRedirect('/login', redirect) },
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
  title: 'Criar conta',
}
