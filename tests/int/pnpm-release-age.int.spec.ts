import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

/**
 * Regra de supply chain (docs/09-engenharia/dependencias.md): o pnpm só instala versão publicada há
 * 7+ dias. A lista de exceções cobre só o lockfile anterior à regra e expira.
 */
const MESSAGE = 'Remova minimumReleaseAgeExclude (expirou em 08/11)'
const EXPIRES = new Date('2026-11-09T00:00:00-03:00') // primeiro dia em que a lista é proibida

function releaseAgeProblems(yaml: string, now: Date): string[] {
  const problems: string[] = []
  if (!/^minimumReleaseAge:\s*10080\s*$/m.test(yaml)) {
    problems.push('pnpm-workspace.yaml precisa de minimumReleaseAge: 10080 (7 dias)')
  }
  if (now >= EXPIRES && /^minimumReleaseAgeExclude:/m.test(yaml)) problems.push(MESSAGE)
  return problems
}

const workspace = readFileSync('pnpm-workspace.yaml', 'utf8')

describe('pnpm: idade mínima de versão', () => {
  test('a regra de 7 dias está ativa e a lista de exceções não expirou', () => {
    expect(releaseAgeProblems(workspace, new Date())).toEqual([])
  })

  test('a partir de 09/11/2026 a lista de exceções reprova o teste', () => {
    const withList = `${workspace}\nminimumReleaseAgeExclude:\n  - 'payload@3.92.1'\n`
    expect(releaseAgeProblems(withList, new Date('2026-11-08T23:59:00-03:00'))).toEqual([])
    expect(releaseAgeProblems(withList, EXPIRES)).toEqual([MESSAGE])
    expect(releaseAgeProblems(workspace, EXPIRES)).toEqual([])
  })
})
