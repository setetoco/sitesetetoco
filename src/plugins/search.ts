import { searchPlugin } from '@payloadcms/plugin-search'
import type { BeforeSync } from '@payloadcms/plugin-search/types'
import type { CollectionAfterChangeHook, Field, PayloadRequest } from 'payload'

import { adminOnlyFieldAccess } from '@/access/adminOnlyFieldAccess'
import type { Product } from '@/payload-types'

/** Listas do produto que entram no texto da busca (e cujo nome, ao mudar, reindexa o produto). */
const LISTS = ['categories', 'orixas', 'purposes', 'materials'] as const

/** Nome, SKU e os nomes das categorias, Orixás, finalidades e materiais, separados por espaço. */
export const buildSearchText = (product: Product): string =>
  [
    product.title,
    product.sku,
    ...LISTS.flatMap((list) =>
      (product[list] ?? []).map((item) => (typeof item === 'object' ? item.title : null)),
    ),
  ]
    .filter((part): part is string => Boolean(part))
    .join(' ')

/** O produto com o nome de cada lista (só o que o texto usa), na transação do `req`. */
const productForSearch = (req: PayloadRequest, id: number) =>
  req.payload.findByID({
    collection: 'products',
    id,
    depth: 1,
    // a lixeira também: o plugin chama o `beforeSync` antes de tirar o produto do índice
    trash: true,
    select: {
      title: true,
      sku: true,
      categories: true,
      orixas: true,
      purposes: true,
      materials: true,
    },
    populate: Object.fromEntries(LISTS.map((list) => [list, { title: true }])),
    req,
  }) as Promise<Product>

const beforeSync: BeforeSync = async ({ originalDoc, req, searchDoc }) => ({
  ...searchDoc,
  searchText: buildSearchText(await productForSearch(req, originalDoc.id)),
})

const LABELS: Record<string, string> = { title: 'Nome', priority: 'Prioridade', doc: 'Produto' }

/** Só o admin lê `priority` e `searchText` (o texto é para a busca do servidor); a loja, só `title` e `doc`. */
const adminOnlyRead = { read: adminOnlyFieldAccess }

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
      read: () => true,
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
 * Renomear uma categoria, Orixá, finalidade ou material refaz o texto da busca
 * dos produtos ligados a ela, na mesma transação. Só o índice muda: o produto
 * não ganha versão nem revalida a loja. Produto fora do índice (rascunho) fica de fora.
 */
export const reindexProductsOnRename =
  (list: (typeof LISTS)[number]): CollectionAfterChangeHook =>
  async ({ doc, previousDoc, operation, req }) => {
    if (operation !== 'update' || doc.title === previousDoc?.title) return doc
    const { docs: products } = await req.payload.find({
      collection: 'products',
      where: { [list]: { in: [doc.id] } },
      depth: 0,
      select: { title: true },
      pagination: false,
      req,
    })
    for (const { id } of products) {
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
    return doc
  }
