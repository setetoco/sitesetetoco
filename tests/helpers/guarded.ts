import { existsSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

/**
 * Arquivos base vigiados pelos guardas de token (cor, camadas). As páginas do
 * template ficam de fora até serem refeitas (etapa 6 em diante).
 */
export const GUARDED = [
  'src/app/(app)/globals.css',
  'src/app/(app)/layout.tsx',
  'src/app/(app)/design-system',
  'src/components/store',
  'src/components/brand',
  'src/components/ui',
  'src/providers',
  'src/lib',
  'src/utilities',
]

export function filesUnder(entry: string): string[] {
  if (!existsSync(entry)) return []
  if (statSync(entry).isFile()) return [entry]
  return readdirSync(entry).flatMap((name) => filesUnder(path.join(entry, name)))
}
