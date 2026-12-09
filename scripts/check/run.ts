import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'

import { planCheck } from './plan.ts'

/**
 * `pnpm check`: nível 2 do "Pronto" (docs/07-qualidade/pronto.md). Confere só o que o ramo
 * mudou desde o ponto de partida, parando na 1ª falha.
 *
 * Com `--agora` (nível 1, skill /verificar), só o que ainda não tem commit.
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

/** Saída `-z` do git: caminhos crus, sem aspas nem escape (acento, espaço, parênteses). */
function paths(...args: string[]): string[] {
  return execFileSync('git', [...args, '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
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

/** O que o ramo mudou desde a base, mais o que ainda não tem commit; separa os apagados. */
function changedFiles(base: string): { changed: string[]; deleted: string[] } {
  const all = new Set([
    ...paths('diff', '--name-only', `${base}...HEAD`),
    ...paths('diff', '--name-only', 'HEAD'),
    ...paths('ls-files', '--others', '--exclude-standard'),
  ])
  const changed = [...all].filter((f) => existsSync(f))
  const deleted = [...all].filter((f) => !existsSync(f))
  return { changed, deleted }
}

function main(): void {
  const base = process.argv.includes('--agora') ? 'HEAD' : baseRef()
  const { changed, deleted } = changedFiles(base)
  const plan = planCheck({
    changed,
    deleted,
    base,
    hasDevEnv: existsSync('.env'),
    hasTestEnv: existsSync('.env.test'),
  })

  console.log(
    `pnpm check: ${String(changed.length)} mudado(s) e ${String(deleted.length)} apagado(s) desde ${base}`,
  )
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
