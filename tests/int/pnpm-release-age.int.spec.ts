import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

/**
 * Regra de supply chain (docs/09-engenharia/dependencias.md): o pnpm só instala versão publicada há
 * 7+ dias (`minimumReleaseAge: 10080`). Exceção só pontual: cada item é `nome@versão` exato e a
 * lista traz, no comentário logo acima, `# Validade: AAAA-MM-DD` (primeiro dia em que a lista é
 * proibida). Passada a data, este teste reprova até a lista sair.
 */
const LIST = 'minimumReleaseAgeExclude:'

function releaseAgeProblems(yaml: string, now: Date): string[] {
  const problems: string[] = []
  if (!/^minimumReleaseAge:\s*10080\s*$/m.test(yaml)) {
    problems.push('pnpm-workspace.yaml precisa de minimumReleaseAge: 10080 (7 dias)')
  }
  const lines = yaml.split('\n')
  const start = lines.findIndex((line) => line.startsWith(LIST))
  if (start === -1) return problems

  const comments: string[] = []
  for (let i = start - 1; i >= 0 && lines[i].startsWith('#'); i--) comments.push(lines[i])
  const validity = comments.join('\n').match(/^# Validade: (\d{4}-\d{2}-\d{2})\s*$/m)
  if (!validity) {
    problems.push(`${LIST} sem "# Validade: AAAA-MM-DD" no comentário logo acima`)
  } else if (now >= new Date(`${validity[1]}T00:00:00-03:00`)) {
    problems.push(`${LIST} venceu em ${validity[1]}: remova a lista`)
  }

  for (let i = start + 1; i < lines.length && /^\s+-/.test(lines[i]); i++) {
    const item = lines[i].replace(/^\s+-\s*/, '').replace(/^'(.*)'$/, '$1')
    if (!/^(@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+(-[\w.]+)?$/.test(item)) {
      problems.push(`${LIST}: "${item}" não é nome@versão exato`)
    }
  }
  return problems
}

describe('pnpm: idade mínima de versão', () => {
  test('o pnpm-workspace.yaml segue a regra de 7 dias', () => {
    const workspace = readFileSync('pnpm-workspace.yaml', 'utf8')
    expect(releaseAgeProblems(workspace, new Date())).toEqual([])
  })

  const rule = 'minimumReleaseAge: 10080\n'
  const dia = (iso: string) => new Date(`${iso}T00:00:00-03:00`)

  test('sem lista de exceções, só a regra conta', () => {
    expect(releaseAgeProblems(rule, dia('2030-01-01'))).toEqual([])
    expect(releaseAgeProblems('minimumReleaseAge: 1440\n', dia('2030-01-01'))).toHaveLength(1)
  })

  test('a lista vale até a véspera da validade e reprova a partir dela', () => {
    const yaml = `${rule}# Motivo: pedido do dono.\n# Validade: 2030-01-10\n${LIST}\n  - next@16.5.0\n  - '@next/env@16.5.0'\n`
    expect(releaseAgeProblems(yaml, new Date('2030-01-09T23:59:00-03:00'))).toEqual([])
    expect(releaseAgeProblems(yaml, dia('2030-01-10'))).toEqual([
      `${LIST} venceu em 2030-01-10: remova a lista`,
    ])
  })

  test('lista sem validade ou com versão que não é exata reprova', () => {
    const semValidade = `${rule}# Validade: sai em 10/12\n${LIST}\n  - next@16.5.0\n`
    expect(releaseAgeProblems(semValidade, dia('2030-01-01'))).toEqual([
      `${LIST} sem "# Validade: AAAA-MM-DD" no comentário logo acima`,
    ])
    const faixa = `${rule}# Validade: 2030-01-10\n${LIST}\n  - next@^16.5.0\n  - next\n`
    expect(releaseAgeProblems(faixa, dia('2030-01-01'))).toEqual([
      `${LIST}: "next@^16.5.0" não é nome@versão exato`,
      `${LIST}: "next" não é nome@versão exato`,
    ])
  })
})
