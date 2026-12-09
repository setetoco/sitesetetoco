import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { headerData, orixas as SEED_ORIXAS } from '@/endpoints/seed/home'
import { seedHome } from '@/endpoints/seed/seedHome'
import { slugifyPt } from '@/lib/slug'
import { CATEGORIES } from '@/lib/categories'
import { CATEGORY_ICONS } from '@/lib/categoryIcons'
import type { Category, Footer, Header, Orixa, Page } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * Etapa 6, tarefa 12: `seedHome` grava a home do protótipo (página `home`,
 * cabeçalho, rodapé, os 12 Orixás e as 8 categorias), sem apagar nada e sem
 * subir mídia. O fictício vai marcado como exemplo (só em dev, com o selo).
 * O banco de teste é compartilhado: o `afterAll` devolve o que estava lá.
 */

const context = { disableRevalidate: true }
const ORDER = [
  'categoryIcons',
  'heroOrixas',
  'featureCards',
  'productShowcase',
  'purposeCards',
  'editorialStory',
  'weeklyOffers',
  'socialProof',
  'blogTeaser',
  'newsletter',
]
const SLUGS = CATEGORIES.map((title) => slugifyPt(title))

let payload: Payload
const startedAt = new Date()
const ts = startedAt.getTime()

type Before = {
  header: Header
  footer: Footer
  home: Page | null
  icons: Map<number, Category['icon']>
  thrones: Map<number, string | null | undefined>
}
let before: Before

const findHome = async (depth = 0) => {
  const { docs } = await payload.find({
    collection: 'pages',
    where: { slug: { equals: 'home' } },
    depth,
    limit: 10,
    pagination: false,
  })
  return docs
}

const categoriesBySlug = async () => {
  const { docs } = await payload.find({
    collection: 'categories',
    where: { slug: { in: SLUGS } },
    depth: 0,
    pagination: false,
  })
  return docs
}

const seedOrixas = async () => {
  const { docs } = await payload.find({
    collection: 'orixas',
    where: { title: { in: SEED_ORIXAS.map((o) => o.title) } },
    depth: 0,
    pagination: false,
  })
  return docs
}

const block = <T extends NonNullable<Page['layout']>[number]['blockType']>(page: Page, type: T) => {
  const found = page.layout?.find((b) => b.blockType === type)
  if (!found) throw new Error(`bloco "${type}" não existe`)
  return found as Extract<NonNullable<Page['layout']>[number], { blockType: T }>
}

const strip = <T extends { id?: unknown; createdAt?: unknown; updatedAt?: unknown }>(doc: T) => {
  const { id: _id, createdAt: _c, updatedAt: _u, ...data } = doc
  return data
}

beforeAll(async () => {
  payload = await getPayload({ config: await config })
  const [header, footer, homes, categories, orixas] = await Promise.all([
    payload.findGlobal({ slug: 'header', depth: 0 }),
    payload.findGlobal({ slug: 'footer', depth: 0 }),
    findHome(),
    categoriesBySlug(),
    seedOrixas(),
  ])
  before = {
    header,
    footer,
    home: homes[0] ?? null,
    icons: new Map(categories.map((c) => [c.id, c.icon])),
    thrones: new Map(orixas.map((o) => [o.id, o.throne])),
  }
  await seedHome(payload)
}, 120_000)

afterAll(async () => {
  // Global nunca salvo (banco novo, como o da CI) não tem como voltar ao "nada": os dados
  // padrão que o Payload devolve não passam na validação por cima do seed (o link do destaque
  // vem como `reference` sem página, e o texto do seed fica). Aí o seed da home fica.
  if (before.header.updatedAt) {
    await payload.updateGlobal({ slug: 'header', data: strip(before.header), context })
  }
  if (before.footer.updatedAt) {
    await payload.updateGlobal({ slug: 'footer', data: strip(before.footer), context })
  }
  if (before.home) {
    await payload.update({
      collection: 'pages',
      id: before.home.id,
      data: strip(before.home),
      context,
    })
  }
  for (const [id, icon] of before.icons) {
    await payload.update({ collection: 'categories', id, data: { icon: icon ?? null }, context })
  }
  for (const [id, throne] of before.thrones) {
    await payload.update({ collection: 'orixas', id, data: { throne: throne ?? null }, context })
  }
  // o que o seed (ou este teste) criou: home, categorias, Orixás
  await deleteDocsCreatedSince(startedAt)
}, 120_000)

