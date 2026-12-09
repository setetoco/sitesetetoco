import { existsSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

import robots from '@/app/robots'
import { getServerSideURL } from '@/utilities/getURL'

/**
 * robots.txt: o Next só serve o `robots.ts` da raiz de `src/app` (dentro de um grupo de rotas
 * ele vira arquivo morto). Fora do rastreio só o que não é página da loja; as telas pessoais
 * saem do Google pelo `noindex` delas, que o robô precisa conseguir ler.
 */
describe('robots.txt', () => {
  test('mora na raiz de src/app, onde o Next o serve', () => {
    expect(existsSync('src/app/robots.ts')).toBe(true)
    expect(existsSync('src/app/(app)/robots.ts')).toBe(false)
  })

  test('libera a loja, fecha painel, API e rotas internas, no endereço da loja', () => {
    expect(robots()).toEqual({
      rules: { userAgent: '*', allow: '/', disallow: ['/admin', '/api/', '/next/'] },
      host: getServerSideURL(),
    })
  })
})
