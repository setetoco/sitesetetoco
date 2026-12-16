import { clientAddress } from '@/lib/rateLimit/clientIp'
import { turnstileEnv, verifyTurnstile } from '@/lib/turnstile'

/** O teto do token: a Cloudflare garante até 2048 caracteres. */
const TOKEN_MAX = 2048

/**
 * O anti-robô dos formulários que mandam e-mail (decisão 7 da parte 6): cadastro, reenviar o
 * código, "esqueci a senha" e contato. O token do Turnstile que a tela mandou, conferido na
 * Cloudflare com o segredo do servidor e o IP do pedido (`verifyTurnstile`, o mesmo do
 * pagamento). Sem token, fora do formato ou recusado: `false`, e nada é mandado.
 */
export async function isHuman(token: unknown, headers: Headers): Promise<boolean> {
  if (typeof token !== 'string' || token === '' || token.length > TOKEN_MAX) return false
  return verifyTurnstile(token, clientAddress(headers), {
    fetch: globalThis.fetch,
    secretKey: turnstileEnv().secretKey,
  })
}
