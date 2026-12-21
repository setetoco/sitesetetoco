// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

import { expect, test } from 'vitest'

/**
 * O cliente não vê o caminho do painel: as telas de conta do template
 * mandavam "login to the admin dashboard" para `/admin/collections/users`.
 * O admin entra direto em /admin.
 */
const STORE = ['src/app/(app)', 'src/components/Account']

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    return statSync(full).isDirectory() ? files(full) : /\.tsx?$/.test(name) ? [full] : []
  })

test('nenhuma tela da loja leva ao painel (/admin)', () => {
  const offenders = STORE.flatMap(files).filter((file) =>
    /href=["'{`]+\/admin/.test(readFileSync(file, 'utf8')),
  )
  expect(offenders).toEqual([])
})
