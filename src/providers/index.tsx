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
                products: {
                  slug: true,
                  title: true,
                  gallery: true,
                  inventory: true,
                },
                variants: {
                  title: true,
                  inventory: true,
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
