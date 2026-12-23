import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(__filename)
import { redirects } from './redirects'
import { distDirFor } from './distDir'
import { imagesConfig } from './imagesConfig'
import { securityHeaders } from './securityHeaders'

const nextConfig: NextConfig = {
  // `.next`; o e2e usa a sua (P-2005, distDir.ts)
  distDir: distDirFor(process.env.E2E_DIST_DIR),
  env: {
    // The cloud name is public (it is part of every image URL); next-cloudinary needs it in the browser.
    // Fixado no build: trocar a nuvem exige novo `pnpm build`.
    NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
  },
  // Lista fechada e tetos do otimizador de imagem (P-1718): imagesConfig.ts.
  images: imagesConfig(process.env),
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
  // `/checkout` e tudo abaixo. As telas já saem a cada pedido (`force-dynamic` em
  // checkout/layout.tsx); este cabeçalho garante o `no-store` mesmo se uma voltar a ser gerada no
  // build (que ele vence o do Next: tests/perf/checkout-cache.prod.spec.ts).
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
