import type { PostgresAdapterArgs } from '@payloadcms/db-postgres'
import { index } from '@payloadcms/db-postgres/drizzle/pg-core'
import { searchPlugin } from '@payloadcms/plugin-search'
import type { BeforeSync } from '@payloadcms/plugin-search/types'
import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionBeforeDeleteHook,
  Field,
  PayloadRequest,
} from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { publicAccess } from '@/access/publicAccess'
import { normalizePhrase } from '@/lib/search/terms'
import type { Product } from '@/payload-types'
import { safeErrorFields } from '@/lib/safeErrorFields'

/** Listas do produto que entram no texto da busca (e cujo nome, ao mudar, reindexa o produto). */
const LISTS = ['categories', 'orixas', 'purposes', 'materials'] as const

/**
 * Nome, SKU e os nomes das categorias, Orixás, finalidades e materiais, separados
 * por espaço e já normalizados como a consulta (`normalizePhrase`: minúsculas, sem
 * acento, pontuação vira espaço): "Miçanga" fica "micanga", "GUIA-01" fica "guia 01".
 */
export const buildSearchText = (product: Product): string =>
  normalizePhrase(
    [
      product.title,
      product.sku,
      ...LISTS.flatMap((list) =>
        (product[list] ?? []).map((item) => (typeof item === 'object' ? item.title : null)),
      ),
    ]
      .filter((part): part is string => Boolean(part))
      .join(' '),
  )

/** Só o que `buildSearchText` usa: os campos do produto e, de cada lista, o nome. */
export const searchTextQuery = {
  depth: 1,
  select: {
    title: true,
    sku: true,
    categories: true,
    orixas: true,
    purposes: true,
    materials: true,
  },
  populate: Object.fromEntries(LISTS.map((list) => [list, { title: true }])),
} as const

/** O produto com o nome de cada lista, na transação do `req`. */
const productForSearch = (req: PayloadRequest, id: number) =>
  req.payload.findByID({
    collection: 'products',
    id,
    // a lixeira também: o plugin chama o `beforeSync` antes de tirar o produto do índice
    trash: true,
    ...searchTextQuery,
    req,
  }) as Promise<Product>

/**
 * O plugin chama o `beforeSync` fora do try/catch dele: um erro aqui faria o
 * salvamento do produto falhar. Se a leitura falhar, o índice segue sem
 * `searchText` (o Payload mantém o valor anterior em um `update` parcial) e o
 * erro vai para o log; o produto é salvo do mesmo jeito. Exceção: erro do próprio Postgres
 * dentro da transação do `req` a deixa abortada, e o salvamento falha mesmo assim (banco fora).
 */
const beforeSync: BeforeSync = async ({ originalDoc, req, searchDoc }) => {
  try {
    return {
      ...searchDoc,
      searchText: buildSearchText(await productForSearch(req, originalDoc.id)),
    }
  } catch (err) {
    req.payload.logger.error({
      ...safeErrorFields(err),
      msg: `[search] não foi possível montar o texto da busca do produto ${originalDoc.id}; o texto anterior fica`,
    })
    return searchDoc
  }
}

const LABELS: Record<string, string> = { title: 'Nome', priority: 'Prioridade', doc: 'Produto' }

/** Só o admin lê `priority` e `searchText` (o texto é para a busca do servidor); a loja, só `title` e `doc`. */
const adminOnlyRead = { read: isAdmin }

const searchFields = ({ defaultFields }: { defaultFields: Field[] }): Field[] => [
  // sem o `docUrl` do plugin: escreve "Doc URL" fixo em inglês, e o campo `doc` já leva ao produto
  ...defaultFields
    .filter((field) => !('name' in field && field.name === 'docUrl'))
    .map((field): Field => {
      if (!('name' in field) || !LABELS[field.name]) return field
      const labeled = { ...field, label: LABELS[field.name] } as Field
      return field.name === 'priority' ? ({ ...labeled, access: adminOnlyRead } as Field) : labeled
    }),
  {
    name: 'searchText',
    type: 'textarea',
    label: 'Texto da busca',
    access: adminOnlyRead,
    admin: {
      readOnly: true,
      description: 'Nome, SKU, categorias, Orixás, finalidades e materiais do produto.',
    },
  },
]

/**
 * Índice de busca dos produtos publicados (coleção `search`): o plugin grava,
 * muda e apaga as linhas ao salvar o produto; rascunho e apagado saem do índice.
 * Ninguém mexe nelas pelo painel ou pela API.
 */
