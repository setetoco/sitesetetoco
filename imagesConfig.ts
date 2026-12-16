// O otimizador de imagem do Next (`/_next/image`), ligado no next.config.ts (P-1718).
// Prova: tests/int/images-config.int.spec.ts; vitrine igual no perf e no e2e do PC.
import type { NextConfig } from 'next'

type Images = NonNullable<NextConfig['images']>

/**
 * Lista fechada do que o otimizador busca e transforma. As fotos da loja vão pelo `CldImage`, cujo
 * loader monta a URL direto no CDN do Cloudinary e nunca passa por aqui. Pelo otimizador passam:
 * - só fora de produção, `/api/media/file/**` (as demos de falha da vitrine; a foto sem
 *   `publicId` do components/Media do exemplo sai na etapa 13 com ele, P-1309) e
 *   `/design-system/**` (a foto de exemplo da vitrine; em produção a página dá 404). Em produção
 *   a rota `/api/media/file` não serve nada (P-1724), então nenhum caminho da loja passa (o Next
 *   junta sozinho só as imagens importadas no código, `/_next/static/media/**`). A lista fica
 *   vazia, nunca ausente: sem ela, o Next aceita qualquer caminho local;
 * - o Cloudinary da loja, só as fotos enviadas (`/image/upload/`): nunca a busca de imagem de
 *   fora (`/image/fetch/`), que gastaria a cota buscando o que um visitante escolhe.
 * O próprio domínio por URL completa ficou de fora: era um caminho para qualquer rota da loja.
 *
 * Sem redirecionamento (a origem nunca redireciona; um redirecionamento sairia da lista), teto da
 * foto de origem igual ao do envio pelo painel e teto do cache em disco (o padrão é metade do
 * disco livre). O limite de pedidos por IP do `/_next/image` fica na CDN da hospedagem
 * (etapa 23). Os tamanhos (`deviceSizes`, `imageSizes`) seguem os padrões: o `CldImage` monta o
 * `srcset` das fotos com eles, e mudá-los mudaria a vitrine.
 */
export function imagesConfig(env: { NODE_ENV?: string; CLOUDINARY_CLOUD_NAME?: string }): Images {
  const production = env.NODE_ENV === 'production'
  const cloud = env.CLOUDINARY_CLOUD_NAME?.trim()
  return {
    localPatterns: production
      ? []
      : [
          { pathname: '/api/media/file/**', search: '' },
          { pathname: '/design-system/**', search: '' },
        ],
    // Sem a nuvem configurada, nada de fora (nunca um nome de reserva, que alguém registraria).
    remotePatterns: cloud
      ? [
          {
            protocol: 'https',
            hostname: 'res.cloudinary.com',
            port: '',
            pathname: `/${cloud}/image/upload/**`,
            search: '',
          },
        ]
      : [],
    qualities: [90, 100],
    maximumRedirects: 0,
    // Igual ao teto do envio de foto pelo painel (MAX_UPLOAD_BYTES em src/lib/http/apiGuard.ts).
    maximumResponseBody: 10 * 1_048_576,
    maximumDiskCacheSize: 500_000_000,
  }
}
