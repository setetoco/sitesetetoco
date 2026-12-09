import type { Payload } from 'payload'

import { slugifyPt } from '@/lib/slug'
import { CATEGORIES } from '@/lib/categories'
import { CATEGORY_ICONS } from '@/lib/categoryIcons'
import type { Orixa } from '@/payload-types'

import { footerData, headerData, homePageData, orixas } from './home'

/** Fora de uma requisição do Next (CLI, testes) revalidar lança erro: o seed nunca revalida. */
const context = { disableRevalidate: true }

/**
 * Grava a home do protótipo: as 8 categorias (com o ícone), os 12 Orixás (com
 * o Trono), a página `home` publicada e os globais `header` e `footer`. Não
 * apaga nada e não sobe mídia (slides e cartões ficam com o desenho
 * provisório). Rodar de novo atualiza o mesmo conteúdo, sem duplicar — e
 * sobrescreve o que foi editado no painel na home, no cabeçalho e no rodapé.
 * Os links dos submenus filtram pelos Orixás daqui e pelas finalidades e
 * materiais que já existirem (só lidos; o seed completo os cria antes).
 */
export async function seedHome(payload: Payload): Promise<void> {
  const categoryIds = await ensureCategories(payload)
  const orixaDocs = await ensureOrixas(payload)
  const select = { title: true, slug: true } as const
  const [{ docs: purposes }, { docs: materials }] = await Promise.all([
    payload.find({ collection: 'purposes', depth: 0, pagination: false, select }),
    payload.find({ collection: 'materials', depth: 0, pagination: false, select }),
  ])

  const data = homePageData({ orixaIds: orixaDocs.map(({ id }) => id) })
  const { docs } = await payload.find({
    collection: 'pages',
    where: { slug: { equals: 'home' } },
    depth: 0,
    limit: 1,
    pagination: false,
  })
  if (docs[0]) {
    await payload.update({ collection: 'pages', id: docs[0].id, data, depth: 0, context })
  } else {
    await payload.create({ collection: 'pages', data, depth: 0, context })
  }

  const lists = { linha: orixaDocs, finalidade: purposes, material: materials }
  await payload.updateGlobal({
    slug: 'header',
    data: headerData({ categoryIds, lists }),
    context,
  })
  await payload.updateGlobal({ slug: 'footer', data: footerData(), context })
}

/**
 * Categoria que falta é criada uma a uma, na ordem de `CATEGORIES` (o
 * `createdAt` é a ordem do menu, da home e do rodapé); a que existe (pelo slug
 * ou pelo nome, que é único: D-0030, P-2035) só ganha o ícone se não tiver um.
 */
async function ensureCategories(payload: Payload) {
  const ids = {} as Record<(typeof CATEGORIES)[number], number>
  for (const title of CATEGORIES) {
    const slug = slugifyPt(title)
    const icon = CATEGORY_ICONS[title]
    const { docs } = await payload.find({
      collection: 'categories',
      where: { or: [{ slug: { equals: slug } }, { title: { equals: title } }] },
      depth: 0,
      limit: 2,
      pagination: false,
    })
    // slug de uma e nome de outra: vale a do nome (criar outra com ele falharia)
    const found = docs.find((doc) => doc.title === title) ?? docs[0]
    if (!found) {
      ids[title] = (
        await payload.create({ collection: 'categories', data: { title, slug, icon }, context })
      ).id
    } else {
      if (!found.icon) {
        await payload.update({ collection: 'categories', id: found.id, data: { icon }, context })
      }
      ids[title] = found.id
    }
  }
  return ids
}

/** Orixá que falta é criado; o que existe (pelo nome) só ganha o Trono se não tiver um. */
async function ensureOrixas(payload: Payload): Promise<Orixa[]> {
  const seeded: Orixa[] = []
  for (const orixa of orixas) {
    const { docs } = await payload.find({
      collection: 'orixas',
      where: { title: { equals: orixa.title } },
      depth: 0,
      limit: 1,
      pagination: false,
    })
    const found = docs[0]
    if (!found) {
      seeded.push(await payload.create({ collection: 'orixas', data: orixa, context }))
    } else {
      if (!found.throne) {
        await payload.update({
          collection: 'orixas',
          id: found.id,
          data: { throne: orixa.throne },
          context,
        })
      }
      seeded.push(found)
    }
  }
  return seeded
}
