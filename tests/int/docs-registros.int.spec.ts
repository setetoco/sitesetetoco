// @vitest-environment node
import { existsSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, test } from 'vitest'

import { readRepo, REPO_FILES, sections, slugOf, tableRows } from '../helpers/docs'

/**
 * Os registros da documentação não se contradizem (docs/09-engenharia/documentacao.md, regras 8 e
 * 9): todo P- e D- citado existe e nenhum se repete; o resumo das pendências, o lançamento e o
 * roadmap batem entre si; o "Vale em" de cada decisão leva a algo que vale hoje; o `.env.example`
 * tem as variáveis de `ambiente.md`. Nenhum número fixo aqui: um doc é comparado com o outro. A
 * forma dos docs está em `docs-index.int.spec.ts`.
 */

const PENDING = 'docs/02-planejamento/pendencias.md'
const LAUNCH = 'docs/02-planejamento/lancamento.md'
const ROADMAP = 'docs/02-planejamento/roadmap.md'
const CLOSED = 'docs/historico/pendencias-fechadas.md'
const DECISIONS = 'docs/10-decisoes/README.md'
const ENVIRONMENT = 'docs/08-operacao/ambiente.md'

/** Todo texto que pode citar um ID. Fica fora este arquivo: os exemplos são de mentira. */
const CITING_FILES = REPO_FILES.filter(
  (f) =>
    /\.(md|tsx?|mts|mjs|js|s?css|sh|ya?ml|json|txt|html|patch|example)$/.test(f) &&
    f !== 'pnpm-lock.yaml' &&
    f !== 'tests/int/docs-registros.int.spec.ts',
)

interface Item {
  readonly id: string
  /** `**L**` ao lado do ID: bloqueia o lançamento. */
  readonly blocks: boolean
  /** Título da seção `##` em que a linha está. */
  readonly section: string
  readonly cells: readonly string[]
}

/** As linhas de um registro: a 1ª célula é um ID, com ou sem o `**L**`. */
function items(markdown: string): Item[] {
  return sections(markdown).flatMap(({ title, body }) =>
    tableRows(body).flatMap((cells) => {
      const id = /^([PD]-\d{4})( \*\*L\*\*)?$/.exec(cells[0])
      return id ? [{ id: id[1], blocks: Boolean(id[2]), section: title, cells }] : []
    }),
  )
}

const idsOf = (list: readonly Item[]): string[] => list.map((item) => item.id)
const sorted = (ids: Iterable<string>): string => [...ids].sort().join(', ')

/** IDs citados que não existem, sozinhos ou no meio de uma faixa ("D-0036 a D-0048"). */
function unknownIds(text: string, known: ReadonlySet<string>): string[] {
  const missing = new Set<string>()
  // P-0000 e D-0000 são os dos modelos do guia de escrita.
  for (const [id] of text.matchAll(/\b[PD]-\d{4}\b/g)) {
    if (!id.endsWith('-0000') && !known.has(id)) missing.add(id)
  }
  for (const [range, kind, from, to] of text.matchAll(
    /\b([PD])-(\d{4})`? a `?(?:\1-)?(\d{4})\b(?!-\d)/g,
  )) {
    if (Number(to) <= Number(from)) missing.add(`${range} (faixa ao contrário)`)
    for (let n = Number(from); n <= Number(to); n++) {
      const id = `${kind}-${String(n).padStart(4, '0')}`
      if (!known.has(id)) missing.add(`${range} (falta ${id})`)
    }
  }
  return [...missing]
}

const repeated = (ids: readonly string[]): string[] => [
  ...new Set(ids.filter((id, i) => ids.indexOf(id) !== i)),
]

/** Seções das pendências que o resumo não conta: não são de uma etapa a fazer. */
const NOT_COUNTED = ['Depois da 1ª venda', 'Riscos aceitos']

