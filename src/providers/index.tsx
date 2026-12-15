import { AuthProvider } from '@/providers/Auth'
import { EcommerceProvider } from '@payloadcms/plugin-ecommerce/client/react'
import { mercadoPagoAdapterClient } from '@/payments/mercadopago/adapterClient'
import React from 'react'

import { CartJoinWatch } from '@/components/Cart/CartJoinWatch'
import { PurchasedCartWatch } from '@/components/Cart/PurchasedCartWatch'
import { Toaster } from '@/components/ui/sonner'
import { cartFetchQuery } from '@/lib/cart/lines'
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
          api={{ cartsFetchQuery: cartFetchQuery }}
          paymentMethods={[mercadoPagoAdapterClient()]}
        >
          <CartJoinWatch />
          <PurchasedCartWatch>{children}</PurchasedCartWatch>
        </EcommerceProvider>
      </AuthProvider>
    </>
  )
}
