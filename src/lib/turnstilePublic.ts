/**
 * A chave pública de teste da Cloudflare: sempre passa (só aceita o token falso dela). Num módulo
 * à parte, sem nada do servidor, para o navegador poder importar (src/lib/turnstile.ts lê o segredo).
 */
export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA'
