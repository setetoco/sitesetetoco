/**
 * A chave pública de teste da Cloudflare: sempre passa (só aceita o token falso dela). Num módulo
 * à parte, sem nada do servidor, para o navegador poder importar (src/lib/turnstile.ts lê o segredo).
 */
export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA'

/**
 * O nome de cada formulário no anti-robô (a `action` do widget, P-1721): o servidor confere que o
 * passe foi resolvido neste formulário, e não em outro da loja. Até 32 letras, números, `-` ou `_`
 * (regra da Cloudflare).
 */
export const TURNSTILE_ACTIONS = {
  payment: 'pagamento',
  signup: 'cadastro',
  resend: 'reenviar',
  forgot: 'esqueci',
  contact: 'contato',
} as const

export type TurnstileAction = (typeof TURNSTILE_ACTIONS)[keyof typeof TURNSTILE_ACTIONS]
