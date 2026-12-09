import type { Metadata, Viewport } from 'next'

import { THEME_COLOR } from './themeColor.generated'

/**
 * Ícones e viewport da loja: a layout e o 404 global (src/app/global-not-found.tsx,
 * que pula a layout) usam os mesmos. Arquivos gerados por `pnpm brand` (scripts/brand/generate.ts).
 */
export const icons: Metadata['icons'] = {
  icon: [
    { url: '/favicon.ico', sizes: '16x16 32x32 48x48' },
    { url: '/icon.svg', type: 'image/svg+xml' },
  ],
  apple: { url: '/apple-icon.png', sizes: '180x180' },
}

export const viewport: Viewport = {
  themeColor: THEME_COLOR,
  colorScheme: 'light',
}

/** Título da aba do 404 da loja (o modelo do layout completa "| <loja>"). */
export const NOT_FOUND_TITLE = 'Página não encontrada'
