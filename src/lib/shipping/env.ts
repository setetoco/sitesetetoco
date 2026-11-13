import { VIACEP_PRODUCTION_URL } from './viaCep'

/** Bases da API do Melhor Envio por ambiente (`MELHOR_ENVIO_ENV`). */
const BASE_URLS = {
  sandbox: 'https://sandbox.melhorenvio.com.br',
  production: 'https://melhorenvio.com.br',
} as const
type MelhorEnvioMode = keyof typeof BASE_URLS
const MODES = Object.keys(BASE_URLS) as MelhorEnvioMode[]

export type MelhorEnvioEnv = { token: string; baseUrl: string; contactEmail: string }

/**
 * Lê e valida as variáveis do Melhor Envio na subida do app (como
 * `cloudinaryEnv`): variável faltando para o app logo, com o nome (nunca o
 * valor), e não na 1ª cotação de um cliente. `MELHOR_ENVIO_BASE_URL` aponta
 * para o servidor falso dos testes e é ignorada em produção.
 */
export function melhorEnvioEnv(
  env: Record<string, string | undefined> = process.env,
): MelhorEnvioEnv {
  const read = (name: string): string => {
    const value = env[name]
    if (typeof value !== 'string' || value.trim() === '' || value !== value.trim()) {
      throw new Error(`${name} precisa estar definida no .env (sem espaços).`)
    }
    return value
  }
  const mode = read('MELHOR_ENVIO_ENV')
  if (!(MODES as string[]).includes(mode)) {
    throw new Error(`MELHOR_ENVIO_ENV precisa ser uma de: ${MODES.join(', ')}.`)
  }
  const override = env.NODE_ENV !== 'production' ? env.MELHOR_ENVIO_BASE_URL?.trim() : undefined
  return {
    token: read('MELHOR_ENVIO_TOKEN'),
    baseUrl: override || BASE_URLS[mode as MelhorEnvioMode],
    contactEmail: read('MELHOR_ENVIO_CONTACT_EMAIL'),
  }
}

/**
 * Base do ViaCEP. `VIACEP_BASE_URL` aponta para o servidor falso dos testes e,
 * como `MELHOR_ENVIO_BASE_URL`, é ignorada em produção.
 */
export function viaCepBaseUrl(env: Record<string, string | undefined> = process.env): string {
  const override = env.NODE_ENV !== 'production' ? env.VIACEP_BASE_URL?.trim() : undefined
  return override || VIACEP_PRODUCTION_URL
}
