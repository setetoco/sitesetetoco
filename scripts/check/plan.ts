/**
 * Plano do `pnpm check` (nível 2 do "Pronto", docs/07-qualidade/pronto.md): a partir dos
 * arquivos que o ramo mudou, decide o que conferir. Função pura; quem roda é run.ts.
 */

export interface Step {
  readonly name: string
  readonly command: string
  readonly args: readonly string[]
}

interface Skipped {
  readonly name: string
  readonly reason: string
}

export interface CheckInput {
  /** Caminhos relativos à raiz dos arquivos que existem e mudaram. */
  readonly changed: readonly string[]
  /** Caminhos apagados: não passam por lint nem Prettier, mas quem os usava precisa conferir. */
  readonly deleted?: readonly string[]
  /** Arquivo de ambiente de dev presente (o knip carrega os configs com ele). */
  readonly hasDevEnv: boolean
  /** Arquivo de ambiente de teste presente (o setup do Vitest exige). */
  readonly hasTestEnv: boolean
  /** Commit ou ramo de onde este ramo partiu. */
  readonly base: string
}

export interface CheckPlan {
  readonly steps: readonly Step[]
  readonly skipped: readonly Skipped[]
}

const LINTABLE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/
const TYPED = /\.(ts|tsx|mts|cts)$|^(tsconfig\.json|package\.json)$/
const CODE = /^(src|tests|scripts)\/|^[^/]+\.(ts|mts|mjs|js)$|^package\.json$/
const COLOR = /^src\/app\/\(app\)\/tokens\.css$|^scripts\/contrast\//
const DOCS = /^docs\/|^(README|CLAUDE|AGENTS)\.md$|^\.env\.example$|^\.(claude|github)\//

const VITEST = ['exec', 'vitest', 'run', '--config', './vitest.config.mts']
/** O começo do nome basta para o Vitest: `docs-` pega os dois arquivos dos docs, e um novo. */
const DOC_TESTS = ['tests/int/docs-', 'tests/int/claude-files.int.spec.ts']
const NO_TEST_ENV = 'sem o arquivo de ambiente de teste (o setup do Vitest exige)'
const NO_ENV = 'sem os arquivos de ambiente (rodam no PC do dono e, depois do push, na CI)'

export function planCheck({
  changed,
  deleted = [],
  hasDevEnv,
  hasTestEnv,
  base,
}: CheckInput): CheckPlan {
  const steps: Step[] = []
  const skipped: Skipped[] = []
  const touched = [...changed, ...deleted]
  if (touched.length === 0) return { steps, skipped }

  const lintable = changed.filter((f) => LINTABLE.test(f))
  const code = touched.some((f) => CODE.test(f))

  if (lintable.length > 0) {
    steps.push({
      name: 'eslint',
      command: 'pnpm',
      args: [
        'exec',
        'eslint',
        '--cache',
        '--cache-location',
        'node_modules/.cache/eslint/',
        '--no-warn-ignored',
        ...lintable,
      ],
    })
  }
  if (changed.length > 0) {
    steps.push({
      name: 'prettier',
      command: 'pnpm',
      args: ['exec', 'prettier', '--check', '--ignore-unknown', ...changed],
    })
  }
  if (touched.some((f) => TYPED.test(f))) {
    steps.push({ name: 'tsc', command: 'pnpm', args: ['exec', 'tsc', '--noEmit'] })
  }
  if (touched.some((f) => COLOR.test(f))) {
    steps.push({ name: 'contrast', command: 'pnpm', args: ['contrast'] })
  }
  if (code) {
    if (hasDevEnv && hasTestEnv) {
      steps.push({ name: 'knip', command: 'pnpm', args: ['exec', 'knip'] })
      steps.push({ name: 'vitest', command: 'pnpm', args: [...VITEST, '--changed', base] })
    } else {
      skipped.push({ name: 'knip', reason: NO_ENV }, { name: 'vitest', reason: NO_ENV })
    }
  }
  if (touched.some((f) => DOCS.test(f))) {
    if (hasTestEnv) {
      steps.push({
        name: 'docs',
        command: 'pnpm',
        args: [...VITEST, ...DOC_TESTS],
      })
    } else {
      skipped.push({ name: 'docs', reason: NO_TEST_ENV })
    }
  }
  return { steps, skipped }
}
