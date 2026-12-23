/**
 * A Content Security Policy da loja (passo 4.7 do checkout, P-1704; decisão do dono, 15/12/2026):
 * rígida, com nonce, no checkout e na conta (onde há dinheiro, senha e dados pessoais); básica na
 * vitrine, que segue estática (o nonce obriga a renderizar cada página na hora). O `proxy.ts` põe
 * o cabeçalho. Sem nada de servidor: roda no proxy.
 *
 * O documento fica com a política da página que o abriu: a navegação do Next dentro do site não
 * a troca. Por isso as entradas no checkout e na conta abrem a página de novo (`<a>`, não
 * `Link`), e a política rígida vale lá dentro.
 */

/**
 * Bloqueia. Antes, só relatando (Report-Only), o teste no PC do dono (build e dev, vitrine, conta,
 * checkout com o Cartão e o Pix) deu zero violações (15/12/2026).
 */
export const CSP_HEADER = 'Content-Security-Policy'

/** O checkout, a conta, os pedidos e as telas de entrar, cadastrar, recuperar e sair. */
const STRICT =
  /^\/(?:checkout|account|orders|conta|login|create-account|forgot-password|reset-password|logout)(?:\/|$)/

export const isStrictPath = (pathname: string): boolean => STRICT.test(pathname)

/**
 * O Mercado Pago: o SDK e o formulário do cartão (iframes dos campos seguros), a identificação do
 * aparelho e o desafio do 3DS (a página do banco, servida pelo domínio do país: o Brasil e o da
 * documentação). A lista oficial de domínios não existe: o teste só relatando (15/12/2026) achou as
 * imagens da identificação do aparelho em `www.mercadolivre.com`; hoje o `test:sandbox` acusa
 * violação no cartão e no Pix, com a CSP do dev (o que falta ver: P-2425 e P-2427).
 */
const MERCADO_PAGO = [
  'https://*.mercadopago.com',
  'https://*.mercadopago.com.br',
  'https://*.mercadopago.com.ar',
  'https://*.mercadolibre.com',
  'https://*.mercadolivre.com',
  'https://*.mlstatic.com',
]
/** O anti-robô (Turnstile). */
const CLOUDFLARE = 'https://challenges.cloudflare.com'
/** As fotos dos produtos (o loader do Cloudinary monta a URL direto no CDN). */
const CLOUDINARY = 'https://res.cloudinary.com'

/**
 * A política: com `nonce`, a rígida (scripts só com o nonce e os que eles carregarem,
 * `strict-dynamic`; os de fora entram assim); sem, a básica (o inline segue: as páginas
 * estáticas não têm nonce). Estilo inline nas duas: o formulário do cartão e o CSS que o build
 * põe na página (`inlineCss`) o usam, e estilo não executa código. No dev, o `eval` que o React
 * usa para mostrar os erros (guia de CSP do Next).
 */
export function contentSecurityPolicy({ nonce, dev }: { nonce?: string; dev: boolean }): string {
  const evalInDev = dev ? ["'unsafe-eval'"] : []
  const directives: Record<string, string[]> = nonce
    ? {
        'default-src': ["'self'"],
        'script-src': ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...evalInDev],
        'style-src': ["'self'", "'unsafe-inline'"],
        'img-src': ["'self'", 'data:', 'blob:', CLOUDINARY, ...MERCADO_PAGO],
        'font-src': ["'self'", 'data:', ...MERCADO_PAGO],
        'connect-src': ["'self'", ...MERCADO_PAGO, CLOUDFLARE],
        // Qualquer site https: no desafio do 3DS, a página do banco abre dentro da moldura, em
        // domínios que mudam sem aviso (Zopa, Square). Moldura não roda script nesta página.
        'frame-src': ['https:'],
        'object-src': ["'none'"],
        'base-uri': ["'none'"],
        'form-action': ["'self'"],
        'frame-ancestors': ["'self'"],
      }
    : {
        'default-src': ["'self'"],
        // O anti-robô do formulário de contato, que fica numa página da vitrine: o script e a
        // moldura do desafio (decisão 7 da parte 6).
        'script-src': ["'self'", "'unsafe-inline'", CLOUDFLARE, ...evalInDev],
        'style-src': ["'self'", "'unsafe-inline'"],
        'img-src': ["'self'", 'data:', 'blob:', CLOUDINARY],
        'font-src': ["'self'", 'data:'],
        'connect-src': ["'self'"],
        'frame-src': ["'self'", CLOUDFLARE],
        'object-src': ["'none'"],
        'base-uri': ["'self'"],
        'form-action': ["'self'"],
        'frame-ancestors': ["'self'"],
      }
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ')
}
