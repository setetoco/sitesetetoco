import { existsSync, globSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, test } from 'vitest'

/**
 * Arquivos do Claude Code (D-0031 e D-0081; docs/09-engenharia/claude-code.md): o CLAUDE.md
 * importa o AGENTS.md, e os dois juntos ficam curtos; o AGENTS.md diz quem faz o quê, antes
 * dos blocos do Next, e só cita agente, skill e comando que existe; toda regra por pasta
 * tem `paths:` que acha arquivo; todo caminho citado existe; skills e agentes têm nome e
 * descrição; skill de terceiro diz de onde veio e a licença; o manual de cada chefe
 * só cita peça que existe; o settings.json bloqueia o ambiente, pergunta antes do push e
 * tira a assinatura.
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

/** A parte nossa do AGENTS.md: o resto o `next dev` escreve e recria. */
const withoutNextBlocks = (markdown: string): string => markdown.replace(NEXT_BLOCK, '').trim()

/** Os agentes da tabela de agentes: a 1ª coluna só com o nome, `| \`nome\` | … |`. */
const agentsInTable = (markdown: string): string[] =>
  [...markdown.matchAll(/^\|\s*`([^`]+)`\s*\|/gm)]
    .map((m) => m[1])
    .filter((name) => !name.startsWith('/'))

/** O texto de uma seção `## Título`, até a próxima. */
const section = (markdown: string, title: string): string =>
  markdown.split(/^## /m).find((part) => part.startsWith(`${title}\n`)) ?? ''

/** Tudo que o texto cita entre crases, uma vez cada. */
const inBackticks = (markdown: string): string[] => [
  ...new Set([...markdown.matchAll(/`([^`\n]+)`/g)].map((m) => m[1])),
]

const mdIn = (dir: string): string[] =>
  existsSync(path.join(ROOT, dir))
    ? readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' })
        .filter((f) => f.endsWith('.md'))
        .map((f) => path.join(dir, f))
    : []

const RULES = mdIn('.claude/rules')
/** O manual de cada chefe: diz que cargo entra e que skills e agentes ele combina. */
/** Seções numeradas e cargos (linhas `| **Agente …**`) que cada manual tem de ter. */
const CHIEF_SHAPE: Record<string, { sections: number; roles: number }> = {
  'chefe-planejamento': { sections: 6, roles: 4 },
  'chefe-engenharia': { sections: 8, roles: 8 },
  'chefe-qualidade': { sections: 8, roles: 14 },
  'chefe-operacoes': { sections: 6, roles: 7 },
  'chefe-loja': { sections: 6, roles: 6 },
}
const CHIEF_MANUALS = [
  '.claude/skills/chefe-planejamento/SKILL.md',
  '.claude/skills/chefe-engenharia/SKILL.md',
  '.claude/skills/chefe-qualidade/SKILL.md',
  '.claude/skills/chefe-operacoes/SKILL.md',
  '.claude/skills/chefe-loja/SKILL.md',
]
const OUR_SKILLS = [
  '.claude/skills/verificar/SKILL.md',
  '.claude/skills/pronto/SKILL.md',
  ...CHIEF_MANUALS,
]
const AGENTS = mdIn('.claude/agents')
const SKILLS = readdirSync(path.join(ROOT, '.claude/skills'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

/** Os agentes de plugin que a loja usa (D-0080): não têm arquivo aqui. */
const PLUGIN_AGENTS = [
  'pr-review-toolkit:comment-analyzer',
  'pr-review-toolkit:pr-test-analyzer',
  'pr-review-toolkit:silent-failure-hunter',
  'pr-review-toolkit:type-design-analyzer',
]
/**
 * O que o AGENTS.md e os manuais citam e não está no repositório: conferido no PC, com os
 * plugins ligados. A lista é escrita à mão: reconferir quando um plugin mudar de versão.
 */
const FROM_OUTSIDE = [
  '/code-review',
  '/security-review',
  '/simplify',
  '/mp-review',
  '/pr-review-toolkit:review-pr',
  'Explore',
  'Plan',
  'claude-code-guide',
  'claude-md-management:claude-md-improver',
  'code-reviewer',
  'code-simplifier',
  'frontend-design:frontend-design',
  'general-purpose',
  'mercadopago:mp-integration-expert',
  'mercadopago:mp-test-cards',
  'mp-integrate',
  'superpowers:brainstorming',
  'superpowers:dispatching-parallel-agents',
  'superpowers:executing-plans',
  'superpowers:receiving-code-review',
  'superpowers:systematic-debugging',
  'superpowers:test-driven-development',
  'superpowers:verification-before-completion',
  'superpowers:writing-skills',
  'superpowers:writing-plans',
  'web-fetch',
]
/** Palavras entre crases que não são nome de peça. */
const PLAIN_WORDS = [
  'CLAUDE.md',
  'catch',
  'main',
  'max',
  'model: opus',
  'pr-review-toolkit:',
  'ultra',
]

/** Citado entre crases que não é skill, agente, comando, palavra comum nem caminho do repositório. */
function invented(markdown: string): string[] {
  const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> }
  const known = new Set([
    ...SKILLS,
    ...AGENTS.map((file) => path.basename(file, '.md')),
    ...PLUGIN_AGENTS,
    ...FROM_OUTSIDE,
    ...PLAIN_WORDS,
    ...Object.keys(scripts).map((script) => `pnpm ${script}`),
  ])
  // caminho do repositório é conferido no teste dos caminhos
  return inBackticks(markdown).filter((name) => !known.has(name) && citedPaths(name).length === 0)
}

describe('arquivos do Claude Code', () => {
  test('CLAUDE.md termina importando o AGENTS.md, e os dois juntos têm até 200 linhas', () => {
    const lines = read('CLAUDE.md').trimEnd().split('\n')
    expect(lines.at(-1)).toBe('@AGENTS.md')
    // os dois entram inteiros em toda conversa
    expect(lines.length + read('AGENTS.md').trimEnd().split('\n').length).toBeLessThanOrEqual(200)
  })

  test('AGENTS.md: a nossa parte vem antes dos blocos do Next e aponta o CLAUDE.md', () => {
    const file = read('AGENTS.md')
    const ours = withoutNextBlocks(file)
    expect(file.match(NEXT_BLOCK)).not.toBeNull()
    expect(ours).not.toBe('')
    expect(file.startsWith(ours)).toBe(true)
    expect(ours).toContain('`CLAUDE.md`')
  })

  test('AGENTS.md: a tabela tem todo agente da pasta e os do plugin, uma vez cada, e nenhum outro', () => {
    const inFolder = AGENTS.map((file) => frontmatter(read(file)).fields.get('name'))
    const listed = agentsInTable(withoutNextBlocks(read('AGENTS.md')))
    expect([...listed].sort()).toEqual([...inFolder, ...PLUGIN_AGENTS].sort())
  })

  test('AGENTS.md: toda skill da pasta tem o seu momento, e nada citado entre crases é inventado', () => {
    const ours = withoutNextBlocks(read('AGENTS.md'))
    const cited = inBackticks(ours)
    const byMoment = inBackticks(section(ours, 'O caminho de um trabalho'))
    // o /pronto é só do dono: fica em "Fim da etapa"
    expect(SKILLS.filter((skill) => skill !== 'pronto' && !byMoment.includes(skill))).toEqual([])
    expect(cited).toContain('pronto')
    expect(invented(ours)).toEqual([])
  })

  test('o manual de cada chefe tem todas as seções em ordem, todos os cargos e tabelas inteiras', () => {
    const broken = CHIEF_MANUALS.flatMap((file) => {
      if (!existsSync(path.join(ROOT, file))) return [`${file}: não existe`]
      const lines = read(file).split('\n')
      const sections = lines.flatMap((line) => /^## (\d+)\. /.exec(line)?.[1] ?? [])
      const inOrder = sections.every((n, i) => Number(n) === i + 1)
      const cells = (line: string): number => line.split('|').length
      const ragged = lines.filter(
        (line, i) =>
          line.startsWith('|') &&
          lines[i - 1]?.startsWith('|') &&
          cells(line) !== cells(lines[i - 1]),
      )
      const shape = CHIEF_SHAPE[path.basename(path.dirname(file))]
      const roles = lines.filter((line) => line.startsWith('| **Agente')).length
      return [
        ...(sections.length === shape?.sections && inOrder
          ? []
          : [`${file}: seções ${sections.join(', ')}`]),
        ...(roles === shape?.roles ? [] : [`${file}: ${roles} cargos`]),
        ...ragged.map((line) => `${file}: ${line.slice(0, 40)}`),
      ]
    })
    expect(broken).toEqual([])
  })

  test('o manual do chefe de qualidade cita todo agente da tabela do AGENTS.md', () => {
    const manual = '.claude/skills/chefe-qualidade/SKILL.md'
    const cited = existsSync(path.join(ROOT, manual)) ? inBackticks(read(manual)) : []
    const listed = agentsInTable(withoutNextBlocks(read('AGENTS.md')))
    expect(listed.filter((agent) => !cited.includes(agent))).toEqual([])
  })

  test('o manual de cada chefe existe e só cita skill, agente e comando que existe', () => {
    expect(CHIEF_MANUALS.filter((file) => !existsSync(path.join(ROOT, file)))).toEqual([])
    expect(
      CHIEF_MANUALS.flatMap((file) => invented(read(file)).map((n) => `${file}: ${n}`)),
    ).toEqual([])
  })

  test('os plugins de que o AGENTS.md depende estão ligados, e todo plugin ligado é citado nele', () => {
    const { enabledPlugins } = JSON.parse(read('.claude/settings.json')) as {
      enabledPlugins?: Record<string, boolean>
    }
    const on = Object.entries(enabledPlugins ?? {})
      .filter(([, enabled]) => enabled)
      .map(([id]) => id.split('@')[0])
    expect(on).toEqual(
      expect.arrayContaining([
        'frontend-design',
        'mercadopago',
        'neon',
        'pr-review-toolkit',
        'security-guidance',
        'typescript-lsp',
      ]),
    )
    // "Security Guidance" no texto, `security-guidance` no settings.json
    const ours = withoutNextBlocks(read('AGENTS.md')).toLowerCase().replaceAll(' ', '-')
    expect(on.filter((plugin) => !ours.includes(plugin))).toEqual([])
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

  test('todo caminho citado no CLAUDE.md, no AGENTS.md, nas regras, skills e agentes existe', () => {
    const dead = ['CLAUDE.md', 'AGENTS.md', ...RULES, ...OUR_SKILLS, ...AGENTS].flatMap((file) =>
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
    const table = 'O `x`.\n\n| `a` | com o `b` |\n| `p:c` | y |\n| `/d` | z |\n| 1. Ver | `e` |\n'
    expect(agentsInTable(table)).toEqual(['a', 'p:c'])
    expect(section('# T\n\n## A\num\n\n## B\ndois\n', 'A')).toBe('A\num\n\n')
    expect(inBackticks('O `x`, o `y` e o `x`.')).toEqual(['x', 'y'])
    const cited =
      'O `revisor`, o `Plan`, `pnpm check`, `docs/README.md`, `docs/NN-nome.md` e o `nao-existe`.'
    expect(invented(cited)).toEqual(['docs/NN-nome.md', 'nao-existe'])
  })
})
