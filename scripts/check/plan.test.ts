import { globSync } from 'node:fs'

import { describe, expect, test } from 'vitest'
import { planCheck, type Step } from './plan.ts'

const names = (steps: readonly Step[]) => steps.map((s) => s.name)
const byName = (steps: readonly Step[], name: string) => steps.find((s) => s.name === name)

const FULL_ENV = { hasDevEnv: true, hasTestEnv: true, base: 'origin/base' }

describe('planCheck', () => {
  test('sem arquivo mudado, nada a conferir', () => {
    expect(planCheck({ changed: [], ...FULL_ENV }).steps).toEqual([])
  })

  test('código mudado: lint e Prettier só nos arquivos do ramo, tsc, knip e os testes ligados', () => {
    const plan = planCheck({ changed: ['src/lib/cart.ts', 'README.md'], ...FULL_ENV })
    expect(names(plan.steps)).toEqual(['eslint', 'prettier', 'tsc', 'knip', 'vitest', 'docs'])
    expect(byName(plan.steps, 'eslint')?.args).toContain('src/lib/cart.ts')
    expect(byName(plan.steps, 'eslint')?.args).not.toContain('README.md')
    expect(byName(plan.steps, 'prettier')?.args).toEqual(
      expect.arrayContaining(['src/lib/cart.ts', 'README.md']),
    )
    expect(byName(plan.steps, 'vitest')?.args).toEqual(
      expect.arrayContaining(['--changed', 'origin/base']),
    )
    expect(plan.skipped).toEqual([])
  })

  test('o ESLint usa cache fora do git e não reclama de arquivo ignorado', () => {
    const eslint = byName(planCheck({ changed: ['src/a.tsx'], ...FULL_ENV }).steps, 'eslint')
    expect(eslint?.args).toEqual(
      expect.arrayContaining([
        '--cache',
        '--cache-location',
        'node_modules/.cache/eslint/',
        '--no-warn-ignored',
      ]),
    )
  })

  test('cor mudada roda o contraste', () => {
    const plan = planCheck({ changed: ['src/app/(app)/tokens.css'], ...FULL_ENV })
    expect(names(plan.steps)).toContain('contrast')
  })

  test('doc, instrução do Claude, exemplo de variáveis ou CI mudada roda os testes dos docs', () => {
    const files = [
      'docs/README.md',
      'README.md',
      'CLAUDE.md',
      'AGENTS.md',
      '.claude/rules/telas.md',
      '.env.example',
      '.github/workflows/ci.yml',
    ]
    for (const file of files) {
      const docs = byName(planCheck({ changed: [file], ...FULL_ENV }).steps, 'docs')
      expect(docs?.args, file).toEqual(
        expect.arrayContaining(['tests/int/docs-', 'tests/int/claude-files.int.spec.ts']),
      )
    }
    const other = planCheck({ changed: ['public/README.md', 'src/lib/cart.ts'], ...FULL_ENV })
    expect(names(other.steps)).not.toContain('docs')
  })

  test('o plano dos docs acha os arquivos de teste pelo começo do nome', () => {
    const args = byName(planCheck({ changed: ['README.md'], ...FULL_ENV }).steps, 'docs')?.args
    const filters = args?.filter((arg) => arg.startsWith('tests/')) ?? []
    expect(filters).toHaveLength(2)
    for (const filter of filters) expect(globSync(`${filter}*`), filter).not.toEqual([])
  })

  test('sem os arquivos de ambiente, pula o que precisa deles e diz o motivo', () => {
    const plan = planCheck({
      changed: ['src/lib/cart.ts', 'docs/README.md'],
      hasDevEnv: false,
      hasTestEnv: false,
      base: 'origin/base',
    })
    expect(names(plan.steps)).toEqual(['eslint', 'prettier', 'tsc'])
    expect(plan.skipped.map((s) => s.name)).toEqual(['knip', 'vitest', 'docs'])
    expect(plan.skipped.every((s) => s.reason.length > 0)).toBe(true)
    expect(plan.skipped[0].reason).toContain('na CI')
  })

  test('só o ambiente de teste: o teste dos docs roda; knip e vitest do ramo, não', () => {
    const plan = planCheck({
      changed: ['src/lib/cart.ts', 'docs/README.md'],
      hasDevEnv: false,
      hasTestEnv: true,
      base: 'origin/base',
    })
    expect(names(plan.steps)).toContain('docs')
    expect(plan.skipped.map((s) => s.name)).toEqual(['knip', 'vitest'])
  })

  test('arquivo apagado também confere: tsc, testes ligados e docs; lint e Prettier, não', () => {
    const plan = planCheck({
      changed: [],
      deleted: ['src/lib/foo.ts', 'docs/x.md'],
      ...FULL_ENV,
    })
    expect(names(plan.steps)).toEqual(['tsc', 'knip', 'vitest', 'docs'])
  })
})
