import { AuthProvider } from '@/providers/Auth'
import { EcommerceProvider } from '@payloadcms/plugin-ecommerce/client/react'
import { mercadoPagoAdapterClient } from '@/payments/mercadopago/adapterClient'
import React from 'react'

import { Toaster } from '@/components/ui/sonner'
import { currenciesConfig } from '@/lib/locale'

export const Providers: React.FC<{
  children: React.ReactNode
}> = ({ children }) => {
  return (
    <>
      <AuthProvider>
        <Toaster />
        <EcommerceProvider
          enableVariants={true}
          currenciesConfig={currenciesConfig}
          api={{
            cartsFetchQuery: {
              depth: 2,
              populate: {
                // priceInBRL: preço de cada linha no mini-carrinho (só exibição; o servidor recalcula).
                products: {
                  slug: true,
                  title: true,
                  gallery: true,
                  inventory: true,
                  priceInBRL: true,
                },
                variants: {
                  title: true,
                  inventory: true,
                  priceInBRL: true,
                  // options: acha a foto da variação na galeria do produto (mini-carrinho).
                  options: true,
                },
              },
            },
          }}
          paymentMethods={[mercadoPagoAdapterClient()]}
        >
          {children}
        </EcommerceProvider>
      </AuthProvider>
    </>
  )
}
