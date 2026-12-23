// @vitest-environment node
import { existsSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, test } from 'vitest'

import { headings, proseOf, readRepo, REPO_FILES, slugOf } from '../helpers/docs'

/**
 * Regras da documentação (docs/09-engenharia/documentacao.md, regras 4 a 7 e 13): todo doc está no
 * índice (docs/README.md) e tem o cabeçalho padrão; todo caminho, link, âncora e título de seção
 * citado existe; nada de `arquivo:linha`; nenhuma linha acima do teto. Os registros (pendências,
 * decisões, lançamento, variáveis) estão em `docs-registros.int.spec.ts`.
 */

const INDEX = 'docs/README.md'
const DOC_FILES = REPO_FILES.filter((f) => f.startsWith('docs/') && f.endsWith('.md'))
const isHistory = (file: string): boolean => file.startsWith('docs/historico/')
const isAdr = (file: string): boolean => file.startsWith('docs/10-decisoes/adr/')

/** Os docs que valem hoje, conferidos por inteiro: os de `docs/`, menos o histórico, e estes 2. */
const LIVING_DOCS = [
  'README.md',
  'src/fonts/FONTES.md',
  ...DOC_FILES.filter((file) => !isHistory(file)),
]

/** Todo Markdown com link nosso. O texto da skill `payload` é do autor, com 4 âncoras quebradas. */
const LINKED_FILES = REPO_FILES.filter(
  (f) => f.endsWith('.md') && !f.startsWith('.claude/skills/payload/'),
)

/** Textos que citam a seção de um doc: os próprios docs e os comentários do código. */
const CITING_FILES = REPO_FILES.filter(
  (f) => /\.(md|tsx?|mts|mjs|js|s?css|sh|ya?ml)$/.test(f) && !isHistory(f) && !isSpec(f),
)

/** Este arquivo: os exemplos de mentira dos detectores não contam. */
function isSpec(file: string): boolean {
  return file === 'tests/int/docs-index.int.spec.ts'
}

// `.claude/worktrees/` é da máquina de cada um: fora do git.
const REPO_PATH =
  /^(src|tests|scripts|docs|public|patches|\.github|\.claude(?!\/worktrees))\/[^\s]*$/
const PLACEHOLDER = /[*<>{}]|\bNN\b|AAAA|NNNN/

