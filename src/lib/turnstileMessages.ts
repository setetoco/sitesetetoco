/**
 * Os textos do anti-robô (Turnstile) para a cliente, os mesmos no pagamento e nos formulários
 * que mandam e-mail (spec do checkout, Servidor 2; decisão 7 da parte 6). Só texto: roda também
 * no navegador.
 */

/** O servidor recusou (sem token, fora do formato ou recusado na Cloudflare). */
export const ROBOT = 'Não conseguimos confirmar que você não é um robô. Tente de novo.'

/** A verificação nem carregou (bloqueador, firewall, sem conexão): o que o cliente pode fazer. */
export const BLOCKED =
  'Não conseguimos carregar a verificação de segurança. Confira a internet, desative o bloqueador de anúncios para este site e tente de novo.'
