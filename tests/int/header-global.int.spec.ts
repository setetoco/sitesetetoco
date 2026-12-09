import type {
  ArrayField,
  Field,
  GlobalAfterChangeHook,
  GroupField,
  Payload,
  RelationshipField,
} from 'payload'
import { getPayload, ValidationError } from 'payload'
import { revalidateTag } from 'next/cache'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { toClientHeader } from '@/components/Header/clientHeader'
import { isExampleField } from '@/fields/isExample'
import { Header } from '@/globals/Header'
import { revalidateTags } from '@/lib/cacheTags'
import type { Header as HeaderDoc } from '@/payload-types'
import config from '@/payload.config'

/**
 * Etapa 6, tarefa 4: o conteúdo do cabeçalho (barra de avisos, menus grandes,
 * Institucional, extras e sugestões da busca) vem do global `header`, cada
 * parte com o seu "Conteúdo de exemplo". Salvar o global limpa a tag
 * `global_header`, a mesma que `getCachedGlobal('header')` usa.
 */

const named = (fields: Field[], name: string): Field => {
  const found = fields.find((f) => 'name' in f && f.name === name)
  if (!found) throw new Error(`campo "${name}" não existe`)
  return found
}
const array = (fields: Field[], name: string) => {
  const f = named(fields, name)
  expect(f.type, name).toBe('array')
  return f as ArrayField
}
const group = (fields: Field[], name: string) => {
  const f = named(fields, name)
  expect(f.type, name).toBe('group')
  return f as GroupField
}
const expectExample = (fields: Field[]) =>
  expect(named(fields, 'isExample')).toMatchObject(isExampleField())

/** Lista de links: array `links` cujas linhas são um `link()`. */
const expectLinks = (fields: Field[]) => {
  const links = array(fields, 'links')
  expect(named(links.fields, 'link').type).toBe('group')
}
/** Destaque do menu: chamada, texto e link. */
const expectFeature = (fields: Field[]) => {
  const feature = group(fields, 'feature')
  expect(named(feature.fields, 'kicker').type).toBe('text')
  expect(named(feature.fields, 'text').type).toBe('text')
  expect(named(feature.fields, 'link').type).toBe('group')
}
const expectColumns = (fields: Field[]) => {
  const columns = array(fields, 'columns')
  expect(named(columns.fields, 'title').type).toBe('text')
  expectLinks(columns.fields)
  return columns
}

describe('global header: campos do conteúdo', () => {
  test('sem o navItems do exemplo do Payload (o menu vem das categorias)', () => {
    expect(Header.fields.some((f) => 'name' in f && f.name === 'navItems')).toBe(false)
  })

  test('announcements: até 5 avisos com texto obrigatório e trecho em destaque', () => {
    const announcements = array(Header.fields, 'announcements')
    expect(announcements.maxRows).toBe(5)
    expect(named(announcements.fields, 'text')).toMatchObject({ type: 'text', required: true })
    const highlight = named(announcements.fields, 'highlight')
    expect(highlight.type).toBe('text')
    expect((highlight as { required?: boolean }).required).toBeFalsy()
    expectExample(announcements.fields)
  })

  test('megaMenus: categoria pedida ao salvar (validate), até 2 colunas de links e destaque', () => {
    const mega = array(Header.fields, 'megaMenus')
    const category = named(mega.fields, 'category') as RelationshipField
    expect(category).toMatchObject({ type: 'relationship', relationTo: 'categories' })
    // sem `required`: a coluna aceita null, e apagar a categoria só limpa a referência
    // (ON DELETE SET NULL); quem exige a categoria ao salvar é o `validate`
    expect(category.required).toBeFalsy()
    expect(category.validate).toBeTypeOf('function')
    expect(expectColumns(mega.fields).maxRows).toBe(2)
    expectFeature(mega.fields)
    expectExample(mega.fields)
  })

  test('institutional: rótulo "Institucional", colunas e destaque', () => {
    const inst = group(Header.fields, 'institutional')
    expect(named(inst.fields, 'label')).toMatchObject({
      type: 'text',
      defaultValue: 'Institucional',
    })
    expectColumns(inst.fields)
    expectFeature(inst.fields)
    expectExample(inst.fields)
  })

  test('extras: favoritos e WhatsApp de exemplo', () => {
    const extras = group(Header.fields, 'extras')
    expect(named(extras.fields, 'showFavorites').type).toBe('checkbox')
    expect(named(extras.fields, 'exampleWhatsapp').type).toBe('text')
    expectExample(extras.fields)
  })

  test('searchSuggestions: uma lista só de termos (Sugestões)', () => {
    const search = group(Header.fields, 'searchSuggestions')
    expect(named(array(search.fields, 'terms').fields, 'term').type).toBe('text')
    expect(search.fields.map((f) => ('name' in f ? f.name : null))).toEqual(['terms', 'isExample'])
    expectExample(search.fields)
  })
})

