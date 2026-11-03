import { describe, expect, test } from 'vitest'

import { isDesignSystemEnabled } from '@/app/(app)/design-system/enabled'

describe('/design-system só existe em desenvolvimento', () => {
  test('produção → desligado (404)', () => {
    expect(isDesignSystemEnabled('production')).toBe(false)
  })
  test('desenvolvimento e teste → ligado', () => {
    expect(isDesignSystemEnabled('development')).toBe(true)
    expect(isDesignSystemEnabled('test')).toBe(true)
  })
})
