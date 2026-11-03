import localFont from 'next/font/local'

/** Fontes self-host (docs/design.md, Identidade 5). Proveniência: src/fonts/FONTES.md. */
export const inter = localFont({
  src: '../../fonts/InterVariable-4.1.woff2',
  variable: '--fonte-inter',
  weight: '100 900',
  display: 'swap',
})

export const lora = localFont({
  src: '../../fonts/Lora-wght-3.021.woff2',
  variable: '--fonte-lora',
  weight: '400 700',
  display: 'swap',
  adjustFontFallback: 'Times New Roman',
})