describe('revalidateTags no global', () => {
  afterEach(() => vi.mocked(revalidateTag).mockClear())

  const run = (hook: GlobalAfterChangeHook, context: Record<string, unknown>) =>
    hook({
      doc: { id: 1 },
      previousDoc: {},
      req: { context },
    } as unknown as Parameters<GlobalAfterChangeHook>[0])

  test('limpa a tag do global com o perfil "max" e devolve o doc', () => {
    expect(run(revalidateTags('global_header'), {})).toEqual({ id: 1 })
    expect(revalidateTag).toHaveBeenCalledExactlyOnceWith('global_header', 'max')
  })

  test('respeita disableRevalidate (seed e testes fora do Next)', () => {
    run(revalidateTags('global_header'), { disableRevalidate: true })
    expect(revalidateTag).not.toHaveBeenCalled()
  })

  test('o header usa a tag de getCachedGlobal', () => {
    const hooks = Header.hooks?.afterChange ?? []
    expect(hooks).toHaveLength(1)
    run(hooks[0], {})
    expect(revalidateTag).toHaveBeenCalledExactlyOnceWith('global_header', 'max')
  })
})

describe('global header no banco de teste', () => {
  let payload: Payload
  let before: HeaderDoc
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    before = await payload.findGlobal({ slug: 'header', depth: 0 })
  })
  // o global é um só no banco de teste (seed da home, e2e): devolve o que estava lá
  afterAll(async () => {
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...data } = before
    await payload.updateGlobal({ slug: 'header', data, context: { disableRevalidate: true } })
  })

  test('aceita o cabeçalho todo vazio (nada obrigatório fora dos itens) e mantém o padrão do painel', async () => {
    // estado explícito: `data: {}` mesclaria o que outro teste ou o seed gravou antes
    const saved = await payload.updateGlobal({
      slug: 'header',
      data: {
        announcements: [],
        megaMenus: [],
        institutional: { columns: [], isExample: false },
        extras: { showFavorites: false, exampleWhatsapp: null, isExample: false },
        searchSuggestions: { terms: [], isExample: false },
      },
      context: { disableRevalidate: true },
    })
    expect(saved.announcements ?? []).toEqual([])
    expect(saved.megaMenus ?? []).toEqual([])
    expect(saved.institutional?.columns ?? []).toEqual([])
    expect(saved.institutional?.label).toBe('Institucional')
  })

  const context = { disableRevalidate: true }
  const menu = (category: number | null) => ({
    category,
    columns: [
      {
        title: 'Por linha',
        links: [{ link: { type: 'custom' as const, url: '/shop', label: 'Tudo' } }],
      },
    ],
    isExample: false,
  })
  /** Categorias de teste com um submenu cada no cabeçalho. */
  async function categoriesWithSubmenus(names: string[]) {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const created = await Promise.all(
      names.map((name) =>
        payload.create({
          collection: 'categories',
          data: { title: `Categoria ${name} ${stamp}`, slug: `categoria-${name}-${stamp}` },
          context,
        }),
      ),
    )
    await payload.updateGlobal({
      slug: 'header',
      data: { megaMenus: created.map(({ id }) => menu(id)) },
      context,
    })
    return created
  }
  /** Falhou no meio: nenhuma categoria de teste fica no banco (o menu do e2e as mostraria). */
  async function removeTestCategories(slugs: string[]) {
    await payload.updateGlobal({ slug: 'header', data: { megaMenus: [] }, context })
    await payload.delete({ collection: 'categories', where: { slug: { in: slugs } }, context })
  }
  /** Categorias dos submenus que o cabeçalho desenha. */
  const drawnCategories = async () => {
    const header = await payload.findGlobal({ slug: 'header', depth: 0 })
    return (toClientHeader(header, false).megaMenus ?? []).map(({ category }) => category)
  }

  test('apagar uma categoria com submenu: a exclusão passa e só o submenu dela some', async () => {
    const [gone, kept] = await categoriesWithSubmenus(['apagada', 'mantida'])
    try {
      await payload.delete({ collection: 'categories', id: gone!.id, context })
      expect(await drawnCategories()).toEqual([kept!.id])

      await payload.delete({ collection: 'categories', id: kept!.id, context })
      expect(await drawnCategories()).toEqual([])
    } finally {
      await removeTestCategories([gone!.slug!, kept!.slug!])
    }
  })

  test('apagar várias de uma vez (em lote), cada uma com submenu: passa, 5 vezes seguidas', async () => {
    for (let round = 1; round <= 5; round++) {
      const [a, b] = await categoriesWithSubmenus([`lote-a${round}`, `lote-b${round}`])
      try {
        const result = await payload.delete({
          collection: 'categories',
          where: { id: { in: [a!.id, b!.id] } },
          context,
        })
        expect(result.errors, `rodada ${round}`).toEqual([])
        expect(result.docs.map(({ id }) => id).sort(), `rodada ${round}`).toEqual(
          [a!.id, b!.id].sort(),
        )
        expect(await drawnCategories(), `rodada ${round}`).toEqual([])
      } finally {
        await removeTestCategories([a!.slug!, b!.slug!])
      }
    }
  })

  test('salvar um submenu sem categoria: erro em pt-BR, nada gravado', async () => {
    const saved = await payload.findGlobal({ slug: 'header', depth: 0 })
    for (const data of [
      { megaMenus: [menu(null)] },
      { megaMenus: [{ ...menu(null), category: undefined }] },
    ]) {
      const error = await payload.updateGlobal({ slug: 'header', data, context }).then(
        () => null,
        (e: unknown) => e,
      )
      expect(error).toBeInstanceOf(ValidationError)
      expect((error as ValidationError).data.errors).toEqual([
        expect.objectContaining({
          path: 'megaMenus.0.category',
          message: 'Escolha a categoria deste menu.',
        }),
      ])
    }
    const after = await payload.findGlobal({ slug: 'header', depth: 0 })
    expect(after.megaMenus).toEqual(saved.megaMenus)
  })
})