describe('seedHome: a página home', () => {
  test('uma home publicada, sem o hero do template, com os blocos na ordem do protótipo', async () => {
    const homes = await findHome()
    expect(homes).toHaveLength(1)
    const home = homes[0]!
    expect(home._status).toBe('published')
    expect(home.hero?.type).toBe('none')
    expect(home.layout?.map((b) => b.blockType)).toEqual(ORDER)
  })

  test('título e descrição da página (SEO) em pt-BR', async () => {
    const [home] = await findHome()
    expect(home!.meta?.title).toBeTruthy()
    expect(home!.meta?.description).toBeTruthy()
    expect(`${home!.meta?.title} ${home!.meta?.description}`).not.toMatch(/payload|template/i)
  })

  test('hero real (sem exemplo): texto do protótipo e os 12 Orixás com o Trono, em ordem', async () => {
    const [home] = await findHome(1)
    const hero = block(home!, 'heroOrixas')
    expect(hero.title).toBe('Tudo para o seu axé, em um só lugar')
    expect('isExample' in hero).toBe(false)
    expect(hero.secondaryLink).toMatchObject({ label: 'Monte seu congá' })
    const slides = (hero.slides ?? []).map((s) => s.orixa as Orixa)
    expect(slides.map((o) => [o.title, o.throne])).toEqual(
      SEED_ORIXAS.map((o) => [o.title, o.throne]),
    )
  })

  test('o fictício do protótipo vai marcado como exemplo', async () => {
    const [home] = await findHome()
    const cards = block(home!, 'featureCards').cards ?? []
    expect(cards).toHaveLength(3)
    for (const card of cards) expect(card.isExample, card.title).toBe(true)

    const showcase = block(home!, 'productShowcase')
    expect(showcase.isExample).toBe(true)
    expect(showcase.exampleCards).toHaveLength(8)

    expect(block(home!, 'editorialStory').isExample).toBe(true)
    // Ofertas, prova social, blog e newsletter só existem como exemplo (sem checkbox)
    expect(block(home!, 'weeklyOffers').cards).toHaveLength(4)
    expect(block(home!, 'socialProof').testimonials).toHaveLength(3)
    expect(block(home!, 'blogTeaser').posts).toHaveLength(3)
    expect(block(home!, 'newsletter').title).toBeTruthy()
  })

  test('"Compre por finalidade" com os 4 cartões do protótipo (conteúdo real)', async () => {
    const [home] = await findHome()
    const purpose = block(home!, 'purposeCards')
    expect((purpose.cards ?? []).map((c) => c.title)).toEqual([
      'Por Orixá',
      'Proteção',
      'Monte seu congá',
      'Para iniciantes',
    ])
    // a seta é do componente: o texto vai sem ela
    for (const card of purpose.cards ?? []) expect(card.linkLabel).not.toContain('→')
  })
})

describe('seedHome: cabeçalho e rodapé', () => {
  test('cabeçalho: avisos, submenus, Institucional, extras e sugestões são exemplo', async () => {
    const header = await payload.findGlobal({ slug: 'header', depth: 0 })
    expect(header.announcements).toHaveLength(3)
    for (const a of header.announcements ?? []) expect(a.isExample, a.text).toBe(true)

    // um submenu por categoria, na ordem do catálogo
    const categories = await categoriesBySlug()
    const idOf = new Map(categories.map((c) => [c.slug, c.id]))
    expect((header.megaMenus ?? []).map((m) => m.category)).toEqual(SLUGS.map((s) => idOf.get(s)))
    for (const menu of header.megaMenus ?? []) {
      expect(menu.isExample).toBe(true)
      expect(menu.columns).toHaveLength(2)
      expect(menu.feature?.text).toBeTruthy()
    }

    expect(header.institutional).toMatchObject({ label: 'Institucional', isExample: true })
    expect(header.institutional?.columns?.map((c) => c.title)).toEqual(['A loja', 'Ajuda'])
    expect(header.extras).toMatchObject({ showFavorites: true, isExample: true })
    expect(header.extras?.exampleWhatsapp).toBeTruthy()
    expect(header.searchSuggestions?.isExample).toBe(true)
    expect(header.searchSuggestions?.terms?.map((r) => r.term)).toEqual([
      'firma iemanjá',
      'ametista',
      'óleo de alecrim',
      'Firmas',
      'Pingentes',
      'Pedras naturais',
      'Kits',
    ])
  })

  test('rodapé: só o real fica sem exemplo ("Acompanhar pedido", Pix/Visa/Master/Elo, texto da marca)', async () => {
    const footer = await payload.findGlobal({ slug: 'footer', depth: 0 })
    expect(footer.trust).toHaveLength(4)
    for (const t of footer.trust ?? []) expect(t.isExample, t.text).toBe(true)
    expect(footer.about).toBeTruthy()
    expect(footer.paymentMethods?.map((p) => [p.label, p.isExample])).toEqual([
      ['Pix', false],
      ['Visa', false],
      ['Master', false],
      ['Elo', false],
      ['Boleto', true],
    ])
    expect(footer.columns?.map((c) => c.title)).toEqual(['Institucional', 'Ajuda'])
    const links = (footer.columns ?? []).flatMap((c) => c.links ?? [])
    const real = links.filter((l) => !l.isExample)
    expect(real.map((l) => [l.link.label, l.link.url])).toEqual([
      ['Acompanhar pedido', '/find-order'],
    ])
    expect(links.length).toBeGreaterThan(1)
    expect(footer.seo).toMatchObject({ isExample: true })
    expect(footer.seo?.title).toBeTruthy()
    expect(footer.legal).toMatchObject({ isExample: true, madeWith: 'Feito com axé no Brasil' })
    expect(footer.legal?.cnpj).toBeTruthy()
  })

  test('nenhum "frete grátis" na home de exemplo: o aviso e a faixa falam do envio pelos Correios', async () => {
    const [header, footer, [home]] = await Promise.all([
      payload.findGlobal({ slug: 'header', depth: 0 }),
      payload.findGlobal({ slug: 'footer', depth: 0 }),
      findHome(),
    ])
    for (const doc of [header, footer, home])
      expect(JSON.stringify(doc)).not.toMatch(/frete grátis/i)
    expect(header.announcements?.[0]?.text).toBe('Envio pelos Correios para todo o Brasil')
    expect(footer.trust?.[0]).toMatchObject({
      icon: 'truck',
      text: 'Envio pelos Correios para todo o Brasil',
    })
  })
})

