import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'

import { AdminBar } from '@/components/AdminBar'
import { Footer } from '@/components/Footer'
import { Header } from '@/components/Header'
import { LivePreviewListener } from '@/components/LivePreviewListener'
import { ensureStartsWith } from '@/utilities/ensureStartsWith'
import { Providers } from '@/providers'
import { brand } from '@/lib/brand'
import React from 'react'
import { inter, lora } from './fonts'
import './globals.css'

/* const { SITE_NAME, TWITTER_CREATOR, TWITTER_SITE } = process.env
const baseUrl = process.env.NEXT_PUBLIC_VERCEL_URL
  ? `https://${process.env.NEXT_PUBLIC_VERCEL_URL}`
  : 'http://localhost:3000'
const twitterCreator = TWITTER_CREATOR ? ensureStartsWith(TWITTER_CREATOR, '@') : undefined
const twitterSite = TWITTER_SITE ? ensureStartsWith(TWITTER_SITE, 'https://') : undefined
 */
/* export const metadata = {
  metadataBase: new URL(baseUrl),
  robots: {
    follow: true,
    index: true,
  },
  title: {
    default: SITE_NAME,
    template: `%s | ${SITE_NAME}`,
  },
  ...(twitterCreator &&
    twitterSite && {
      twitter: {
        card: 'summary_large_image',
        creator: twitterCreator,
        site: twitterSite,
      },
    }),
} */

export const metadata: Metadata = {
  title: { default: brand.name, template: `%s | ${brand.name}` },
  description: brand.positioning,
  icons: { icon: '/icon.svg' },
}

export const viewport: Viewport = {
  themeColor: '#faf7f1', // token superficie-base (metadado: o CSS não chega aqui)
  colorScheme: 'light',
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      className={`${inter.variable} ${lora.variable}`}
      lang="pt-BR"
      suppressHydrationWarning
    >
      <body>
        <Providers>
          <AdminBar />
          <LivePreviewListener />

          <a
            href="#conteudo"
            className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-controle focus:bg-superficie-cartao focus:px-4 focus:py-3 focus:font-semiforte focus:text-acao-primaria focus:shadow-sobreposto"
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
