import { safeErrorFields } from '@/lib/safeErrorFields'

/** Rua e bairro só quando o ViaCEP os tem (CEP geral da cidade vem sem eles). */
type LookupResult =
  | { ok: true; city: string; uf: string; street?: string; district?: string }
  | { ok: false; reason: 'notFound' | 'unavailable' }

/** Base do ViaCEP em produção (a dos testes vem de `viaCepBaseUrl`). */
export const VIACEP_PRODUCTION_URL = 'https://viacep.com.br'

/** Tempo máximo de espera pelo ViaCEP; depois disso a cotação segue sem a cidade. */
export const TIMEOUT_MS = 4000

const isFilled = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== ''

/**
 * Confirma a cidade/UF (e a rua e o bairro, se houver) de um CEP no ViaCEP (`GET /ws/{cep}/json/`). CEP fora
 * de 8 números nem vai ao ViaCEP; `{ "erro": true }` (CEP inexistente) →
 * `notFound`; rede, HTTP ≠ 200, 4 s ou resposta fora do formato →
 * `unavailable`. O CEP do cliente (dado pessoal) nunca vai para log.
 */
export async function lookupCep(
  cep: string,
  deps: { fetch: typeof fetch; baseUrl?: string },
): Promise<LookupResult> {
  if (!/^\d{8}$/.test(cep)) return { ok: false, reason: 'notFound' }

  let data: unknown
  try {
    const response = await deps.fetch(`${deps.baseUrl ?? VIACEP_PRODUCTION_URL}/ws/${cep}/json/`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (response.status !== 200) {
      console.error(`ViaCEP: consulta falhou (HTTP ${response.status})`)
      return { ok: false, reason: 'unavailable' }
    }
    data = await response.json()
  } catch (error) {
    // Só o nome e o código do erro (TimeoutError, TypeError, SyntaxError): nada da requisição.
    console.error('ViaCEP: consulta falhou', safeErrorFields(error))
    return { ok: false, reason: 'unavailable' }
  }

  const { erro, localidade, uf, logradouro, bairro } = (data ?? {}) as Record<string, unknown>
  // A doc do ViaCEP diz `"erro": "true"`; o booleano também vale.
  if (erro === true || erro === 'true') return { ok: false, reason: 'notFound' }
  if (!isFilled(localidade) || !isFilled(uf)) {
    console.error('ViaCEP: resposta sem cidade/UF')
    return { ok: false, reason: 'unavailable' }
  }
  return {
    ok: true,
    city: localidade,
    uf,
    ...(isFilled(logradouro) ? { street: logradouro } : {}),
    ...(isFilled(bairro) ? { district: bairro } : {}),
  }
}
