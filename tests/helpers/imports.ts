import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

/**
 * Grafo de imports locais, para as travas de segredo (Mercado Pago, Melhor
 * Envio): um componente de navegador não pode alcançar um módulo do servidor.
 */

/** Caminho em disco de um import local (`@/`, `./`, `../`); pacote do npm → undefined. */
function resolveImport(from: string, spec: string): string | undefined {
  const base = spec.startsWith('@/')
    ? path.join('src', spec.slice(2))
    : spec.startsWith('.')
      ? path.join(path.dirname(from), spec)
      : undefined
  if (!base) return undefined
  const stem = base.replace(/\.[cm]?jsx?$/, '')
  const candidates = [
    base,
    stem,
    ...['.ts', '.tsx', '.js', '.jsx'].flatMap((ext) => [
      stem + ext,
      path.join(stem, `index${ext}`),
    ]),
  ]
  return candidates.find((c) => existsSync(c) && statSync(c).isFile())
}

/** Especificadores de import de um fonte: estáticos (`import … from`, `export … from`, de efeito) e dinâmicos (`import('…')`). */
export function importSpecs(source: string): string[] {
  return [
    ...source.matchAll(
      /(?:^|\n)\s*(?:import|export)\b[^'"]*?from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    ),
  ].map((m) => (m[1] ?? m[2] ?? m[3])!)
}

/** Todos os arquivos locais alcançados por imports a partir de `file` (inclusive ele). */
export function reachable(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen
  seen.add(file)
  for (const spec of importSpecs(readFileSync(file, 'utf8'))) {
    const target = resolveImport(file, spec)
    if (target) reachable(target, seen)
  }
  return seen
}

/** Componentes de navegador (`'use client'`) em `src/` entre os arquivos dados. */
export function clientComponents(files: string[]): string[] {
  return files.filter(
    (f) => f.startsWith('src/') && /^\s*['"]use client['"]/m.test(readFileSync(f, 'utf8')),
  )
}
