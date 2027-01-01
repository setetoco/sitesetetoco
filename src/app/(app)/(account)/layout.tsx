import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import { headers as getHeaders } from 'next/headers.js'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { AccountNav } from '@/components/AccountNav'
import { NOINDEX } from '@/lib/catalog/pageSetup'
import { PageOwner } from '@/providers/Auth/PageOwner'

/** Conta e pedidos: páginas pessoais, fora do Google (vale para todas as filhas). */
export const metadata: Metadata = { robots: NOINDEX }

export default async function AccountLayout({ children }: { children: ReactNode }) {
  const headers = await getHeaders()
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers })

  return (
    <div>
      {/* Também aqui, além das páginas: o pedido não encontrado não passa por elas. Antes delas: a
          tela da página, montada depois, é a que vale. */}
      {user && <PageOwner account={user.id} />}
      {/* Sem aviso tirado do endereço da página: na conta, só a loja escreve avisos (P-1302). */}
      <div className="container mt-8 pb-8 flex flex-col gap-6 md:mt-16 md:flex-row md:gap-8">
        {/* No celular, o menu da conta numa fileira acima do conteúdo; a partir de `md`, ao lado. */}
        {user && <AccountNav layout="row" className="md:hidden print:hidden" />}
        {user && <AccountNav className="hidden max-w-62 shrink-0 grow md:block print:hidden" />}

        <div className="flex min-w-0 grow flex-col gap-12">{children}</div>
      </div>
    </div>
  )
}
