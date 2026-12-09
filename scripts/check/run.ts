import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'

import { planCheck } from './plan.ts'

/**
 * `pnpm check`: nível 2 do "Pronto" (docs/07-qualidade/pronto.md). Confere só o que o ramo
 * mudou desde o ponto de partida, parando na 1ª falha.
 *
 * Ponto de partida, nesta ordem: a variável CHECK_BASE; o `git config branch.<ramo>.base`
 * gravado quando o ramo nasce; o `origin/main`. Os ramos daqui partem uns dos outros, então
 * o `origin/main` costuma pegar mais do que o ramo mudou: gravar a base ao criar o ramo.
 *
 * Só confere se os arquivos de ambiente existem (nunca lê o conteúdo deles).
 */

function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

function lines(text: string): string[] {
  return text.split('\n').filter(Boolean)
}

function baseRef(): string {
  if (process.env.CHECK_BASE) return process.env.CHECK_BASE
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
  try {
    return git('config', '--get', `branch.${branch}.base`)
  } catch {
    return 'origin/main'
  }
}

function changedFiles(base: string): string[] {
  const committed = lines(git('diff', '--name-only', '--diff-filter=d', `${base}...HEAD`))
  const working = lines(git('diff', '--name-only', '--diff-filter=d', 'HEAD'))
  const untracked = lines(git('ls-files', '--others', '--exclude-standard'))
  return [...new Set([...committed, ...working, ...untracked])].filter((f) => existsSync(f))
}

function main(): void {
  const base = baseRef()
  const changed = changedFiles(base)
  const plan = planCheck({
    changed,
    base,
    hasDevEnv: existsSync('.env'),
    hasTestEnv: existsSync('.env.test'),
  })

  console.log(`pnpm check: ${String(changed.length)} arquivo(s) mudado(s) desde ${base}`)
  for (const step of plan.steps) {
    console.log(`\n▶ ${step.name}`)
    const { status } = spawnSync(step.command, step.args, { stdio: 'inherit' })
    if (status !== 0) {
      console.error(`\nFALHA em ${step.name}. Corrigir e rodar de novo.`)
      process.exitCode = 1
      return
    }
  }
  for (const { name, reason } of plan.skipped) {
    console.warn(`AVISO: ${name} não rodou: ${reason}.`)
  }
  console.log(
    plan.steps.length === 0
      ? '\nNada a conferir.'
      : `\nok: ${plan.steps.map((s) => s.name).join(', ')}`,
  )
}

// Executa só como CLI; importável pelos testes.
if (import.meta.main) {
  main()
}
