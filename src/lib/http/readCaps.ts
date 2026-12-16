import {
  APIError,
  type CollectionBeforeOperationHook,
  type GlobalBeforeOperationHook,
  type PayloadRequest,
  type SanitizedConfig,
} from 'payload'

import { isAdmin } from '@/access/isAdmin'

/** O maior `limit` (e `joins[campo][limit]`) que quem não é admin pede de uma vez. */
export const MAX_READ_LIMIT = 100
/**
 * A maior profundidade. A loja lê o carrinho com 2 (`cartFetchQuery`, src/lib/cart/lines.ts);
 * cada nível a mais multiplica as leituras de relação.
 */
const MAX_READ_DEPTH = 2
/**
 * O maior pedaço de busca da URL (`?...`), também o que o `POST` com troca de método junta ao
 * endereço. O maior da loja (a leitura do carrinho) tem menos de 1 KB.
 */
export const MAX_QUERY_CHARS = 4096
/**
 * A coleção em que a regra de leitura só deixa ver as próprias linhas e que a tela lê inteira: o
 * provider do plugin lê os endereços com `limit=0&pagination=false`. Ali o `limit` é livre, mas a
 * leitura nunca passa de `OWNER_READ_MAX` linhas (`ownerReadArgs`): uma conta que criasse milhares
 * de endereços não derruba o servidor lendo todos de uma vez. Carrinhos e pedidos seguem o teto
 * geral (a loja os lê pela Local API).
 */
const OWNER_ONLY = new Set(['addresses'])

/** O teto de linhas da leitura livre da dona: nenhuma cliente de verdade tem tantos endereços. */
export const OWNER_READ_MAX = 200

/**
 * Os argumentos da leitura livre da dona com o teto de linhas: `limit` 0, acima do teto, ou a
 * paginação desligada sem `limit` (tudo) viram `OWNER_READ_MAX`. O resto fica como veio.
 */
export function ownerReadArgs<T extends Record<string, unknown>>(args: T): T {
  const n = args.limit === undefined ? null : whole(args.limit)
  const unpaged = args.pagination === false || args.pagination === 'false'
  const all = n === 0 || (n !== null && n > OWNER_READ_MAX) || (n === null && unpaged)
  return all ? { ...args, limit: OWNER_READ_MAX } : args
}

/** A leitura fora dos tetos, grande ou malformada. Texto do dono (lote da parte 6, D-0058). */
export const READ_TOO_LARGE = 'Consulta fora dos limites permitidos.'

const DIGITS = /^\d{1,6}$/

/**
 * Inteiro de 0 para cima: número (as rotas do Payload convertem a busca antes da operação) ou
 * texto só com algarismos. Lista, objeto, sinal, fração ou expoente, não.
 */
const whole = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : null
  return typeof value === 'string' && DIGITS.test(value) ? Number(value) : null
}

/** `limit` aceito: 1 a 100, ou qualquer número nas coleções só da dona. */
function limitOk(value: unknown, free: boolean): boolean {
  const n = whole(value)
  if (n === null) return false
  return free || (n >= 1 && n <= MAX_READ_LIMIT)
}

/**
 * O que passa do teto no pedido de quem não é admin, ou `null`. Confere os argumentos que a
 * operação vai usar de fato (`depth`, `limit`, `page`, `pagination`, `joins`), venham da URL (o
 * formulário do `POST` com troca de método vai para ela), do corpo JSON que algumas rotas leem
 * (a do id e a do global) ou de onde a rota do Payload os leia, e o tamanho da busca da URL. Fora do teto, qualquer forma que a operação leria de outro jeito:
 * lista, objeto, número com sinal ou fração.
 */
