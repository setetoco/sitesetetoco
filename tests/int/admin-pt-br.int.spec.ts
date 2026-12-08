import type { Block, Field, SanitizedCollectionConfig, SanitizedGlobalConfig, Tab } from 'payload'
import { formatLabels, toWords } from 'payload'
import { describe, expect, test } from 'vitest'

import config from '@/payload.config'

import { isEnglishText } from '../../scripts/launch/english.ts'

/**
 * Guarda da etapa 1 (painel em pt-BR): nenhum texto de tela do painel definido
 * no projeto fica em inglês. Olha a configuração já saneada do Payload: nome das
 * coleções e globais, grupo do menu, abas, rótulos, descrições, placeholders e
 * opções de campo. Rótulo que o Payload inventou a partir do nome ("Title",
 * "Layouts", aba "Meta") também reprova: o dono veria o nome inglês. Texto do
 * próprio Payload ou de plugin traduzido chega como função ou objeto de
 * tradução e passa. Texto de plugin que a configuração não alcança fica em
 * PLUGIN_TEXT, com o motivo; entrada que deixar de acontecer também reprova.
 */

/** Texto em inglês de plugin, sem override de campo: tratar na etapa 14 (admin). */
const PLUGIN_TEXT: Record<string, string> = {
  'coleção variants.title': 'plugin de e-commerce',
  'coleção variants.title (descrição)': 'plugin de e-commerce',
  'coleção variants.product': 'plugin de e-commerce',
  'coleção variants.group (descrição)': 'plugin de e-commerce (grupo de preços)',
  'coleção variants.options': 'plugin de e-commerce',
  'coleção variantTypes.label': 'plugin de e-commerce',
  'coleção variantTypes.name': 'plugin de e-commerce',
  'coleção variantTypes.options': 'plugin de e-commerce',
  'coleção variantOptions.variantType': 'plugin de e-commerce',
  'coleção variantOptions.label': 'plugin de e-commerce',
  'coleção variantOptions.value': 'plugin de e-commerce',
  'coleção transactions.cart': 'plugin de e-commerce',
  'coleção products.tabs/Detalhes do produto.group (descrição)':
    'plugin de e-commerce (grupo de preços)',
  'coleção products.tabs/meta.title': 'plugin de SEO',
  'coleção products.tabs/meta.image': 'plugin de SEO',
  'coleção products.tabs/meta.image (descrição)': 'plugin de SEO',
  'coleção products.tabs/meta.description': 'plugin de SEO',
  'coleção pages.tabs/meta.title': 'plugin de SEO',
  'coleção pages.tabs/meta.image': 'plugin de SEO',
  'coleção pages.tabs/meta.image (descrição)': 'plugin de SEO',
  'coleção pages.tabs/meta.description': 'plugin de SEO',
  'coleção forms.fields/message.message': 'plugin de formulários',
  'coleção forms.emails': 'plugin de formulários',
  'coleção forms.emails (singular)': 'plugin de formulários',
  'coleção forms.emails (plural)': 'plugin de formulários',
  'coleção forms.emails.row.replyTo (placeholder)': 'plugin de formulários',
  'coleção forms.emails.row.emailFrom (placeholder)': 'plugin de formulários',
  'coleção form-submissions.form': 'plugin de formulários',
  'coleção form-submissions.submissionData': 'plugin de formulários',
  'coleção form-submissions.submissionData (singular)': 'plugin de formulários',
  'coleção form-submissions.submissionData (plural)': 'plugin de formulários',
  'coleção form-submissions.submissionData.field': 'plugin de formulários',
  'coleção form-submissions.submissionData.value': 'plugin de formulários',
}

/** Nome (campo ou coleção) cujo rótulo automático também é português: não conta como "sem rótulo". */
const SAME_IN_PT = new Set(['link', 'links', 'materials'])

type Problem = { where: string; text: string }
type LooseAdmin = {
  hidden?: boolean
  disabled?: boolean
  description?: unknown
  placeholder?: unknown
}
const adminOf = (field: Field): LooseAdmin => (field.admin ?? {}) as LooseAdmin

const hidden = (field: Field) =>
  ('hidden' in field && field.hidden === true) ||
  adminOf(field).hidden === true ||
  adminOf(field).disabled === true

function checkText(where: string, text: unknown, problems: Problem[]) {
  if (typeof text === 'string' && isEnglishText(text)) problems.push({ where, text: `"${text}"` })
}

/** Rótulo igual ao que o Payload gera sozinho a partir do nome: o dono veria o nome inglês. */
function checkAuto(where: string, text: unknown, auto: string, problems: Problem[]) {
  if (typeof text !== 'string') return
  if (text === auto) problems.push({ where, text: `sem rótulo (o painel mostraria "${text}")` })
  else checkText(where, text, problems)
}