/** O resumo das pendências contra as tabelas dele e as do lançamento. */
function summaryProblems(pendingDoc: string, launchDoc: string): string[] {
  const pending = items(pendingDoc)
  const inSection = (title: string) => pending.filter((item) => item.section === title)
  const onlyLaunch = items(launchDoc).filter((item) => !idsOf(pending).includes(item.id))
  const counted = sections(pendingDoc)
    .map((s) => s.title)
    .filter((title) => title !== 'Resumo' && !NOT_COUNTED.includes(title))

  const summary = sections(pendingDoc).find((s) => s.title === 'Resumo')?.body ?? ''
  const rows = new Map(tableRows(summary).map(([name, ...rest]) => [name, rest]))
  const problems: string[] = []
  const compare = (what: string, written: string | undefined, real: string | number) => {
    if (written !== String(real)) {
      problems.push(`${what}: escrito ${written ?? 'nada'}, certo ${String(real)}`)
    }
  }
  const compareRow = (name: string, list: readonly Item[]) => {
    const [count, blockers = ''] = rows.get(name) ?? []
    compare(name, count, list.length)
    const written = [...blockers.matchAll(/P-\d{4}/g)].map((m) => m[0])
    compare(`${name}, bloqueios`, sorted(written), sorted(idsOf(list.filter((i) => i.blocks))))
  }
  for (const title of counted) compareRow(title, inSection(title))
  const launchRow = 'Só no [lançamento](lancamento.md)'
  compareRow(launchRow, onlyLaunch)
  const names = new Set(['Etapa', ...counted, launchRow, '**Total em aberto**'])
  for (const name of rows.keys()) if (!names.has(name)) problems.push(`${name}: não é uma seção`)

  const open = [...counted.flatMap(inSection), ...onlyLaunch]
  const [total, blockers] = rows.get('**Total em aberto**') ?? []
  compare('total', total, `**${String(open.length)}**`)
  compare(
    'total de bloqueios',
    blockers,
    `**${String(open.filter((i) => i.blocks).length)} itens**`,
  )
  const outside = /(\d+) ite(?:m|ns) para depois da 1ª venda e (\d+) riscos? aceitos?/.exec(summary)
  compare('depois da 1ª venda', outside?.[1], inSection(NOT_COUNTED[0]).length)
  compare('riscos aceitos', outside?.[2], inSection(NOT_COUNTED[1]).length)
  return problems
}

/**
 * Os bloqueios são os mesmos nos 2 docs. No lançamento, etapa com link = o item está no registro,
 * naquela seção; sem link = o item só existe ali.
 */
