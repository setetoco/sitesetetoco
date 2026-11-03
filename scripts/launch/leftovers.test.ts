import { describe, expect, test } from 'vitest'

import { envLeftovers, findLeftovers } from './leftovers.ts'

/**
 * Só a lógica do detector. A varredura do repositório (`pnpm check:launch`)
 * fica fora do test:int de propósito: hoje ela reprova (sobras do exemplo).
 */
describe('detector de sobras do exemplo do Payload', () => {
  test.each([
    ["import { loadStripe } from '@stripe/stripe-js'", 'Stripe'],
    ['"stripe": "18.5.0",', 'Stripe'],
    ['<a href="https://payloadcms.com">Crafted by Payload</a>', 'Marca do Payload'],
    ['aria-label={`Payload logo`}', 'Marca do Payload'],
    ['<p>Designed in Michigan</p>', 'Estados Unidos'],
    ["label: 'Find my order',", 'Navegação do exemplo'],
    ["label: 'Source Code',", 'Navegação do exemplo'],
    ['<p>Your cart is empty.</p>', 'Texto em inglês'],
    ['{copyrightName} All rights reserved.', 'Texto em inglês'],
    ['<h1>Log in</h1>', 'Texto em inglês'],
  ])('acha sobra em %s', (line, category) => {
    expect(findLeftovers(line, 'x.tsx').map((f) => f.category)).toContain(category)
  })

  test.each([
    "import { toast } from '@/components/ui/sonner'",
    '<p>Seu carrinho está vazio.</p>',
    "label: 'Minha conta',",
    'Total: R$ 12,90',
    'Status do pedido',
    "import { buildConfig } from 'payload'",
  ])('não acusa código da loja: %s', (line) => {
    expect(findLeftovers(line, 'x.tsx')).toEqual([])
  })

  test('aponta arquivo e linha', () => {
    const found = findLeftovers('ok\n<p>Designed in Michigan</p>', 'src/Footer.tsx')
    expect(found[0]).toMatchObject({ file: 'src/Footer.tsx', line: 2 })
  })

  test('nome do site e da empresa ainda do exemplo, sem mostrar o valor', () => {
    const found = envLeftovers({ COMPANY_NAME: 'Payload Inc.', SITE_NAME: 'Loja 7 Toco' })
    expect(found.map((f) => f.text)).toEqual(['COMPANY_NAME ainda é o valor do exemplo'])
    expect(JSON.stringify(found)).not.toContain('Payload Inc.')
  })
})