/** Caminhos do repositório citados entre crases, sem os de exemplo. */
function codePaths(markdown: string): string[] {
  const found: string[] = []
  for (const [, token] of proseOf(markdown).matchAll(/`([^`\s]+)`/g)) {
    if (REPO_PATH.test(token) && !PLACEHOLDER.test(token)) found.push(token)
  }
  return found
}

/** Citações `arquivo:linha` (proibidas). */
function lineRefs(markdown: string): string[] {
  return [...proseOf(markdown).matchAll(/`([^`\s]+\.[a-z]{2,4}:\d+[^`]*)`/g)].map((m) => m[1])
}

/** O teto de uma linha de doc (ou de tabela): o texto que cresce sem teto deixa de ser lido. */
const MAX_LINE = 1500

/** Linhas acima do teto, com o tamanho; o alinhamento das tabelas (espaços) não conta. */
function longLines(markdown: string): string[] {
  return markdown.split('\n').flatMap((line, i) => {
    const { length } = line.trim().replace(/ {2,}/g, ' ')
    return length > MAX_LINE ? [`linha ${String(i + 1)}, ${String(length)} caracteres`] : []
  })
}

/** Links relativos de Markdown, com a âncora. */
function relativeLinks(markdown: string): string[] {
  return [...proseOf(markdown).matchAll(/\]\(([^)\s]+)(?: "[^"]*")?\)/g)]
    .map((m) => m[1])
    .filter((href) => !/^[a-z]+:/i.test(href))
}

/** Âncoras de um documento: o GitHub numera os títulos repetidos (`#a`, `#a-1`). */
function anchors(markdown: string): Set<string> {
  const seen = new Map<string, number>()
  return new Set(
    headings(markdown).map((heading) => {
      const slug = slugOf(heading)
      const count = seen.get(slug) ?? 0
      seen.set(slug, count + 1)
      return count === 0 ? slug : `${slug}-${String(count)}`
    }),
  )
}

/** O texto de um doc citado, ou `undefined` quando o arquivo não existe. */
type Lookup = (file: string) => string | undefined

/** Links do documento que não abrem: arquivo que não existe ou âncora que ele não tem. */
function deadLinks(file: string, markdown: string, lookup: Lookup): string[] {
  return relativeLinks(markdown).filter((href) => {
    const [target, anchor] = decodeURI(href).split('#')
    const linked = target ? path.normalize(path.join(path.dirname(file), target)) : file
    const text = linked === file ? markdown : lookup(linked)
    if (text === undefined) return true
    return Boolean(anchor) && linked.endsWith('.md') && !anchors(text).has(anchor)
  })
}

// `[doc](doc.md), "Título"`, `[doc](doc.md) (seção Título)` e, no código, `docs/x.md, "Título"`.
const TITLE_AFTER = String.raw`(?:, "([^"\n]{2,80})"|,? \(?seção "?([^";,.)|\n]{2,80}))`
const LINK_SECTION = new RegExp(String.raw`\]\(([^)#\s]+\.md)\)\)?${TITLE_AFTER}`, 'g')
const PATH_SECTION = new RegExp(String.raw`(?<![\w/.-])(docs/[\w/.-]+\.md)\W?${TITLE_AFTER}`, 'g')

/** Seções citadas pelo título, depois do doc, que ele não tem (ou que mudaram de nome). */
function missingSections(file: string, text: string, lookup: Lookup): string[] {
  const prose = file.endsWith('.md') ? proseOf(text) : text
  const cited = [
    ...[...prose.matchAll(LINK_SECTION)].map((m) => ({
      doc: path.normalize(path.join(path.dirname(file), m[1])),
      title: m[2] ?? m[3],
    })),
    ...[...prose.matchAll(PATH_SECTION)].map((m) => ({ doc: m[1], title: m[2] ?? m[3] })),
  ]
  return cited
    .filter(({ doc, title }) => {
      const target = lookup(doc)
      return target === undefined || !headings(target).some((h) => h.startsWith(title.trim()))
    })
    .map(({ doc, title }) => `${doc}, "${title}"`)
}

/** O que falta no cabeçalho do doc (modelos em docs/09-engenharia/documentacao.md). */
function headerProblems(file: string, markdown: string): string[] {
  const [title, , first = '', second = ''] = markdown.split('\n')
  const problems = title.startsWith('# ') ? [] : ['sem título na 1ª linha']
  if (isHistory(file)) return first.startsWith('> ') ? problems : [...problems, 'sem aviso']
  if (isAdr(file)) {
    const status =
      /^> Status: (proposta|aceita|substituída por \d{4})\. · Data: \d{4}-\d{2}-\d{2}\. · Decisão no registro: ./
    return status.test(first) ? problems : [...problems, 'sem a linha "Status"']
  }
  if (!/^> Objetivo: .+ · Ler antes de: .+ · Fonte de verdade de: .+$/.test(first)) {
    problems.push('sem a linha "Objetivo"')
  }
  // O commit só dá para conferir pelo formato: a CI tem um clone de 1 commit, sem o histórico.
  if (!/^> Conferido contra .+ em: \d{4}-\d{2}-\d{2}, commit [0-9a-f]{7,40}\.$/.test(second)) {
    problems.push('sem a linha "Conferido" com data e commit')
  }
  return problems
}

/** Os docs que o índice não cobre: nem ligados por ele, nem dentro de uma pasta ligada. */
function missingFromIndex(docs: readonly string[], linked: ReadonlySet<string>): string[] {
  const covered = (doc: string): boolean => {
    for (let dir = path.dirname(doc); dir !== 'docs' && dir !== '.'; dir = path.dirname(dir)) {
      if (linked.has(dir)) return true
    }
    return false
  }
  return docs.filter((doc) => !linked.has(doc) && !covered(doc))
}

const lookupRepo: Lookup = (file) => {
  if (!existsSync(file)) return undefined
  return file.endsWith('.md') ? readRepo(file) : ''
}

/** Roda um detector em cada arquivo e junta o que ele achou, com o nome do arquivo. */
const inFiles = (files: readonly string[], find: (file: string, text: string) => string[]) =>
  files.flatMap((file) => find(file, readRepo(file)).map((problem) => `${file}: ${problem}`))

describe('documentação', () => {
  test('todo doc de docs/ está no índice (docs/README.md)', () => {
    const linked = new Set(
      relativeLinks(readRepo(INDEX)).map((href) =>
        path.join('docs', href.split('#')[0]).replace(/\/$/, ''),
      ),
    )
    linked.add(INDEX)
    expect(DOC_FILES.length).toBeGreaterThan(50)
    expect(missingFromIndex(DOC_FILES, linked)).toEqual([])
  })

  test('todo doc tem o cabeçalho padrão', () => {
    expect(inFiles(DOC_FILES, headerProblems)).toEqual([])
  })

  test('todo caminho citado nos docs que valem hoje existe', () => {
    const dead = inFiles(LIVING_DOCS, (_, text) => codePaths(text).filter((p) => !existsSync(p)))
    expect(dead).toEqual([])
  })

  test('todo link abre: o arquivo e a âncora existem, também no histórico', () => {
    expect(inFiles(LINKED_FILES, (file, text) => deadLinks(file, text, lookupRepo))).toEqual([])
  })

  test('toda seção citada pelo título existe no doc', () => {
    expect(inFiles(CITING_FILES, (file, text) => missingSections(file, text, lookupRepo))).toEqual(
      [],
    )
  })

  test('os docs que valem hoje não citam arquivo:linha', () => {
    expect(inFiles(LIVING_DOCS, (_, text) => lineRefs(text))).toEqual([])
  })

  test('nenhuma linha dos docs que valem hoje passa de 1.500 caracteres', () => {
    expect(inFiles(LIVING_DOCS, (_, text) => longLines(text))).toEqual([])
  })
})

describe('os detectores acusam o errado e deixam passar o certo', () => {
  const repo: Record<string, string> = {
    'docs/a.md': '# A\n\n## Camadas (z-index)\n\n## Camadas (z-index)\n\n## Âncora — com traço\n',
    'src/x.ts': '',
  }
  const lookup: Lookup = (file) => repo[file]

  test('caminho, link e arquivo:linha, sem olhar os blocos de código', () => {
    const sample = [
      'Ver `src/lib/payment.ts`, `src/x.ts:12`, `.github/a.sh` e [glossário](../glossario.md#a).',
      '`src/<pasta>/NN-nome.md` é exemplo; [site](https://example.com).',
      '```',
      '`src/dentro-do-bloco.ts` e [link](dentro.md)',
      '```',
    ].join('\n')
    expect(codePaths(sample)).toEqual(['src/lib/payment.ts', 'src/x.ts:12', '.github/a.sh'])
    expect(lineRefs(sample)).toEqual(['src/x.ts:12'])
    expect(relativeLinks(sample)).toEqual(['../glossario.md#a'])
  })

  test('linha longa, sem contar o alinhamento da tabela', () => {
    const [max, spaces] = ['x'.repeat(MAX_LINE), ' '.repeat(MAX_LINE)]
    expect(longLines(`a\n${max}\n| a |${spaces}|`)).toEqual([])
    expect(longLines(`a\n${max}x`)).toEqual(['linha 2, 1501 caracteres'])
  })

  test('link: arquivo e âncora', () => {
    const good =
      '# B\n[a](../a.md) [b](../a.md#camadas-z-index) [c](../a.md#camadas-z-index-1) ' +
      '[d](../a.md#âncora--com-traço) [e](#b) [f](../../src/x.ts)'
    expect(deadLinks('docs/b/b.md', good, lookup)).toEqual([])
    const bad = '# B\n[a](a.md) [b](../a.md#camadas) [c](../a.md#camadas-z-index-2) [d](#a)'
    expect(deadLinks('docs/b/b.md', bad, lookup)).toEqual([
      'a.md',
      '../a.md#camadas',
      '../a.md#camadas-z-index-2',
      '#a',
    ])
  })

  test('seção: entre aspas, depois de "seção" e no comentário do código', () => {
    const good =
      '([a](a.md), "Camadas"). [a](a.md) (seção Camadas). [a](a.md). "Entrar" é outra frase.'
    expect(missingSections('docs/b.md', good, lookup)).toEqual([])
    expect(missingSections('src/x.ts', '// `docs/a.md`, "Camadas"', lookup)).toEqual([])
    const bad = '([a](a.md), "Cores"). [a](a.md), seção Ícones; [z](z.md), "Zês"'
    expect(missingSections('docs/b.md', bad, lookup)).toEqual([
      'docs/a.md, "Cores"',
      'docs/a.md, "Ícones"',
      'docs/z.md, "Zês"',
    ])
    expect(missingSections('src/x.ts', '// (docs/a.md, "Cores")', lookup)).toEqual([
      'docs/a.md, "Cores"',
    ])
  })

  test('cabeçalho: doc, ADR e histórico', () => {
    const goal = '> Objetivo: a. · Ler antes de: b. · Fonte de verdade de: c.'
    const doc = `# T\n\n${goal}\n> Conferido contra o código em: 2026-12-23, commit 03f5385.\n`
    expect(headerProblems('docs/a.md', doc)).toEqual([])
    expect(headerProblems('docs/a.md', doc.replace('03f5385', 'HEAD'))).toHaveLength(1)
    expect(headerProblems('docs/a.md', doc.replace(' · Ler antes de: b.', ''))).toHaveLength(1)
    expect(headerProblems('docs/a.md', 'texto')).toHaveLength(3)
    const adr =
      '# 1 — T\n\n> Status: aceita. · Data: 2026-12-08. · Decisão no registro: nenhuma ainda.'
    expect(headerProblems('docs/10-decisoes/adr/a.md', adr)).toEqual([])
    expect(headerProblems('docs/10-decisoes/adr/a.md', adr.replace('aceita', 'ok'))).toHaveLength(1)
    expect(headerProblems('docs/historico/a.md', '# T\n\n> Histórico, só leitura.')).toEqual([])
    expect(headerProblems('docs/historico/a.md', '# T\n\ntexto')).toEqual(['sem aviso'])
  })

  test('índice: doc solto acusa, doc de pasta ligada não', () => {
    const linked = new Set(['docs/a.md', 'docs/pasta'])
    const docs = ['docs/a.md', 'docs/b.md', 'docs/pasta/c.md', 'docs/pasta/d/e.md']
    expect(missingFromIndex(docs, linked)).toEqual(['docs/b.md'])
  })
})