export const productSearchPlugin = searchPlugin({
  collections: ['products'],
  beforeSync,
  searchOverrides: {
    labels: { singular: 'Item do índice de busca', plural: 'Índice de busca' },
    access: {
      create: () => false,
      delete: () => false,
      read: publicAccess,
      update: () => false,
    },
    admin: {
      group: 'Catálogo',
      useAsTitle: 'title',
      defaultColumns: ['title'],
      description:
        'Feito sozinho a partir dos produtos publicados, para a busca da loja. Muda ao salvar um produto ou renomear uma lista dele.',
      // sem o botão "Reindexar" do plugin: ele usa o acesso de quem clica, e aqui ninguém grava
      components: {},
    },
    fields: searchFields,
  },
})

/**
 * Índice de trigramas (pg_trgm) do texto da busca. Hoje a consulta
 * (src/lib/search/query.ts) põe o `ILIKE` dentro de um `CASE` na subconsulta,
 * então o planejador não o usa e lê a tabela inteira, o que basta para o
 * tamanho do catálogo (dezenas a poucas centenas de produtos). O índice fica
 * pronto para quando o filtro for para o `WHERE`.
 */
export const SEARCH_TEXT_INDEX = 'search_search_text_trgm_idx'

type SchemaHook = NonNullable<PostgresAdapterArgs['afterSchemaInit']>[number]

/**
 * Declara o índice no schema do Drizzle (`afterSchemaInit` do adaptador), e não por
 * SQL solto: o ajuste de schema do dev cria o índice e não o apaga como desconhecido.
 * O texto já vem normalizado (`buildSearchText`), então o índice é na coluna pura.
 */
export const searchTextIndex: SchemaHook = ({ extendTable, schema }) => {
  extendTable({
    table: schema.tables.search,
    extraConfig: (table) => ({
      [SEARCH_TEXT_INDEX]: index(SEARCH_TEXT_INDEX).using(
        'gin',
        table.searchText.op('gin_trgm_ops'),
      ),
    }),
  })
  return schema
}

type List = (typeof LISTS)[number]

/** Ids dos produtos ligados a uma linha de lista (fora da lixeira), na transação do `req`. */
const linkedProductIds = async (req: PayloadRequest, list: List, id: number | string) =>
  (
    await req.payload.find({
      collection: 'products',
      where: { [list]: { in: [id] } },
      depth: 0,
      select: { title: true },
      pagination: false,
      req,
    })
  ).docs.map((product) => product.id)

/**
 * Refaz o texto da busca desses produtos, na mesma transação. Só o índice muda:
 * o produto não ganha versão nem revalida a loja. Produto fora do índice (rascunho)
 * não tem linha, e nada acontece.
 */
const reindexProducts = async (req: PayloadRequest, ids: number[]) => {
  for (const id of ids) {
    await req.payload.update({
      collection: 'search',
      where: {
        and: [{ 'doc.relationTo': { equals: 'products' } }, { 'doc.value': { equals: id } }],
      },
      data: { searchText: buildSearchText(await productForSearch(req, id)) },
      depth: 0,
      req,
    })
  }
}

/** Renomear uma categoria, Orixá, finalidade ou material refaz o texto da busca dos produtos ligados. */
export const reindexProductsOnRename =
  (list: List): CollectionAfterChangeHook =>
  async ({ doc, previousDoc, operation, req }) => {
    if (operation !== 'update' || doc.title === previousDoc?.title) return doc
    await reindexProducts(req, await linkedProductIds(req, list, doc.id))
    return doc
  }

const linkedKey = (list: List, id: number | string) => `searchReindex:${list}:${id}`

/**
 * Antes de apagar a linha da lista, guarda os produtos ligados a ela no `context`:
 * o banco desfaz os vínculos junto com a linha (ON DELETE CASCADE), e depois
 * não daria mais para achá-los.
 */
export const rememberLinkedProducts =
  (list: List): CollectionBeforeDeleteHook =>
  async ({ id, req }) => {
    const ids = await linkedProductIds(req, list, id)
    // Em `req.context`, e só depois da busca: cada operação aninhada com `req` troca
    // o `req.context` por uma cópia (createLocalReq), e o `context` recebido fica para trás.
    req.context[linkedKey(list, id)] = ids
  }

/** Apagar a linha da lista tira o nome dela do texto da busca dos produtos que estavam ligados. */
export const reindexProductsOnDelete =
  (list: List): CollectionAfterDeleteHook =>
  async ({ id, doc, req }) => {
    const ids = req.context[linkedKey(list, id)] as number[] | undefined
    if (ids?.length) await reindexProducts(req, ids)
    return doc
  }
