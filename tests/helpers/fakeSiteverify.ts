import { FAKE_TURNSTILE_TOKEN } from './fakeTurnstile'

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

/**
 * O token que a chave pública de teste da Cloudflare dá ("sempre passa"), o que o `siteverify`
 * aceita com o segredo de teste: é o que a tela de teste manda (`fakeTurnstile` no e2e).
 */
export const HUMAN_TOKEN = FAKE_TURNSTILE_TOKEN

/** O que cada conferência levou ao `siteverify` falso (o teste confere que nada foi chamado). */
export const siteverified: { response: string; remoteip: string | null }[] = []

/**
 * O `siteverify` da Cloudflare, falso, no `fetch` global de todos os testes de integração (o
 * `test:int` nunca sai para a internet): só o `HUMAN_TOKEN` passa, com qualquer segredo (o
 * arquivo de ambiente de teste do PC pode ter outro); o resto recusa, com o código da Cloudflare
 * de token inválido. Outros endereços seguem
 * para o `fetch` de antes (o teste que o troca, troca este também).
 */
export function installFakeSiteverify(): void {
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url !== SITEVERIFY_URL) return realFetch(input, init)
    const form = new URLSearchParams(String(init?.body ?? ''))
    const response = form.get('response') ?? ''
    siteverified.push({ response, remoteip: form.get('remoteip') })
    const success = response === HUMAN_TOKEN
    return Response.json(
      success ? { success } : { success, 'error-codes': ['invalid-input-response'] },
    )
  }) as typeof fetch
}
