import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { parseEnv } from 'node:util'

import { envLeftovers, findLeftovers, type Leftover } from './leftovers.ts'

/**
 * `pnpm check:launch`: reprova (exit 1) se alguma sobra do exemplo do Payload
 * ainda existe no código, nos testes, nos arquivos públicos, na configuração ou
 * no .env. Roda antes do lançamento (docs/roadmap.md, fase F); fica fora do
 * test:int de propósito, porque hoje ainda reprova.
 * Não cobre o que está só no banco (menus e páginas cadastrados no painel):
 * isso é conferido no checklist do lançamento.
 */
const ROOTS = ['src', 'tests', 'public']
const ROOT_FILES = [
  'package.json',
  'README.md',
  '.env.example',
  'knip.json',
  'next.config.ts',
  'redirects.ts',
  'playwright.config.ts',
  'eslint.config.mjs',
]
const TEXT = /\.(?:[cm]?[jt]sx?|json|md|css|scss|svg|txt|xml|html|webmanifest)$/
const SKIP = new Set(['src/payload-types.ts', 'src/payload-generated-schema.ts'])

function filesUnder(entry: string): string[] {
  if (!existsSync(entry)) return []
  if (statSync(entry).isFile()) return [entry]
  return readdirSync(entry).flatMap((name) => filesUnder(path.join(entry, name)))
}

const files = [...ROOTS.flatMap(filesUnder), ...ROOT_FILES.filter((f) => existsSync(f))].filter(
  (f) => TEXT.test(f) && !SKIP.has(f),
)

const found: Leftover[] = files.flatMap((file) => findLeftovers(readFileSync(file, 'utf8'), file))
if (existsSync('.env'))
  found.push(...envLeftovers(parseEnv(readFileSync('.env', 'utf8')) as Record<string, string>))

if (found.length === 0) {
  console.log(`check:launch: nenhuma sobra do exemplo em ${files.length} arquivos e no .env.`)
  process.exit(0)
}

const byCategory = Map.groupBy(found, (f) => f.category)
for (const [category, items] of byCategory) {
  const perFile = Map.groupBy(items, (f) => f.file)
  console.log(`\n${category}: ${items.length} ocorrência(s) em ${perFile.size} arquivo(s)`)
  for (const [file, hits] of perFile) {
    const lines = hits.map((h) => h.line).filter(Boolean)
    console.log(
      `  ${file}${lines.length ? `:${lines.slice(0, 6).join(',')}${lines.length > 6 ? ',…' : ''}` : ''}`,
    )
    if (!lines.length) for (const h of hits) console.log(`    ${h.text}`)
  }
}
console.log(
  `\ncheck:launch reprovou: ${found.length} sobra(s) do exemplo do Payload. Lista: docs/roadmap.md (fase F).`,
)
process.exit(1)
