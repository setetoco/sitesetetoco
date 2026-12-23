import { existsSync, globSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, test } from 'vitest'

/**
 * Arquivos do Claude Code (D-0031; docs/09-engenharia/claude-code.md): o CLAUDE.md fica
 * curto e importa o AGENTS.md; o AGENTS.md é do Next (só uma linha nossa); toda regra
 * por pasta tem `paths:` que acha arquivo; todo caminho citado existe; skills e agentes
 * têm nome e descrição; skill de terceiro diz de onde veio e a licença; o settings.json
 * bloqueia o ambiente, pergunta antes do push e tira a assinatura.
 */

const ROOT = process.cwd()
const read = (rel: string): string => readFileSync(path.join(ROOT, rel), 'utf8')

const NEXT_BLOCK = /<!-- BEGIN:nextjs-[a-z-]+ -->[\s\S]*?<!-- END:nextjs-[a-z-]+ -->/g
const REPO_PATH =
  /(?:^|[\s`(])((?:src|tests|scripts|docs|public|patches|\.claude|\.github)\/[^\s`,;:]*)/gm
const PLACEHOLDER = /[<>{}]|\bNN\b/

/** Caminho que existe, ou glob (`tests/int/mercadopago-*.int.spec.ts`) que acha arquivo. */
const exists = (p: string): boolean =>
  p.includes('*') ? globSync(p, { cwd: ROOT }).length > 0 : existsSync(path.join(ROOT, p))

/** Tira o `)` final que fecha o texto, não o caminho: `(ver src/x.ts)`. Mantém `src/app/(app)/`. */
function dropClosingParen(p: string): string {
  const open = p.split('(').length
  const close = p.split(')').length
  return close > open && p.endsWith(')') ? dropClosingParen(p.slice(0, -1)) : p
}

/** Caminhos do repositório citados no texto (com ou sem crases), sem os de exemplo. */
function citedPaths(markdown: string): string[] {
  return [...markdown.matchAll(REPO_PATH)]
    .map((m) => dropClosingParen(m[1].replace(/[.,]+$/, '')).replace(/[.,]+$/, ''))
    .filter((p) => !PLACEHOLDER.test(p))
}

