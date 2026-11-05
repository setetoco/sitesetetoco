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
      // Só o demo de falha da vitrine usa (a mídia real vem do Cloudinary); sai na etapa 8 com components/Media.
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
      // Só a nuvem da loja: o CartModal do exemplo ainda usa next/image com a URL do Cloudinary (sai na etapa 9).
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
