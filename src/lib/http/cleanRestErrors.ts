import type { Endpoint, SanitizedConfig } from 'payload'

import { cleanError } from '@/lib/safeErrorFields'

type RestError = { isOperational?: unknown; isPublic?: unknown; status?: unknown }

/**
 * A recusa com texto para quem pediu (validação, 403, 404, 409): é do Payload, de um plugin
 * ou da loja, e a mensagem não leva dado. O 500 do Payload não: às vezes ele põe a mensagem do banco
 * num erro dele. `isOperational` é a marca que o próprio Payload usa quando o `instanceof` falha.
 */
const isRefusal = ({ isOperational, isPublic }: RestError): boolean =>
  isOperational === true && isPublic === true

/** O erro limpo que uma rota da loja já montou, com a mensagem dela (`cleanError`). */
const isClean = (error: unknown): boolean => (error as Error | null)?.name === 'CleanError'

/**
 * As linhas da pilha que dizem o lugar da falha. A pilha começa pela mensagem, que pode ter uma
 * linha igual às dela (um texto da cliente nos parâmetros da consulta): só vale o que vem depois da
 * mensagem inteira. Sem achar a mensagem, nenhuma linha.
 */
function placesOf(error: unknown): string {
  if (!(error instanceof Error) || !error.stack) return ''
  // Mensagem vazia: a pilha é só o nome e os lugares.
  const start = error.message ? error.stack.lastIndexOf(error.message) : 0
  if (start < 0) return ''
  return error.stack
    .slice(start + error.message.length)
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .join('\n')
}

/** O erro limpo da rota: o que falhou e onde, sem a mensagem original em lugar nenhum. */
function cleaned(route: string, error: unknown): Error {
  const clean = cleanError(`API: falha em ${route}`, error)
  clean.stack = `${clean.name}: ${clean.message}\n${placesOf(error)}`
  const status = (error as RestError | null)?.status
  // O status de antes fica; a mensagem do log não vai à resposta (`isPublic`).
  return Object.assign(clean, {
    isPublic: false,
    ...(typeof status === 'number' ? { status } : {}),
  })
}

const withCleanErrors =
  (owner?: string) =>
  (endpoint: Endpoint): Endpoint => ({
    ...endpoint,
    handler: async (req) => {
      try {
        return await endpoint.handler(req)
      } catch (error) {
        if (isClean(error) || isRefusal((error ?? {}) as RestError)) throw error
        // O padrão da rota (`/:id`), nunca o endereço pedido, que pode levar o segredo do carrinho.
        const route = `${endpoint.method} ${endpoint.path}${owner ? ` (${owner})` : ''}`
        throw cleaned(route, error)
      }
    },
  })

/**
 * O erro que sobe de uma rota da `/api` vai inteiro ao log do Payload (`routeError`), e a mensagem
 * do banco repete os parâmetros da consulta: o segredo do carrinho, o e-mail, o endereço (P-1120).
 * Em toda rota (coleções, globais e raiz), só a recusa com texto passa como está; o resto vira o
 * erro limpo, com o nome, o código e o lugar. Na config já pronta, para valer também nas rotas dos
 * plugins e do Payload; cada rota ganha um objeto novo, porque o Payload divide os mesmos entre
 * todas as coleções. Só alcança o erro que sobe: o que o Payload e os plugins registram por dentro
 * segue como eles escrevem.
 */
export function cleanRestErrors(config: SanitizedConfig): SanitizedConfig {
  for (const owner of [...config.collections, ...config.globals]) {
    if (owner.endpoints) owner.endpoints = owner.endpoints.map(withCleanErrors(owner.slug))
  }
  // O tipo da config pronta exige campos que cada rota já traz: só o `handler` muda.
  config.endpoints = config.endpoints.map(withCleanErrors()) as typeof config.endpoints
  return config
}
