import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, test } from 'vitest'

/**
 * Regras da documentação (docs/09-engenharia/documentacao.md, regras 5, 6 e 7):
 * todo doc está no índice (docs/README.md), todo caminho citado nos docs da estrutura
 * nova existe, e eles não citam `arquivo:linha`. Os docs antigos entram na conferência
 * de caminhos quando migram para as pastas novas.
 */

const ROOT = process.cwd()
const DOCS = path.join(ROOT, 'docs')
const INDEX = path.join(DOCS, 'README.md')

/** Docs da estrutura nova: conferidos por inteiro. */
function isNewStructure(file: string): boolean {
  const rel = path.relative(DOCS, file)
  return rel === 'README.md' || rel === 'glossario.md' || /^(0\d|10)-[a-z-]+\//.test(rel)
}

/** Texto fora dos blocos de código (os modelos mostram caminhos de mentira). */
function proseOf(markdown: string): string {
  return markdown.replace(/^```[\s\S]*?^```/gm, '')
}

const REPO_PATH = /^(src|tests|scripts|docs|public|patches)\/[^\s]*$/
const PLACEHOLDER = /[*<>{}]|\bNN\b|AAAA|NNNN/

/** Caminhos do repositório citados entre crases, sem os de exemplo. */
function codePaths(markdown: string): string[] {
  const found: string[] = []
  for (const [, token] of proseOf(markdown).matchAll(/`([^`\s]+)`/g)) {
    if (REPO_PATH.test(token) && !PLACEHOLDER.test(token)) found.push(token)
  }
  return found
}

/** Citações `arquivo:linha` (proibidas na estrutura nova). */
function lineRefs(markdown: string): string[] {
  return [...proseOf(markdown).matchAll(/`([^`\s]+\.[a-z]{2,4}:\d+[^`]*)`/g)].map((m) => m[1])
}

/** Links relativos de Markdown, sem âncora. */
function relativeLinks(markdown: string): string[] {
  return [...proseOf(markdown).matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1].split('#')[0])
    .filter((href) => href && !/^[a-z]+:/i.test(href))
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    return statSync(full).isDirectory() ? [full, ...walk(full)] : [full]
  })
}

/** Os docs e as pastas que o índice cobre: tudo em docs/ que não está sob uma pasta já ligada. */
function missingFromIndex(entries: string[], linked: Set<string>): string[] {
  const covered = (p: string): boolean => {
    for (let dir = path.dirname(p); dir.startsWith(DOCS) && dir !== DOCS; dir = path.dirname(dir)) {
      if (linked.has(dir)) return true
    }
    return false
  }
  return entries
    .filter((p) => p.endsWith('.md') && !linked.has(p) && !covered(p))
    .map((p) => path.relative(ROOT, p))
}

const markdownFiles = walk(DOCS).filter((p) => p.endsWith('.md'))

describe('documentação', () => {
  test('todo doc de docs/ está no índice (docs/README.md)', () => {
    const index = readFileSync(INDEX, 'utf8')
    const linked = new Set(
      relativeLinks(index).map((href) => path.resolve(DOCS, href).replace(/\/$/, '')),
    )
    linked.add(INDEX)
    expect(missingFromIndex(walk(DOCS), linked)).toEqual([])
  })

  test('todo caminho citado nos docs da estrutura nova existe', () => {
    const dead = markdownFiles.filter(isNewStructure).flatMap((file) => {
      const text = readFileSync(file, 'utf8')
      const fromRoot = codePaths(text).filter((p) => !existsSync(path.join(ROOT, p)))
      const fromLinks = relativeLinks(text).filter(
        (href) => !existsSync(path.resolve(path.dirname(file), href)),
      )
      return [...fromRoot, ...fromLinks].map((p) => `${path.relative(ROOT, file)}: ${p}`)
    })
    expect(dead).toEqual([])
  })

  test('os docs da estrutura nova não citam arquivo:linha', () => {
    const refs = markdownFiles
      .filter(isNewStructure)
      .flatMap((file) =>
        lineRefs(readFileSync(file, 'utf8')).map((r) => `${path.relative(ROOT, file)}: ${r}`),
      )
    expect(refs).toEqual([])
  })

  test('os detectores acham o que devem e ignoram os blocos de código', () => {
    const sample = [
      'Ver `src/lib/payment.ts`, `src/x.ts:12` e [glossário](../glossario.md#a).',
      '`src/<pasta>/NN-nome.md` é exemplo; [site](https://example.com).',
      '```',
      '`src/dentro-do-bloco.ts`',
      '```',
    ].join('\n')
    expect(codePaths(sample)).toEqual(['src/lib/payment.ts', 'src/x.ts:12'])
    expect(lineRefs(sample)).toEqual(['src/x.ts:12'])
    expect(relativeLinks(sample)).toEqual(['../glossario.md'])
  })
})