/** Endereço do link `label` da coluna `column` no submenu da categoria `slug`. */
const submenuUrl = (
  header: Omit<Header, 'id'>,
  ids: Map<string, number>,
  slug: string,
  column: string,
  label: string,
) => {
  const menu = (header.megaMenus ?? []).find((m) => m.category === ids.get(slug))
  const links = menu?.columns?.find((c) => c.title === column)?.links ?? []
  const found = links.find((l) => l.link.label === label)
  if (!found) throw new Error(`${slug} › ${column} › ${label} não existe`)
  return found.link.url
}

describe('seedHome: submenus levam à categoria já filtrada', () => {
  test('"Ogum" da coluna "Por Orixá" de Guias → /categoria/guias?linha=ogum', async () => {
    const header = await payload.findGlobal({ slug: 'header', depth: 0 })
    const ids = new Map((await categoriesBySlug()).map((c) => [c.slug!, c.id]))
    expect(submenuUrl(header, ids, 'guias', 'Por Orixá', 'Ogum')).toBe(
      '/categoria/guias?linha=ogum',
    )
  })
})

describe('headerData: o filtro de cada link do submenu', () => {
  const ids = new Map(CATEGORIES.map((title, i) => [slugifyPt(title), i + 1]))
  const categoryIds = Object.fromEntries(CATEGORIES.map((title, i) => [title, i + 1])) as Record<
    (typeof CATEGORIES)[number],
    number
  >
  const header = headerData({
    categoryIds,
    lists: {
      linha: SEED_ORIXAS.map(({ title }) => ({ title, slug: slugifyPt(title) })),
      // "Figa" só para provar a coluna "Proteção" (o seed não cadastra essa finalidade)
      finalidade: [
        { title: 'Proteção', slug: 'protecao' },
        { title: 'Figa', slug: 'figa' },
      ],
      // sem acento no cadastro: o rótulo "Miçanga" casa mesmo assim
      material: [
        { title: 'Micanga', slug: 'micanga' },
        { title: 'Cristal', slug: null },
      ],
    },
  })
  const url = (slug: string, column: string, label: string) =>
    submenuUrl(header, ids, slug, column, label)

  test('"Por Orixá" e "Por linha" → ?linha=<slug do Orixá> (inclusive "Firmas de …")', () => {
    expect(url('guias', 'Por Orixá', 'Ogum')).toBe('/categoria/guias?linha=ogum')
    expect(url('pingentes', 'Por Orixá', 'Oxalá')).toBe('/categoria/pingentes?linha=oxala')
    expect(url('firmas', 'Por linha', 'Firmas de Oxumaré')).toBe('/categoria/firmas?linha=oxumare')
    expect(url('firmas', 'Por linha', 'Firmas de Oxum')).toBe('/categoria/firmas?linha=oxum')
    expect(url('firmas', 'Por linha', 'Firmas de Obá')).toBe('/categoria/firmas?linha=oba')
  })

  test('"Por material" → ?material=; "Proteção" → ?finalidade= (sem ligar para acento)', () => {
    expect(url('guias', 'Por material', 'Miçanga')).toBe('/categoria/guias?material=micanga')
    expect(url('chaveiros', 'Proteção', 'Figa')).toBe('/categoria/chaveiros?finalidade=figa')
  })

  test('rótulo que não é item cadastrado (ou sem slug), coluna que não é filtro e destaque → a categoria', () => {
    expect(url('guias', 'Por material', 'Cristal')).toBe('/categoria/guias')
    expect(url('guias', 'Por material', 'Ver todas →')).toBe('/categoria/guias')
    expect(url('chaveiros', 'Proteção', 'Olho grego')).toBe('/categoria/chaveiros')
    expect(url('velas', 'Por cor', 'Branca')).toBe('/categoria/velas')
    expect(url('aromaterapia', 'Óleos essenciais', 'Alecrim')).toBe('/categoria/aromaterapia')
    for (const menu of header.megaMenus ?? []) {
      const slug = [...ids].find(([, id]) => id === menu.category)![0]
      expect(menu.feature?.link?.url).toBe(`/categoria/${slug}`)
      expect(menu.isExample).toBe(true)
    }
  })
})