function readCapProblem(
  args: Record<string, unknown>,
  search: string,
  target: string,
): string | null {
  if (search.length > MAX_QUERY_CHARS) return 'busca longa'
  const free = OWNER_ONLY.has(target)
  if (args.depth !== undefined) {
    const depth = whole(args.depth)
    if (depth === null || depth > MAX_READ_DEPTH) return 'depth'
  }
  if (args.limit !== undefined && !limitOk(args.limit, free)) return 'limit'
  if (args.page !== undefined && whole(args.page) === null) return 'page'
  // Só `false` desliga a paginação; outro valor fica no padrão. Desligada, sem `limit` lê tudo;
  // com `limit` (já conferido acima), lê só esse tanto, sem contar o total.
  const unpaged = args.pagination === false || args.pagination === 'false'
  if (!free && unpaged && args.limit === undefined) return 'pagination'
  if (args.joins !== undefined) {
    const joins = args.joins
    if (joins === false || joins === 'false') return null
    if (!joins || typeof joins !== 'object') return 'joins'
    for (const join of Object.values(joins)) {
      if (join === false || join === 'false') continue
      if (!join || typeof join !== 'object' || Array.isArray(join)) return 'joins'
      const { limit } = join as Record<string, unknown>
      if (limit !== undefined && !limitOk(limit, free)) return 'joins'
    }
  }
  return null
}

/** Marca no `req.context` (que as cópias do pedido dividem): a 1ª operação já foi conferida. */
const CHECKED = 'tetoDaLeituraConferido'

/**
 * Para os pedidos de fora à `/api` (P-1137): quem não é admin não pede além do teto (`limit`,
 * `pagination=false`, `depth`, junção sem limite, busca longa). Confere a 1ª operação da
 * coleção ou do global que a rota pediu (a do pedido), antes de ler o banco, em qualquer
 * operação (a escrita também devolve o documento na profundidade pedida). As seguintes não: são
 * da própria loja ou a população das relações, que já nasce da profundidade conferida e lê com
 * `pagination: false`. A Local API não passa por aqui, nem quando roda dentro do pedido da rota.
 */
function guardRestRead(target: string, kind: 'collection' | 'global') {
  return ({ args, req }: { args?: Record<string, unknown>; req: PayloadRequest }) => {
    if (req.payloadAPI !== 'REST' || isAdmin({ req })) return
    // A Local API (`overrideAccess` é `true` por padrão nela; as rotas do Payload nunca o passam)
    // no meio do pedido: é o servidor, como a foto que o plugin do Cloudinary acha pelo nome ou as
    // tarefas presas que o agendador da fila solta. Não conta como a operação da rota.
    if (args?.overrideAccess === true) return
    if (req.routeParams?.[kind] !== target || req.context?.[CHECKED]) return
    if (req.context) req.context[CHECKED] = true
    const search = req.url ? new URL(req.url).search : ''
    if (!readCapProblem(args ?? {}, search, target)) {
      return OWNER_ONLY.has(target) && args ? ownerReadArgs(args) : undefined
    }
    req.responseHeaders ??= new Headers()
    req.responseHeaders.set('Cache-Control', 'no-store')
    throw new APIError(READ_TOO_LARGE, 400, null, true)
  }
}

/**
 * Põe o teto em todas as coleções e globais, já na config pronta: também nas que os plugins
 * e o Payload criam (preferências, travas, fila, busca). Primeiro da lista: recusa antes dos
 * outros hooks.
 */
export function capRestReads(config: SanitizedConfig): SanitizedConfig {
  for (const collection of config.collections) {
    const hooks = (collection.hooks ??= {} as typeof collection.hooks)
    hooks.beforeOperation = [
      // Devolve os argumentos com o teto de linhas da leitura livre da dona (`ownerReadArgs`).
      guardRestRead(collection.slug, 'collection') as CollectionBeforeOperationHook,
      ...(hooks.beforeOperation ?? []),
    ]
  }
  for (const global of config.globals) {
    const hooks = (global.hooks ??= {} as typeof global.hooks)
    hooks.beforeOperation = [
      guardRestRead(global.slug, 'global') as GlobalBeforeOperationHook,
      ...(hooks.beforeOperation ?? []),
    ]
  }
  return config
}
