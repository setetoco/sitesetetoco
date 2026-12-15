import type { Access, Where } from 'payload'

import { isAdmin } from '@/access/isAdmin'

/** O admin vê tudo, inclusive rascunho; os outros, só o publicado. */
export const adminOrPublishedStatus: Access = ({ req }) =>
  isAdmin({ req }) || { _status: { equals: 'published' } }

/**
 * Fora da lixeira. A lixeira é só do painel (P-1719): sem esta condição, um visitante lê o
 * que está nela pedindo `?trash=true` (busca, id, contagem e junção). Só nas coleções com
 * lixeira (as do plugin): nas outras, o `deletedAt` não existe e a consulta quebra.
 */
const outsideTrash: Where = { deletedAt: { exists: false } }

/**
 * Produtos e variações (regra que o plugin recebe): o admin vê tudo, inclusive rascunho e
 * lixeira; os outros, só o publicado fora da lixeira.
 */
export const adminOrPublishedOutsideTrash: Access = ({ req }) =>
  isAdmin({ req }) || { and: [{ _status: { equals: 'published' } }, outsideTrash] }

/** Tipos e opções de variação: o admin vê tudo, inclusive a lixeira; os outros, fora dela. */
export const adminOrOutsideTrash: Access = ({ req }) => isAdmin({ req }) || outsideTrash
