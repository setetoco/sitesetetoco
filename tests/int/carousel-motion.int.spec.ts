import { describe, expect, test } from 'vitest'

import { withoutAutoMotion } from '@/components/ui/carousel'

const plugin = (name: string) => ({ name }) as never

describe('carrossel com movimento reduzido', () => {
  test('tira auto-scroll e autoplay quando o usuário pede menos movimento', () => {
    const plugins = [plugin('autoScroll'), plugin('autoplay'), plugin('classNames')]
    expect(withoutAutoMotion(plugins, true)?.map((p) => p.name)).toEqual(['classNames'])
  })

  test('mantém tudo quando não há preferência', () => {
    const plugins = [plugin('autoScroll'), plugin('classNames')]
    expect(withoutAutoMotion(plugins, false)?.map((p) => p.name)).toEqual([
      'autoScroll',
      'classNames',
    ])
  })

  test('sem plugins, segue sem plugins', () => {
    expect(withoutAutoMotion(undefined, true)).toBeUndefined()
  })
})
