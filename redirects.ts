import type { NextConfig } from 'next'

export const redirects: NextConfig['redirects'] = async () => {
  const internetExplorerRedirect = {
    destination: '/ie-incompatible.html',
    has: [
      {
        type: 'header' as const,
        key: 'user-agent',
        value: '(.*Trident.*)', // all ie browsers
      },
    ],
    permanent: false,
    source: '/:path((?!ie-incompatible.html$).*)', // all pages except the incompatibility page
  }

  // Endereço antigo do exemplo: 308 para a página da loja (o Next repassa a query).
  const oldProductRedirect = {
    source: '/products/:slug',
    destination: '/produto/:slug',
    permanent: true,
  }

  // A página "home" do painel mora na raiz: `/home` seria uma cópia sem canonical.
  const homeRedirect = { source: '/home', destination: '/', permanent: true }

  return [internetExplorerRedirect, oldProductRedirect, homeRedirect]
}
