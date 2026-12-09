import { describe, expect, test } from 'vitest'

import { linkHref } from '@/components/Link'
import type { Page } from '@/payload-types'

/**
 * Destino de um link do painel. O endereço digitado (`url`) só vale para link do tipo
 * endereço: num link de página, ele fica guardado sem validação (o Payload não valida campo
 * escondido pela condição) e não pode virar `href`.
 */
const page = (slug: string | null) => ({ relationTo: 'pages' as const, value: { slug } as Page })

describe('linkHref', () => {
  test('página com slug: o caminho dela', () => {
    expect(linkHref({ type: 'reference', reference: page('sobre') })).toBe('/sobre')
  })

  test('a página "home" é a raiz da loja, não uma cópia em /home', () => {
    expect(linkHref({ type: 'reference', reference: page('home') })).toBe('/')
  })

  test('endereço: a URL', () => {
    expect(linkHref({ type: 'custom', url: '/shop' })).toBe('/shop')
  })

  test('página sem slug (rascunho, apagada) não cai na URL guardada', () => {
    expect(
      linkHref({ type: 'reference', reference: page(null), url: 'javascript:alert(1)' }),
    ).toBeNull()
  })

  test('vazio: null', () => {
    expect(linkHref({ type: 'custom', url: '' })).toBeNull()
  })
})
