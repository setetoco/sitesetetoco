export type Env = Record<string, string | undefined>

/**
 * Uma variável obrigatória, lida na subida do app: vazia, ausente ou com espaço nas pontas
 * para a subida com o nome dela (nunca o valor). A regra única do Cloudinary, do Melhor
 * Envio, do Turnstile e da chave pública do Mercado Pago.
 */
export function requiredEnv(env: Env, name: string): string {
  const value = env[name]
  if (typeof value !== 'string' || value.trim() === '' || value !== value.trim()) {
    throw new Error(`${name} precisa estar definida no .env (sem espaços).`)
  }
  return value
}

/**
 * Uma chave lida na subida (Turnstile, chave pública do Mercado Pago). Em produção é
 * obrigatória (`requiredEnv`). Fora dela, a variável ausente cai em `fallback`.
 */
export function readKey(env: Env, name: string, fallback: string): string {
  if (env.NODE_ENV !== 'production' && !env[name]) return fallback
  return requiredEnv(env, name)
}
