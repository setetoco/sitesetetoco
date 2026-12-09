import path from 'node:path'
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

import { CATEGORY_PATH, categoryHref } from '@/lib/catalog/href'
import { filesUnder } from '../helpers/guarded'

/** A página da categoria mora em `/categoria/<slug>`; todo link passa por `categoryHref`. */
describe('categoryHref', () => {
  test('monta /categoria/<slug>, com o slug codificado', () => {
    expect(CATEGORY_PATH).toBe('/categoria')
    expect(categoryHref('velas')).toBe('/categoria/velas')
    expect(categoryHref('guias e fios')).toBe('/categoria/guias%20e%20fios')
  })
})

describe('guarda: links de categoria só via categoryHref', () => {
  test('nenhum arquivo de src/ monta /categoria/<slug> à mão', () => {
    const allowed = new Set([path.join('src', 'lib', 'catalog', 'href.ts')])
    const offenders = filesUnder('src')
      .filter((file) => /\.(ts|tsx)$/.test(file) && !allowed.has(file))
      .filter((file) => /`\/categoria\/\$\{/.test(readFileSync(file, 'utf8')))
    expect(offenders).toEqual([])
  })
})
