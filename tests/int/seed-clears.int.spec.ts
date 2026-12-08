import { describe, expect, test } from 'vitest'

import { SEED_CLEARS } from '@/endpoints/seed'

/**
 * O seed completo apaga tudo antes de gravar (só roda pela rota do dev, nunca aqui: apagaria o
 * banco de teste). A ordem da limpeza é que garante um seed repetido sem sobras.
 */
describe('limpeza do seed', () => {
  test('limpa o índice da busca (os produtos saem sem o hook do plugin)', () => {
    expect(SEED_CLEARS).toContain('search')
  })

  test('as fotos saem depois de quem as usa: foto em uso não pode ser apagada', () => {
    const after = (a: string, b: string) =>
      SEED_CLEARS.indexOf(a as never) > SEED_CLEARS.indexOf(b as never)
    expect(after('media', 'products')).toBe(true)
    expect(after('media', 'variants')).toBe(true)
    expect(after('media', 'pages')).toBe(true)
  })
})
