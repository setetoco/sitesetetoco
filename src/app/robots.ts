import type { MetadataRoute } from 'next'

import { getServerSideURL } from '@/utilities/getURL'

/**
 * robots.txt da loja (só funciona aqui, na raiz de `src/app`). Fecha o painel, a API e as rotas
 * internas (`/next/*`: pré-visualização e seed). As telas pessoais (carrinho, checkout, conta)
 * não entram aqui: saem do Google pelo `noindex` delas, que o robô só lê se puder abrir a página.
 * O sitemap entra com a P-1801 (etapa 18).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/admin', '/api/', '/next/'] },
    host: getServerSideURL(),
  }
}
