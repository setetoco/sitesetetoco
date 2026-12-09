// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

import { expect, test } from 'vitest'

/**
 * O navegador fala com a API pelo mesmo endereço da página (`/api/...`): com
 * um endereço fixo (`NEXT_PUBLIC_SERVER_URL`), quem abriu a loja com `www` e o
 * servidor sem (ou o contrário) teria o pedido bloqueado e o cookie de login
 * fora dele.
 */
const CLIENT = ['src/app/(app)', 'src/components', 'src/providers', 'src/blocks']

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    return statSync(full).isDirectory() ? files(full) : /\.tsx?$/.test(name) ? [full] : []
  })

test('nenhum fetch do navegador vai à API por endereço fixo', () => {
  const offenders = CLIENT.flatMap(files).filter((file) => {
    const source = readFileSync(file, 'utf8')
    return source.startsWith("'use client'") && /fetch\(\s*`\$\{process\.env\./.test(source)
  })
  expect(offenders).toEqual([])
})
