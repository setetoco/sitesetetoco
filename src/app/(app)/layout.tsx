import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'

import { AdminBar } from '@/components/AdminBar'
import { Footer } from '@/components/Footer'
import { Header } from '@/components/Header'
import { LivePreviewListener } from '@/components/LivePreviewListener'
import { Providers } from '@/providers'
import { brand } from '@/lib/brand'
import { getServerSideURL } from '@/utilities/getURL'
import { fonteTexto, fonteTitulo } from './fonts'
import { THEME_COLOR } from './themeColor.generated'
import './globals.css'

export const metadata: Metadata = {
  metadataBase: new URL(getServerSideURL()),
  title: { default: brand.name, template: `%s | ${brand.name}` },
  description: brand.positioning,
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    // gerados por `pnpm brand` (scripts/brand/generate.ts)
    apple: { url: '/apple-icon.png', sizes: '180x180' },
  },
}

export const viewport: Viewport = {
  themeColor: THEME_COLOR,
  colorScheme: 'light',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html className={`${fonteTexto.variable} ${fonteTitulo.variable}`} lang="pt-BR">
      <body>
        <Providers>
          <AdminBar />
          <LivePreviewListener />

          <a
            href="#conteudo"
            className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-pular-conteudo focus:rounded-controle focus:bg-superficie-cartao focus:px-4 focus:py-3 focus:font-semiforte focus:text-acao-primaria focus:shadow-sobreposto"
          >
            Ir para o conteúdo
          </a>
          <Header />
          <main id="conteudo" tabIndex={-1} className="focus:outline-none">
            {children}
          </main>
          <Footer />
        </Providers>
      </body>
    </html>
  )
}