describe('seedHome: catálogo', () => {
  test('as 8 categorias, cada uma com o ícone do protótipo', async () => {
    const categories = await categoriesBySlug()
    expect(categories.map((c) => c.slug).sort()).toEqual([...SLUGS].sort())
    for (const title of CATEGORIES) {
      const doc = categories.find((c) => c.slug === slugifyPt(title))!
      expect(doc.icon, title).toBe(CATEGORY_ICONS[title])
    }
  })

  test('categoria sem ícone e Orixá sem Trono são completados', async () => {
    const firmas = (await categoriesBySlug()).find((c) => c.slug === 'firmas')!
    await payload.update({ collection: 'categories', id: firmas.id, data: { icon: null }, context })
    const oxum = (await seedOrixas()).find((o) => o.title === 'Oxum')!
    await payload.update({ collection: 'orixas', id: oxum.id, data: { throne: null }, context })

    await seedHome(payload)

    const firmasAfter = await payload.findByID({ collection: 'categories', id: firmas.id })
    expect(firmasAfter.icon).toBe('goblet')
    const oxumAfter = await payload.findByID({ collection: 'orixas', id: oxum.id })
    expect(oxumAfter.throne).toBe('Trono do Amor')
  }, 60_000)

  // P-2035: o nome é único (D-0030). Uma "Firmas" que o dono deixou com outro slug não pode
  // virar uma 2ª criação (que falharia no nome repetido e pararia o seed da home).
  test('categoria que já existe com outro slug é achada pelo nome, sem criar outra', async () => {
    const firmas = (await categoriesBySlug()).find((c) => c.slug === 'firmas')!
    const ownSlug = `firmas-do-dono-${ts}`
    await payload.update({
      collection: 'categories',
      id: firmas.id,
      // sem o `generateSlug`, que refaria o slug a partir do nome
      data: { slug: ownSlug, generateSlug: false },
      context,
    })
    try {
      await seedHome(payload)

      const { docs } = await payload.find({
        collection: 'categories',
        where: { title: { equals: 'Firmas' } },
        depth: 0,
        pagination: false,
      })
      expect(docs.map((c) => [c.id, c.slug])).toEqual([[firmas.id, ownSlug]])
    } finally {
      await payload.update({
        collection: 'categories',
        id: firmas.id,
        data: { slug: 'firmas', generateSlug: firmas.generateSlug },
        context,
      })
    }
  }, 60_000)
})

describe('seedHome: de novo, sem duplicar nem apagar', () => {
  test('rodar outra vez não duplica nada, não apaga o que é do dono e não sobe mídia', async () => {
    const extra = await payload.create({
      collection: 'categories',
      data: { title: `Do dono ${ts}`, slug: `do-dono-${ts}` },
      context,
    })
    const media = await payload.count({ collection: 'media' })

    await seedHome(payload)

    expect(await findHome()).toHaveLength(1)
    const [home] = await findHome()
    expect(home!.layout).toHaveLength(ORDER.length)
    expect(await categoriesBySlug()).toHaveLength(CATEGORIES.length)
    expect(await seedOrixas()).toHaveLength(SEED_ORIXAS.length)
    const header = await payload.findGlobal({ slug: 'header', depth: 0 })
    expect(header.announcements).toHaveLength(3)
    expect(header.megaMenus).toHaveLength(CATEGORIES.length)
    const footer = await payload.findGlobal({ slug: 'footer', depth: 0 })
    expect(footer.trust).toHaveLength(4)
    expect(await payload.findByID({ collection: 'categories', id: extra.id })).toBeTruthy()
    expect(await payload.count({ collection: 'media' })).toEqual(media)
  }, 60_000)
})
