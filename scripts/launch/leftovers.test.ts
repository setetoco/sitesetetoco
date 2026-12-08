import { describe, expect, test } from 'vitest'

import { envLeftovers, findLeftovers, isScanned } from './leftovers.ts'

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
    ['<p>Designed in Michigan</p>', 'Fora do Brasil'],
    ["country: 'GB',", 'Fora do Brasil'],
    ["city: 'London',", 'Fora do Brasil'],
    ['DATABASE_URL=mongodb://127.0.0.1/template-ecommerce', 'Banco do exemplo'],
    ["label: 'Find my order',", 'Navegação do exemplo'],
    ["label: 'Source Code',", 'Navegação do exemplo'],
    ['<p>Your cart is empty.</p>', 'Texto em inglês'],
    ['{copyrightName} All rights reserved.', 'Texto em inglês'],
    ['<h1>Log in</h1>', 'Texto em inglês'],
    ["code: 'BEMVINDO',", 'Exemplo do protótipo'],
    ["cnpj: '00.000.000/0001-00',", 'Exemplo do protótipo'],
    ["whatsapp: '5511999999999',", 'Exemplo do protótipo'],
    ['<p>+12 mil clientes</p>', 'Exemplo do protótipo'],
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
    "country: 'BR',",
    "city: 'São Paulo',",
    'DATABASE_URL=postgresql://usuario:senha@localhost:5432/loja',
  ])('não acusa código da loja: %s', (line) => {
    expect(findLeftovers(line, 'x.tsx')).toEqual([])
  })

  test('aponta arquivo e linha', () => {
    const found = findLeftovers('ok\n<p>Designed in Michigan</p>', 'src/Footer.tsx')
    expect(found[0]).toMatchObject({ file: 'src/Footer.tsx', line: 2 })
  })

  test.each(['.env.example', 'src/app/page.tsx', 'public/icon.svg', 'README.md'])(
    'varre %s',
    (file) => expect(isScanned(file)).toBe(true),
  )

  test.each(['.env', 'public/favicon.ico', 'src/payload-types.ts'])('não varre %s', (file) =>
    expect(isScanned(file)).toBe(false),
  )

  test('exceção na própria linha com motivo só cala texto em inglês', () => {
    expect(
      findLeftovers(
        '<p>Log in</p> {/* check-launch-ok: termo do painel, fica em inglês */}',
        'x.tsx',
      ),
    ).toEqual([])
    // Stripe e marca do Payload nunca têm exceção
    expect(
      findLeftovers(
        "'stripe' // check-launch-ok: nome do adaptador antigo, só no teste",
        'x.ts',
      ).map((f) => f.category),
    ).toEqual(['Stripe'])
  })

  test('exceção sem motivo é acusada', () => {
    expect(
      findLeftovers('<p>Log in</p> // check-launch-ok:', 'x.tsx').map((f) => f.category),
    ).toEqual(['Exceção sem motivo'])
  })

  test('nome do site e da empresa ainda do exemplo, sem mostrar o valor', () => {
    const found = envLeftovers({ COMPANY_NAME: 'Payload Inc.', SITE_NAME: 'Loja 7 Toco' })
    expect(found.map((f) => f.text)).toEqual(['COMPANY_NAME ainda é o valor do exemplo'])
    expect(JSON.stringify(found)).not.toContain('Payload Inc.')
  })

  test('segredo com o valor do .env.example do Payload reprova, sem mostrar o valor', () => {
    const found = envLeftovers({
      PAYLOAD_SECRET: 'mygeneratedsecret',
      PREVIEW_SECRET: 'demo-draft-secret',
    })
    expect(found).toEqual([
      expect.objectContaining({
        category: 'Segredo do exemplo',
        text: 'PAYLOAD_SECRET ainda é o valor do exemplo',
      }),
      expect.objectContaining({
        category: 'Segredo do exemplo',
        text: 'PREVIEW_SECRET ainda é o valor do exemplo',
      }),
    ])
    expect(JSON.stringify(found)).not.toMatch(/mygeneratedsecret|demo-draft-secret/)
  })
})
