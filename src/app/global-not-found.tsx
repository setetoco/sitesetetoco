import type { Metadata } from 'next'
import localFont from 'next/font/local'
import { connection } from 'next/server'

import NotFound from './(app)/not-found'
import { icons } from './(app)/siteMetadata'
import { brand } from '@/lib/brand'
import './global-not-found.css'

export { viewport } from './(app)/siteMetadata'

/**
 * 404 de endereço que não casa com rota nenhuma. O app tem duas root layouts
 * (`(app)` e `(payload)`), então não existe `app/not-found` para compor: o
 * Next pede este arquivo (`experimental.globalNotFound`, next.config.ts), que
 * pula as layouts e por isso traz o próprio <html>, fontes e estilo. O conteúdo
 * é o mesmo 404 da loja (src/app/(app)/not-found.tsx).
 *
 * Este arquivo entra no bundle de TODAS as rotas, inclusive o painel. Por isso
 * as fontes são instâncias próprias do `next/font` (mesmos arquivos e variáveis
 * de src/app/(app)/fonts.ts) com `preload: false`, e o CSS vem de
 * global-not-found.css: assim nem o `@font-face` da loja nem seu chunk de CSS
 * caem no grafo do /admin, que não pré-carrega Inter nem Lora.
 *
 * Renderizado a cada pedido (`connection`, P-1192): um endereço sem rota dentro da zona rígida da
 * CSP (`/checkout/xyz`, `/conta/xyz`) recebe o nonce do pedido (`src/proxy.ts`), e o Next o põe
 * nos scripts; estático, sem nonce, a política bloquearia todos eles (guia de CSP do Next).
 */
const fonteTexto = localFont({
  src: '../fonts/InterVariable-4.1-latin.woff2',
  variable: '--fonte-texto',
  weight: '100 900',
  display: 'swap',
  preload: false,
})

const fonteTitulo = localFont({
  src: '../fonts/Lora-wght-3.021-latin.woff2',
  variable: '--fonte-titulo',
  weight: '400 700',
  display: 'swap',
  adjustFontFallback: 'Times New Roman',
  preload: false,
})

export const metadata: Metadata = {
  title: `Página não encontrada | ${brand.name}`,
  description: brand.positioning,
  icons,
}

export default async function GlobalNotFound() {
  await connection()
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