/** `labels` (singular/plural) de array, blocos ou coleção contra os automáticos de `name`. */
function checkLabels(
  where: string,
  labels: { singular?: unknown; plural?: unknown } | undefined,
  name: string,
  problems: Problem[],
) {
  if (!labels) return
  const auto = formatLabels(name)
  checkAuto(`${where} (singular)`, labels.singular, auto.singular, problems)
  checkAuto(`${where} (plural)`, labels.plural, auto.plural, problems)
}

function checkFields(where: string, fields: Field[], problems: Problem[]) {
  for (const field of fields) {
    if (field.type === 'ui' || hidden(field)) continue
    const named = 'name' in field && field.name ? field.name : undefined
    const here = `${where}.${named ?? field.type}`

    const label = (field as { label?: unknown }).label
    if (named && !SAME_IN_PT.has(named)) checkAuto(here, label, toWords(named), problems)
    else checkText(here, label, problems)
    if ('labels' in field && named && !SAME_IN_PT.has(named))
      checkLabels(here, field.labels, named, problems)
    checkText(`${here} (descrição)`, adminOf(field).description, problems)
    checkText(`${here} (placeholder)`, adminOf(field).placeholder, problems)
    if ('options' in field) {
      for (const option of field.options) {
        if (typeof option === 'object')
          checkText(`${here} (opção ${option.value})`, option.label, problems)
      }
    }
    if (field.type === 'tabs') {
      ;(field.tabs as Tab[]).forEach((tab, i) => {
        const tabName =
          'name' in tab && tab.name ? tab.name : typeof tab.label === 'string' ? tab.label : `#${i}`
        if ('name' in tab && tab.name)
          checkAuto(`${here} (aba ${tabName})`, tab.label, toWords(tab.name), problems)
        else checkText(`${here} (aba ${tabName})`, tab.label, problems)
        checkFields(`${here}/${tabName}`, tab.fields, problems)
      })
    } else if ('fields' in field && Array.isArray(field.fields)) {
      checkFields(here, field.fields, problems)
    }
    if (field.type === 'blocks') {
      for (const block of field.blocks as Block[]) {
        checkLabels(`${here} (bloco ${block.slug})`, block.labels, block.slug, problems)
        checkFields(`${here}/${block.slug}`, block.fields, problems)
      }
    }
  }
}

function checkCollection(collection: SanitizedCollectionConfig, problems: Problem[]) {
  const where = `coleção ${collection.slug}`
  if (!SAME_IN_PT.has(collection.slug))
    checkLabels(where, collection.labels, collection.slug, problems)
  checkText(`${where} (grupo)`, collection.admin.group, problems)
  checkText(`${where} (descrição)`, collection.admin.description, problems)
  checkFields(where, collection.fields, problems)
}

function checkGlobal(global: SanitizedGlobalConfig, problems: Problem[]) {
  const where = `global ${global.slug}`
  checkAuto(`${where} (rótulo)`, global.label, toWords(global.slug), problems)
  checkText(`${where} (grupo)`, global.admin.group, problems)
  checkText(`${where} (descrição)`, global.admin.description, problems)
  checkFields(where, global.fields, problems)
}

const format = (problems: Problem[]) => problems.map((p) => `${p.where}: ${p.text}`)

describe('painel em pt-BR (etapa 1)', () => {
  test('o detector reconhece rótulo automático, rótulos de array e texto em inglês', () => {
    const problems: Problem[] = []
    checkFields('x', [{ name: 'alt', type: 'text', label: 'Alt' }], problems)
    checkFields('x', [{ name: 'title', type: 'text', label: 'Product Details' }], problems)
    checkFields('x', [{ name: 'title', type: 'text', label: 'Nome' }], problems)
    checkFields('x', [{ name: 'link', type: 'text', label: 'Link' }], problems)
    checkFields(
      'x',
      [
        {
          name: 'layout',
          type: 'array',
          label: 'Seções',
          labels: { singular: 'Layout', plural: 'Layouts' },
          fields: [],
        },
      ],
      problems,
    )
    expect(format(problems)).toEqual([
      'x.alt: sem rótulo (o painel mostraria "Alt")',
      'x.title: "Product Details"',
      'x.layout (singular): sem rótulo (o painel mostraria "Layout")',
      'x.layout (plural): sem rótulo (o painel mostraria "Layouts")',
    ])
  })

  test('coleções: nome, grupo, abas, rótulos, descrições e opções em português', async () => {
    const problems: Problem[] = []
    for (const collection of (await config).collections) {
      if (collection.admin.hidden === true) continue // internas do Payload (preferências, migrações…)
      checkCollection(collection, problems)
    }
    expect(format(problems.filter((p) => !(p.where in PLUGIN_TEXT)))).toEqual([])

    const seen = new Set(problems.map((p) => p.where))
    const stale = Object.keys(PLUGIN_TEXT).filter((where) => !seen.has(where))
    expect(stale, 'exceção de plugin que não acontece mais: apagar de PLUGIN_TEXT').toEqual([])
  })

  test('globais: nome, grupo, rótulos e descrições em português', async () => {
    const problems: Problem[] = []
    for (const global of (await config).globals) checkGlobal(global, problems)
    expect(format(problems)).toEqual([])
  })
})
