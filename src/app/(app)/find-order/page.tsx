import type { Metadata } from 'next'

import configPromise from '@payload-config'
import { headers as getHeaders } from 'next/headers'
import { getPayload } from 'payload'

import { FindOrderForm } from '@/components/forms/FindOrderForm'
import { NOINDEX } from '@/lib/catalog/pageSetup'

/** `/find-order` ("Acompanhar pedido"): o e-mail da conta já vem preenchido para quem entrou. */
export default async function FindOrderPage() {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: await getHeaders() })

  return (
    <div className="container py-16">
      <FindOrderForm initialEmail={user?.email} />
    </div>
  )
}

export const metadata: Metadata = {
  title: 'Acompanhar pedido',
  // Página de serviço, sem conteúdo para a busca do Google.
  robots: NOINDEX,
}
