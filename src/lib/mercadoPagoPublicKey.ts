import { readKey, type Env } from './envKey'

/**
 * A chave pública do Mercado Pago (o SDK do cartão no navegador), a única do Mercado Pago
 * que vai para o navegador. Em produção é obrigatória: sem ela, a subida para com o nome
 * (src/plugins/index.ts). Fora de produção, ausente → vazia: o Cartão mostra a falha de
 * carga e o Pix segue.
 */
export function mercadoPagoPublicKey(env: Env = process.env): string {
  return readKey(env, 'NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY', '')
}
