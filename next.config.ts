import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(__filename)
import { redirects } from './redirects'
import { distDirFor } from './distDir'
import { securityHeaders } from './securityHeaders'

const NEXT_PUBLIC_SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'

const nextConfig: NextConfig = {
  // `.next`; o e2e usa a sua (P-2005, distDir.ts)
  distDir: distDirFor(process.env.E2E_DIST_DIR),
  env: {
    // The cloud name is public (it is part of every image URL); next-cloudinary needs it in the browser.
    // Fixado no build: trocar a nuvem exige novo `pnpm build`.
    NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
  },
  images: {
    localPatterns: [
      // Demo de falha da vitrine e foto sem publicId no components/Media do exemplo (a mídia real
      // vem do Cloudinary); sai na etapa 13 com components/Media (P-1309 em docs/02-planejamento/pendencias.md).
      {
        pathname: '/api/media/file/**',
      },
      // foto de exemplo da vitrine /design-system (ilustração, sem dado real)
      {
        pathname: '/design-system/**',
      },
    ],
    qualities: [90, 100],
    remotePatterns: [
      // Só a nuvem da loja. Hoje nada passa URL do Cloudinary ao loader padrão do next/image (o
      // único que confere esta lista): foto com publicId vai pelo CldImage (StoreImage e
      // components/Media), cujo loader monta a URL direto no CDN. Fica por segurança; rever na
      // faxina da etapa 13.
      {
        hostname: 'res.cloudinary.com',
        protocol: 'https',
        pathname: `/${process.env.CLOUDINARY_CLOUD_NAME ?? ''}/**`,
      },
      ...[NEXT_PUBLIC_SERVER_URL /* 'https://example.com' */].map((item) => {
        const url = new URL(item)

        return {
          hostname: url.hostname,
          protocol: url.protocol.replace(':', '') as 'http' | 'https',
        }
      }),
    ],
  },
  experimental: {
    // 404 de endereço que não casa com rota nenhuma: com duas root layouts ((app) e
    // (payload)), o caminho do Next 16 é o `app/global-not-found.tsx` (docs: not-found.md)
    globalNotFound: true,
    // CSS dentro do HTML (<style>), só no build de produção: num celular lento o 1º desenho
    // não espera mais o arquivo de estilos dividir a banda com fontes, foto e JS (P-1101,
    // decisão do dono 09/12/2026). Custo: quem volta baixa os estilos de novo em cada página.
    inlineCss: true,
  },
  // O withPayload mandaria `X-Powered-By: Next.js, Payload`: não contar o que roda por trás.
  poweredByHeader: false,
  reactStrictMode: true,
  redirects,
  // Checkout sem cache (docs/historico/superpowers/specs/2026-11-16-checkout-design.md, "Telas" 11):
  // `/checkout` e tudo abaixo. No build a Entrega é pré-renderizada e sairia com `s-maxage`;
  // o cabeçalho daqui vence (prova: tests/perf/checkout-cache.prod.spec.ts).
  headers: async () => [
    {
      source: '/:path*',
      headers: securityHeaders(process.env.NODE_ENV === 'production'),
    },
    {
      source: '/checkout/:path*',
      headers: [{ key: 'Cache-Control', value: 'no-store' }],
    },
  ],
  turbopack: {
    root: path.resolve(dirname),
  },
}

export default withPayload(nextConfig)