function blockerProblems(pendingDoc: string, launchDoc: string): string[] {
  const pending = new Map(items(pendingDoc).map((item) => [item.id, item]))
  const launch = items(launchDoc)
  const listed = new Set(idsOf(launch))
  const problems = [...pending.values()]
    .filter((item) => item.blocks && !listed.has(item.id))
    .map((item) => `${item.id}: bloqueia e falta no lançamento`)
  for (const { id, blocks, section, cells } of launch) {
    if (blocks !== (section === 'Bloqueios')) problems.push(`${id}: **L** só em "Bloqueios"`)
    const known = pending.get(id)
    const link = /^\[([\d.]+)\]\(pendencias\.md#(.+)\)$/.exec(cells.at(-1) ?? '')
    if (!known) {
      if (link) problems.push(`${id}: tem link e não está no registro`)
      continue
    }
    if (!known.blocks) problems.push(`${id}: sem **L** no registro`)
    const right = `[${known.section.split(' ')[0]}](pendencias.md#${slugOf(known.section)})`
    if (cells.at(-1) !== right) problems.push(`${id}: a etapa certa é ${right}`)
  }
  return problems
}

/** Bloqueio sem etapa a fazer no roadmap, e etapa futura (○) sem nenhum item. */
function stageProblems(pendingDoc: string, launchDoc: string, roadmapDoc: string): string[] {
  const stages = new Map(
    tableRows(roadmapDoc)
      .filter((cells) => cells.length === 6 && /^[○▶]/.test(cells[4]))
      .map((cells) => [cells[1], cells[4]]),
  )
  if (stages.size === 0) return ['roadmap: nenhuma etapa a fazer na tabela']
  const pending = items(pendingDoc).map((item) => ({ ...item, stage: item.section.split(' ')[0] }))
  const launch = items(launchDoc)
    .filter((item) => !idsOf(pending).includes(item.id))
    .map((item) => ({ ...item, stage: item.blocks ? (item.cells.at(-1) ?? '') : '' }))
  const all = [...pending, ...launch]
  const withItems = new Set(all.map((item) => item.stage))
  return [
    ...all
      .filter((item) => item.blocks && !stages.has(item.stage))
      .map((item) => `${item.id}: bloqueia, mas "${item.stage}" não é etapa a fazer do roadmap`),
    ...[...stages]
      .filter(([number, state]) => state.startsWith('○') && !withItems.has(number))
      .map(([number]) => `etapa ${number}: sem nenhum item`),
  ]
}

/**
 * O que não espera a vez da etapa aparece no roadmap: `**Prazo:**` em "Com prazo", `**Começa já**`
 * em "Em paralelo, com o dono". Nos dois sentidos, para nada velho ficar lá.
 */
function earlyProblems(pendingDoc: string, launchDoc: string, roadmapDoc: string): string[] {
  const all = [...items(pendingDoc), ...items(launchDoc)]
  const marked = (mark: string) =>
    new Set(idsOf(all.filter((item) => item.cells.some((cell) => cell.includes(mark)))))
  const cited = (text: string) => new Set([...text.matchAll(/P-\d{4}/g)].map((m) => m[0]))
  const deadline = tableRows(roadmapDoc).find(([name]) => name === 'Com prazo')?.[1] ?? ''
  const parallel = /^### Em paralelo, com o dono$([\s\S]*?)(?=^##)/m.exec(roadmapDoc)?.[1] ?? ''
  const compare = (where: string, mark: string, text: string) => {
    const [pending, roadmap] = [marked(mark), cited(text)]
    return [
      ...[...pending].filter((id) => !roadmap.has(id)).map((id) => `${id}: falta em "${where}"`),
      ...[...roadmap].filter((id) => !pending.has(id)).map((id) => `${id}: sem ${mark}`),
    ]
  }
  return [
    ...compare('Com prazo', '**Prazo:', deadline),
    ...compare('Em paralelo, com o dono', '**Começa já', parallel),
  ]
}

/** O registro de decisões: a mais nova em cima, sem buraco, 5 colunas, e a trocada marcada. */
function decisionProblems(markdown: string): string[] {
  const decisions = items(markdown)
  return decisions.flatMap(({ id, cells }, i) => {
    const expected = `D-${String(decisions.length - i).padStart(4, '0')}`
    const problems = id === expected ? [] : [`${id}: fora de ordem (aqui cabe ${expected})`]
    if (cells.length !== 5) problems.push(`${id}: ${String(cells.length)} colunas, não 5`)
    const replaced = /Substitui ([^.]*)/.exec(cells[2] ?? '')?.[1] ?? ''
    for (const [old] of replaced.matchAll(/D-\d{4}/g)) {
      const marked = decisions.find((d) => d.id === old)?.cells[2]?.includes(id)
      if (!marked) problems.push(`${old}: não diz que a ${id} a trocou`)
    }
    return problems
  })
}

/**
 * Decisões cujo "Vale em" não leva a nada vivo: um doc que vale hoje, um arquivo do código, uma
 * pendência aberta ou outra decisão. Só o histórico, uma pendência fechada ou um endereço de fora
 * não serve, menos para a decisão já "Cumprida em DD/MM/AAAA".
 */
function deadPlaces(
  markdown: string,
  openIds: ReadonlySet<string>,
  exists: (file: string) => boolean,
): string[] {
  return items(markdown).flatMap(({ id, cells }) => {
    const [, , decision = '', , place = ''] = cells
    if (/Cumprida em \d{2}\/\d{2}\/\d{4}/i.test(decision)) return []
    const docs = [...place.matchAll(/\]\(([^)#\s]+)/g)]
      .filter(([, href]) => !/^[a-z]+:/i.test(href))
      .map(([, href]) => path.normalize(path.join(path.dirname(DECISIONS), href)))
    const code = [...place.matchAll(/`([^`\s]+)`/g)].map((m) => m[1])
    const ids = [...place.matchAll(/\b[PD]-\d{4}\b/g)].map((m) => m[0])
    const alive =
      [...docs, ...code].some((f) => exists(f) && !f.startsWith('docs/historico/')) ||
      ids.some((other) => openIds.has(other) || (other.startsWith('D-') && other !== id))
    return alive ? [] : [`${id}: ${place}`]
  })
}

/** Nomes do `.env.example` (também os comentados) contra as 2 tabelas de `ambiente.md`. */
function envProblems(example: string, environmentDoc: string): string[] {
  const names = [...example.matchAll(/^(?:# ?)?([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1])
  const documented = (title: string) =>
    tableRows(sections(environmentDoc).find((s) => s.title === title)?.body ?? '').flatMap(
      ([first]) => [...first.matchAll(/`([A-Z0-9_]+)`/g)].map((m) => m[1]),
    )
  const store = documented('Da loja')
  const all = [...store, ...documented('Só fora de produção')]
  return [
    ...repeated(names).map((n) => `${n}: repetida no .env.example`),
    ...names.filter((n) => !all.includes(n)).map((n) => `${n}: falta em ambiente.md`),
    ...store.filter((n) => !names.includes(n)).map((n) => `${n}: falta no .env.example`),
  ]
}

describe('registros da documentação', () => {
  const pending = items(readRepo(PENDING))
  const launch = items(readRepo(LAUNCH))
  const closed = items(readRepo(CLOSED))
  const decisions = items(readRepo(DECISIONS))

  test('todo P- e D- citado existe, também dentro de uma faixa', () => {
    const known = new Set(idsOf([...pending, ...launch, ...closed, ...decisions]))
    const unknown = CITING_FILES.flatMap((file) =>
      unknownIds(readRepo(file), known).map((id) => `${file}: ${id}`),
    )
    expect(unknown).toEqual([])
  })

  test('nenhum ID se repete num registro, nem está em aberto e fechado', () => {
    for (const list of [pending, launch, closed, decisions]) {
      expect(list).not.toEqual([])
      expect(repeated(idsOf(list))).toEqual([])
    }
    const open = new Set(idsOf([...pending, ...launch]))
    expect(idsOf(closed).filter((id) => open.has(id))).toEqual([])
  })

  test('as contas do resumo das pendências e das fechadas batem', () => {
    expect(summaryProblems(readRepo(PENDING), readRepo(LAUNCH))).toEqual([])
    expect(/^(\d+) pendências\./m.exec(readRepo(CLOSED))?.[1]).toBe(String(closed.length))
  })

  test('os bloqueios são os mesmos nas pendências e no lançamento', () => {
    expect(blockerProblems(readRepo(PENDING), readRepo(LAUNCH))).toEqual([])
  })

  test('todo bloqueio tem etapa a fazer, e toda etapa futura tem item', () => {
    expect(stageProblems(readRepo(PENDING), readRepo(LAUNCH), readRepo(ROADMAP))).toEqual([])
  })

  test('o que tem prazo ou começa já está no roadmap, e só isso', () => {
    expect(earlyProblems(readRepo(PENDING), readRepo(LAUNCH), readRepo(ROADMAP))).toEqual([])
  })

  test('decisões em ordem, sem buraco, e a trocada diz por qual', () => {
    expect(decisionProblems(readRepo(DECISIONS))).toEqual([])
  })

  test('o "Vale em" de toda decisão leva a algo que vale hoje', () => {
    const open = new Set(idsOf([...pending, ...launch]))
    expect(deadPlaces(readRepo(DECISIONS), open, existsSync)).toEqual([])
  })

  test('o .env.example tem as variáveis de ambiente.md', () => {
    expect(envProblems(readRepo('.env.example'), readRepo(ENVIRONMENT))).toEqual([])
  })
})

describe('os detectores acusam o errado e deixam passar o certo', () => {
  const PENDING_DOC = [
    '## Resumo',
    'Fora da conta: 1 item para depois da 1ª venda e 2 riscos aceitos.',
    '| Etapa | Abertas | Bloqueiam o lançamento |',
    '| --- | --- | --- |',
    '| 12 — E-mails | 2 | P-1201 |',
    '| Só no [lançamento](lancamento.md) | 2 | P-2401 |',
    '| **Total em aberto** | **4** | **2 itens** |',
    '## 12 — E-mails',
    '| ID | O que falta |',
    '| --- | --- |',
    '| P-1201 **L** | a |',
    '| P-1202 | b \\| c |',
    '## Depois da 1ª venda',
    '| P-1203 | c |',
    '## Riscos aceitos',
    '| P-1204 | d |',
    '| P-1205 | e |',
  ].join('\n')
  const LAUNCH_DOC = [
    '## Bloqueios',
    '| P-1201 **L** | a | [12](pendencias.md#12--e-mails) |',
    '| P-2401 **L** | b | 24 |',
    '## Conferir',
    '| P-2402 | c |',
  ].join('\n')
  const ROADMAP_DOC = [
    '| 1 | 12 | E-mails | 24 | ○ | seção 12 |',
    '| 2 | 24 | Compra | 9 | ○ | seção 24 |',
  ].join('\n')

  test('ID que não existe, sozinho e em faixa', () => {
    const known = new Set(['P-0001', 'P-0002', 'P-0003', 'D-0001'])
    const good =
      'P-0001, `P-0001` a `P-0003`, P-0001 a 0003, D-0001 a 2026-12-23; o modelo é P-0000; LP-0009'
    expect(unknownIds(good, known)).toEqual([])
    expect(unknownIds('P-0004 e D-0002', known)).toEqual(['P-0004', 'D-0002'])
    expect(unknownIds('P-0002 a 0004', known)).toEqual(['P-0002 a 0004 (falta P-0004)'])
    expect(unknownIds('P-0003 a P-0001', known)).toEqual(['P-0003 a P-0001 (faixa ao contrário)'])
    expect(repeated(['P-0001', 'P-0002', 'P-0001'])).toEqual(['P-0001'])
    expect(repeated(['P-0001', 'P-0002'])).toEqual([])
  })

  test('resumo: conta, bloqueio, total, nome de seção e o que fica fora', () => {
    expect(summaryProblems(PENDING_DOC, LAUNCH_DOC)).toEqual([])
    const lies: [string, string, number][] = [
      ['| 12 — E-mails | 2 | P-1201 |', '| 12 — E-mails | 3 | P-1201 |', 1],
      ['| 12 — E-mails | 2 | P-1201 |', '| 12 — E-mails | 2 | P-1202 |', 1],
      ['| 12 — E-mails | 2 | P-1201 |', '| 12 — Correio | 2 | P-1201 |', 3],
      ['**4**', '**5**', 1],
      ['**2 itens**', '**3 itens**', 1],
      ['1 item para', '2 itens para', 1],
      ['2 riscos', '3 riscos', 1],
      ['| P-1202 | b \\| c |\n', '', 2],
    ]
    for (const [from, to, count] of lies) {
      expect(summaryProblems(PENDING_DOC.replace(from, to), LAUNCH_DOC), to).toHaveLength(count)
    }
  })

  test('bloqueios: falta num dos docs, link errado, item que só existe num', () => {
    expect(blockerProblems(PENDING_DOC, LAUNCH_DOC)).toEqual([])
    const lies: [string, string][] = [
      ['| P-1201 **L** | a |', '| P-1201 | a |'],
      ['| P-1202 |', '| P-1202 **L** |'],
      ['## 12 — E-mails\n', '## 12 — Correio\n'],
    ]
    for (const [from, to] of lies) {
      expect(blockerProblems(PENDING_DOC.replace(from, to), LAUNCH_DOC), to).toHaveLength(1)
    }
    const wrongLink = LAUNCH_DOC.replace('[12](pendencias.md#12--e-mails)', '12')
    expect(blockerProblems(PENDING_DOC, wrongLink)).toHaveLength(1)
    const linkToNothing = LAUNCH_DOC.replace('| b | 24 |', '| b | [24](pendencias.md#24--x) |')
    expect(blockerProblems(PENDING_DOC, linkToNothing)).toHaveLength(1)
    expect(blockerProblems(PENDING_DOC, LAUNCH_DOC.replace('2402 |', '2402 **L** |'))).toHaveLength(
      1,
    )
  })

  test('etapa: bloqueio sem etapa a fazer e etapa futura vazia', () => {
    expect(stageProblems(PENDING_DOC, LAUNCH_DOC, ROADMAP_DOC)).toEqual([])
    const closedStage = ROADMAP_DOC.replace('| 24 | ○ |', '| 24 | ✅ |')
    expect(stageProblems(PENDING_DOC, LAUNCH_DOC, closedStage)).toHaveLength(1)
    const risk = PENDING_DOC.replace('| P-1204 |', '| P-1204 **L** |')
    expect(stageProblems(risk, LAUNCH_DOC, ROADMAP_DOC)).toHaveLength(1)
    const empty = `${ROADMAP_DOC}\n| 3 | 25 | Abrir | 40 | ○ | seção 25 |`
    expect(stageProblems(PENDING_DOC, LAUNCH_DOC, empty)).toEqual(['etapa 25: sem nenhum item'])
    expect(
      stageProblems(PENDING_DOC, LAUNCH_DOC, empty.replace('| 40 | ○ |', '| 40 | ▶ |')),
    ).toEqual([])
    expect(stageProblems(PENDING_DOC, LAUNCH_DOC, '')).toHaveLength(1)
  })

  test('prazo e "começa já": o que falta e o que sobra no roadmap', () => {
    const doc =
      '## 12 — A\n| P-1201 | **Prazo: 24/12** a |\n| P-1202 | **Começa já** b |\n| P-1203 | c |'
    const roadmap = (deadline: string, parallel: string) =>
      `| Com prazo | ${deadline} |\n### Em paralelo, com o dono\n- ${parallel}: x\n## Fim`
    expect(earlyProblems(doc, '', roadmap('P-1201', 'P-1202'))).toEqual([])
    expect(earlyProblems(doc, '', roadmap('nada', 'P-1202'))).toHaveLength(1)
    expect(earlyProblems(doc, '', roadmap('P-1201', 'P-1202, P-1203'))).toHaveLength(1)
    expect(earlyProblems(doc, '', '')).toHaveLength(2)
  })

  test('decisões: buraco, coluna a menos e troca sem marca', () => {
    const row = (id: string, text: string) => `| ${id} | 2026-12-23 | ${text} | porquê | doc |`
    const doc = (first: string, second: string) =>
      `## Registro\n${row('D-0002', first)}\n${row('D-0001', second)}`
    const good = doc('B. Substitui D-0001 (só o número). Cita D-0009', 'A. Trocada pela D-0002')
    expect(decisionProblems(good)).toEqual([])
    expect(decisionProblems(doc('B. Substitui D-0001', 'A'))).toHaveLength(1)
    expect(decisionProblems(good.replace('| D-0002 |', '| D-0003 |'))).toHaveLength(2)
    expect(decisionProblems(good.replace('| porquê | doc |', '| doc |'))).toHaveLength(1)
  })

  test('"Vale em": o que morreu e o que vale', () => {
    const alive = ['docs/a.md', 'docs/historico/b.md', 'src/x.ts']
    const check = (place: string, decision = 'A') =>
      deadPlaces(
        `## Registro\n| D-0001 | 2026-12-23 | ${decision} | b | ${place} |`,
        new Set(['P-0001']),
        (file) => alive.includes(file),
      )
    const good = [
      '[a](../a.md#b)',
      '`src/x.ts`',
      'P-0001',
      'D-0002',
      '[b](../historico/b.md), P-0001',
    ]
    for (const place of good) expect(check(place), place).toEqual([])
    expect(check('[b](../historico/b.md)', 'A. Cumprida em 21/12/2026')).toEqual([])
    const dead = [
      '[b](../historico/b.md)',
      '[x](https://x.com)',
      'P-0002',
      'D-0001',
      '`src/y.ts`',
      '—',
    ]
    for (const place of dead) expect(check(place), place).toHaveLength(1)
  })

  test('variáveis: a que falta de cada lado e a repetida', () => {
    const doc =
      '## Da loja\n| `A_KEY`, `B_KEY` | para |\n## Derivada\n| `D_KEY` | x |\n' +
      '## Só fora de produção\n| `C_URL` | x |\n| `C_OFF` | x |'
    expect(envProblems('A_KEY=\nB_KEY=x\n# C_URL=http://a\n# prosa com D_KEY=1', doc)).toEqual([])
    expect(envProblems('A_KEY=\nB_KEY=\nD_KEY=', doc)).toEqual(['D_KEY: falta em ambiente.md'])
    expect(envProblems('A_KEY=\nA_KEY=', doc)).toEqual([
      'A_KEY: repetida no .env.example',
      'B_KEY: falta no .env.example',
    ])
  })
})
