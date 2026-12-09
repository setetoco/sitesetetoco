import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

/**
 * Regra de supply chain (docs/09-engenharia/dependencias.md): o pnpm só instala versão publicada há
 * 7+ dias. Exceção só pontual e com validade: hoje o Next 16.5.0, pedido do dono em 09/12/2026,
 * que completa os 7 dias nesse mesmo dia às 13h09. Depois disso a lista sai.
 */
const MESSAGE = 'Remova minimumReleaseAgeExclude (o Next 16.5.0 já tem 7 dias; validade: 09/12)'
const EXPIRES = new Date('2026-12-10T00:00:00-03:00') // primeiro dia em que a lista é proibida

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

  test('a partir de 10/12/2026 a lista de exceções reprova o teste', () => {
    const rule = 'minimumReleaseAge: 10080\n'
    const withList = `${rule}minimumReleaseAgeExclude:\n  - next@16.5.0\n`
    expect(releaseAgeProblems(withList, new Date('2026-12-09T23:59:00-03:00'))).toEqual([])
    expect(releaseAgeProblems(withList, EXPIRES)).toEqual([MESSAGE])
    expect(releaseAgeProblems(rule, EXPIRES)).toEqual([])
  })
})
