import localFont from 'next/font/local'

/**
 * Fontes self-host (docs/04-frontend/marca.md, Identidade 6). Proveniência: src/fonts/FONTES.md.
 * Nomes neutros (texto, título): trocar a fonte é trocar o `src` aqui (e o arquivo em src/fonts/).
 */
export const fonteTexto = localFont({
  src: '../../fonts/InterVariable-4.1-latin.woff2',
  variable: '--fonte-texto',
  weight: '100 900',
  display: 'swap',
})

export const fonteTitulo = localFont({
  src: '../../fonts/Lora-wght-3.021-latin.woff2',
  variable: '--fonte-titulo',
  weight: '400 700',
  display: 'swap',
  adjustFontFallback: 'Times New Roman',
})
