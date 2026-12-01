export type Env = Record<string, string | undefined>

/**
 * Uma chave lida na subida (Turnstile, chave pública do Mercado Pago). Em produção é
 * obrigatória: faltando, para com o nome (nunca o valor). Fora dela, a variável ausente
 * cai em `fallback`.
 */
export function readKey(env: Env, name: string, fallback: string): string {
  const value = env[name]
  if (env.NODE_ENV !== 'production' && !value) return fallback
  if (typeof value !== 'string' || value.trim() === '' || value !== value.trim()) {
    throw new Error(`${name} precisa estar definida no .env (sem espaços).`)
  }
  return value
}
