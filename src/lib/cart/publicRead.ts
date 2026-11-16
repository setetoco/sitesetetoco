import type { Where } from 'payload'

/**
 * Leitura do banco como o público lê: rascunho nunca entra, lixeira fica de fora
 * (padrão do `find`). A única do carrinho (`GET /carrinho/estoque`) e da cotação
 * do frete (`quoteCart`), que precisam ver o mesmo produto do mesmo jeito.
 */
export const asThePublicReads = {
  draft: false,
  overrideAccess: false,
  pagination: false,
  depth: 0,
} as const

/** Só os publicados entre esses ids. */
export const publishedIn = (ids: number[]): Where => ({
  and: [{ id: { in: ids } }, { _status: { equals: 'published' } }],
})
