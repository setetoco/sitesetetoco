import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(__filename)
import { redirects } from './redirects'

const NEXT_PUBLIC_SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'

const nextConfig: NextConfig = {
  env: {
    // The cloud name is public (it is part of every image URL); next-cloudinary needs it in the browser.
    // Fixado no build: trocar a nuvem exige novo `pnpm build`.
    NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
  },
  // Temporarily required on Windows until Next.js fixes Turbopack Sass resolution.
  // See: https://github.com/vercel/next.js/issues/86431
  sassOptions: {
    loadPaths: ['./node_modules/@payloadcms/ui/dist/scss/'],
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
  },
  reactStrictMode: true,
  redirects,
  // Checkout sem cache (docs/historico/superpowers/specs/2026-11-16-checkout-design.md, "Telas" 11):
  // `/checkout` e tudo abaixo. No build a Entrega é pré-renderizada e sairia com `s-maxage`;
  // o cabeçalho daqui vence (prova: tests/perf/checkout-cache.prod.spec.ts).
  headers: async () => [
    {
      source: '/checkout/:path*',
      headers: [{ key: 'Cache-Control', value: 'no-store' }],
    },
  ],
  webpack: (webpackConfig) => {
    webpackConfig.resolve.extensionAlias = {
      '.cjs': ['.cts', '.cjs'],
      '.js': ['.ts', '.tsx', '.js', '.jsx'],
      '.mjs': ['.mts', '.mjs'],
    }

    return webpackConfig
  },
  turbopack: {
    root: path.resolve(dirname),
  },
}

export default withPayload(nextConfig)
