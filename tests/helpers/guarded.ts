import { existsSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

export { GUARDED } from './guardedFiles.mjs'

/** Pastas já vigiadas que ainda não existem. Saem daqui quando ganharem o primeiro arquivo. */
export const NOT_CREATED_YET: string[] = []

export function filesUnder(entry: string): string[] {
  if (!existsSync(entry)) return []
  if (statSync(entry).isFile()) return [entry]
  return readdirSync(entry).flatMap((name) => filesUnder(path.join(entry, name)))
}
