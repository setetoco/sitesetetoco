import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import { AdminBar } from '@/components/AdminBar'
import { CheckoutFooter } from '@/components/Checkout/CheckoutFooter'
import { CheckoutHeader } from '@/components/Checkout/CheckoutHeader'
import { Footer } from '@/components/Footer'
import { Header } from '@/components/Header'
import { LivePreviewListener } from '@/components/LivePreviewListener'
import { StoreChrome } from '@/components/StoreChrome'
import { Providers } from '@/providers'
import { brand } from '@/lib/brand'
import { getServerSideURL } from '@/utilities/getURL'
import { mergeOpenGraph } from '@/utilities/mergeOpenGraph'
import { fonteTexto, fonteTitulo } from './fonts'
import { icons } from './siteMetadata'
import './globals.css'

export { viewport } from './siteMetadata'

export const metadata: Metadata = {
  metadataBase: new URL(getServerSideURL()),
  title: { default: brand.name, template: `%s | ${brand.name}` },
  description: brand.positioning,
  // Padrão de compartilhamento (marca, idioma); a página que tem o seu troca o bloco inteiro.
  openGraph: mergeOpenGraph(),
  icons,
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html className={`${fonteTexto.variable} ${fonteTitulo.variable}`} lang="pt-BR">
      <body>
        <Providers>
          <LivePreviewListener />
          {/* O link de pular vem primeiro no Tab, antes até da barra do admin. */}
          <a
            href="#conteudo"
            className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-pular-conteudo focus:rounded-controle focus:bg-superficie-cartao focus:px-4 focus:py-3 focus:font-semiforte focus:text-acao-primaria focus:shadow-sobreposto"
          >
            Ir para o conteúdo
          </a>
          <AdminBar />
          <StoreChrome
            header={<Header />}
            footer={<Footer />}
            checkoutHeader={<CheckoutHeader />}
            checkoutFooter={<CheckoutFooter />}
          >
            {children}
          </StoreChrome>
        </Providers>
      </body>
    </html>
  )
}
