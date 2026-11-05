import type { Metadata } from 'next'

import NotFound from './(app)/not-found'
import { fonteTexto, fonteTitulo } from './(app)/fonts'
import { icons } from './(app)/siteMetadata'
import { brand } from '@/lib/brand'
import './(app)/globals.css'

export { viewport } from './(app)/siteMetadata'

/**
 * 404 de endereço que não casa com rota nenhuma. O app tem duas root layouts
 * (`(app)` e `(payload)`), então não existe `app/not-found` para compor: o
 * Next pede este arquivo (`experimental.globalNotFound`, next.config.ts), que
 * pula as layouts e por isso traz o próprio <html>, fontes e estilo. O conteúdo
 * é o mesmo 404 da loja (src/app/(app)/not-found.tsx). Atenção: este arquivo
 * entra no bundle de TODAS as rotas (inclusive o painel); o `globals.css` daqui
 * divide o chunk com o `@font-face` do `next/font`, e por isso o /admin pré-carrega
 * Inter e Lora (ver task-15-report, Fix round 1).
 */
export const metadata: Metadata = {
  title: `Página não encontrada | ${brand.name}`,
  description: brand.positioning,
  icons,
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
