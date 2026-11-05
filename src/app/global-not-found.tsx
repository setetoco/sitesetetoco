import type { Metadata, Viewport } from 'next'

import NotFound from './(app)/not-found'
import { fonteTexto, fonteTitulo } from './(app)/fonts'
import { THEME_COLOR } from './(app)/themeColor.generated'
import { brand } from '@/lib/brand'
import './(app)/globals.css'

/**
 * 404 de endereço que não casa com rota nenhuma. O app tem duas root layouts
 * (`(app)` e `(payload)`), então não existe `app/not-found` para compor: o
 * Next pede este arquivo (`experimental.globalNotFound`, next.config.ts), que
 * pula as layouts e por isso traz o próprio <html>, fontes e estilo. O conteúdo
 * é o mesmo 404 da loja (src/app/(app)/not-found.tsx).
 */
export const metadata: Metadata = {
  title: `Página não encontrada | ${brand.name}`,
  description: brand.positioning,
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: { url: '/apple-icon.png', sizes: '180x180' },
  },
}

export const viewport: Viewport = {
  themeColor: THEME_COLOR,
  colorScheme: 'light',
}

export default function GlobalNotFound() {
  return (
    <html className={`${fonteTexto.variable} ${fonteTitulo.variable}`} lang="pt-BR">
      <body>
        <main id="conteudo">
          <NotFound />
        </main>
      </body>
    </html>
  )
}