/** Campos simples do frontmatter YAML (`chave: valor`) e a lista de `paths:`. */
function frontmatter(markdown: string): {
  fields: Map<string, string>
  paths: string[]
  unquoted: string[]
} {
  const block = /^---\n([\s\S]*?)\n---/.exec(markdown)?.[1] ?? ''
  const fields = new Map<string, string>()
  for (const [, key, value] of block.matchAll(/^([A-Za-z]+):[ \t]*(.*)$/gm)) {
    fields.set(key, value.trim())
  }
  const pathsBlock = /^paths:\n((?:[ \t]+-.*\n?)+)/m.exec(block)?.[1] ?? ''
  const paths = [...pathsBlock.matchAll(/-\s*["']?([^"'\n]+)["']?/g)].map((m) => m[1].trim())
  // Sem aspas, `*` no começo vira alias YAML: o frontmatter é ignorado e a regra carrega sempre.
  const unquoted = [...pathsBlock.matchAll(/^[ \t]+-[ \t]*([^"'\s].*)$/gm)].map((m) => m[1])
  return { fields, paths, unquoted }
}

const mdIn = (dir: string): string[] =>
  existsSync(path.join(ROOT, dir))
    ? readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' })
        .filter((f) => f.endsWith('.md'))
        .map((f) => path.join(dir, f))
    : []

const RULES = mdIn('.claude/rules')
const OUR_SKILLS = ['.claude/skills/verificar/SKILL.md', '.claude/skills/pronto/SKILL.md']
const AGENTS = mdIn('.claude/agents')

describe('arquivos do Claude Code', () => {
  test('CLAUDE.md tem até 200 linhas e termina importando o AGENTS.md', () => {
    const lines = read('CLAUDE.md').trimEnd().split('\n')
    expect(lines.length).toBeLessThanOrEqual(200)
    expect(lines.at(-1)).toBe('@AGENTS.md')
  })

  test('AGENTS.md é do Next: fora dos blocos dele, só a linha que aponta o CLAUDE.md', () => {
    const ours = read('AGENTS.md')
      .replace(NEXT_BLOCK, '')
      .split('\n')
      .filter((l) => l.trim() !== '')
    expect(ours).toHaveLength(1)
    expect(ours[0]).toContain('CLAUDE.md')
  })

  test('há regras por pasta, e cada uma tem `paths:` que acha ao menos um arquivo', () => {
    expect(RULES.length).toBeGreaterThan(0)
    const bad = RULES.flatMap((rule) => {
      const { paths, unquoted } = frontmatter(read(rule))
      if (paths.length === 0) return [`${rule}: sem paths`]
      if (unquoted.length > 0) return unquoted.map((g) => `${rule}: ${g} sem aspas`)
      return paths
        .filter((glob) => globSync(glob, { cwd: ROOT }).length === 0)
        .map((glob) => `${rule}: ${glob} não acha arquivo`)
    })
    expect(bad).toEqual([])
  })

  test('skills e agentes do projeto têm nome e descrição', () => {
    const files = [...OUR_SKILLS, ...AGENTS]
    expect(AGENTS.length).toBeGreaterThan(0)
    const bad = files.filter((f) => {
      if (!existsSync(path.join(ROOT, f))) return true
      const { fields } = frontmatter(read(f))
      return !fields.get('name') || !fields.get('description')
    })
    expect(bad).toEqual([])
  })

  test('todo agente do projeto roda no Opus', () => {
    const notOpus = AGENTS.filter((f) => frontmatter(read(f)).fields.get('model') !== 'opus')
    expect(notOpus).toEqual([])
  })

  test('o agente revisor não tem ferramenta de edição; modelo fixo', () => {
    const { fields } = frontmatter(read('.claude/agents/revisor.md'))
    expect(fields.get('disallowedTools')).toMatch(/Edit/)
    expect(fields.get('disallowedTools')).toMatch(/Write/)
    expect(fields.get('disallowedTools')).toMatch(/NotebookEdit/)
    expect(fields.get('model')).toBe('opus')
  })

  test('todo caminho citado no CLAUDE.md, nas regras, skills e agentes existe', () => {
    const dead = ['CLAUDE.md', ...RULES, ...OUR_SKILLS, ...AGENTS].flatMap((file) =>
      citedPaths(read(file))
        .filter((p) => !exists(p))
        .map((p) => `${file}: ${p}`),
    )
    expect(dead).toEqual([])
  })

  test('settings.json bloqueia os arquivos de ambiente, pergunta antes do push e tira a assinatura', () => {
    const settings = JSON.parse(read('.claude/settings.json')) as {
      $schema?: string
      permissions?: { ask?: string[]; deny?: string[] }
      attribution?: { commit?: string; pr?: string; sessionUrl?: boolean }
    }
    expect(settings.$schema).toMatch(/^https:\/\//)
    const deny = settings.permissions?.deny ?? []
    expect(deny).toEqual(expect.arrayContaining(['Read(.env*)', 'Read(!.env.example)']))
    // a exceção vem depois da regra que ela abre
    expect(deny.indexOf('Read(!.env.example)')).toBeGreaterThan(deny.indexOf('Read(.env*)'))
    // D-0075: pergunta antes de publicar, também nas formas `git -C . push` e `git -c x push`
    expect(settings.permissions?.ask ?? []).toEqual(
      expect.arrayContaining(['Bash(git push *)', 'Bash(git * push)', 'Bash(git * push *)']),
    )
    expect(settings.attribution).toEqual({ commit: '', pr: '', sessionUrl: false })
  })

  test('security-guidance vem da loja oficial, que recebe o login; a cópia da conta fica desligada', () => {
    const { enabledPlugins } = JSON.parse(read('.claude/settings.json')) as {
      enabledPlugins?: Record<string, boolean>
    }
    // P-2064: a cópia sincronizada da conta não recebe o login do Claude e pula a revisão
    expect(enabledPlugins?.['security-guidance@claude-plugins-official']).toBe(true)
    expect(enabledPlugins?.['security-guidance@synced']).toBe(false)
  })

  test('settings.json prende o security-guidance no Opus e sem o revisor que abre o ambiente', () => {
    // Sem modelo fixo, a revisão do diff do plugin tenta de novo com Sonnet; o revisor
    // "agêntico" de commit/push roda sem este settings.json e pode abrir os arquivos de
    // ambiente. Detalhes em docs/09-engenharia/claude-code.md.
    const { env } = JSON.parse(read('.claude/settings.json')) as { env?: Record<string, string> }
    expect(env?.SECURITY_REVIEW_MODEL).toMatch(/^claude-opus-/)
    expect(env?.SG_AGENTIC_COMMIT_REVIEW).toBe('0')
  })

  test('toda skill de terceiro traz o LEIA.md com a origem e a licença', () => {
    const ours = OUR_SKILLS.map((file) => path.dirname(file))
    const thirdParty = readdirSync(path.join(ROOT, '.claude/skills'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join('.claude/skills', entry.name))
      .filter((dir) => !ours.includes(dir))
    expect(thirdParty).not.toEqual([])
    const bad = thirdParty.filter((dir) => {
      const file = path.join(dir, 'LEIA.md')
      return !existsSync(path.join(ROOT, file)) || !/https:\/\/[\s\S]*licença/i.test(read(file))
    })
    expect(bad).toEqual([])
  })

  test('os detectores acham o que devem', () => {
    const sample =
      'Ver `src/lib/payment.ts`, docs/README.md. e src/<pasta>/x.ts (exemplo). ' +
      'Rotas `src/app/(app)/checkout/` (e tests/e2e/a.ts), `.claude/x.md`, `tests/int/mp-*.ts`, `.github/ci/a.txt`.'
    expect(citedPaths(sample)).toEqual([
      'src/lib/payment.ts',
      'docs/README.md',
      'src/app/(app)/checkout/',
      'tests/e2e/a.ts',
      '.claude/x.md',
      'tests/int/mp-*.ts',
      '.github/ci/a.txt',
    ])
    expect(exists('tests/int/mercadopago-*.int.spec.ts')).toBe(true)
    expect(exists('tests/int/nada-*.int.spec.ts')).toBe(false)
    const fm = frontmatter('---\nname: a\npaths:\n  - "src/**/*.ts"\n  - tests/**\n---\ntexto')
    expect(fm.fields.get('name')).toBe('a')
    expect(fm.paths).toEqual(['src/**/*.ts', 'tests/**'])
    expect(fm.unquoted).toEqual(['tests/**'])
  })
})
