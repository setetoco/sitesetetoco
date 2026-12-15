import type { Metadata } from 'next'

import { signedInOrLogin } from '@/components/Account/pageSetup'
import { ACCOUNT_NAV_COPY } from '@/components/AccountNav/copy'
import { AddressListing } from '@/components/addresses/AddressListing'
import { CreateAddressModal } from '@/components/addresses/CreateAddressModal'

/** Endereços da conta. Sem login, "Entrar" e volta para cá. */
export default async function AddressesPage() {
  await signedInOrLogin('/account/addresses')

  return (
    <div className="border p-8 rounded-lg bg-primary-foreground">
      <h1 className="text-3xl font-medium mb-8">{ACCOUNT_NAV_COPY.addresses}</h1>

      <div className="mb-8">
        <AddressListing />
      </div>

      <CreateAddressModal />
    </div>
  )
}

// Fora do Google pelo layout da conta (NOINDEX).
export const metadata: Metadata = { title: ACCOUNT_NAV_COPY.addresses }
