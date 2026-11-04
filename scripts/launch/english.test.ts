import { describe, expect, test } from 'vitest'

import { findEnglishUiText } from './english.ts'

const texts = (source: string) => findEnglishUiText(source, 'x.tsx').map((f) => f.text)

/**
 * Texto de interface em inglês (check:launch). Lê o código com o parser do
 * TypeScript e olha só o que vira texto de tela; palavra que só existe em
 * inglês reprova.
 */
describe('detector de texto de interface em inglês', () => {
  test.each([
    [
      "const sorting = [{ slug: 'priceInBRL', reverse: false, title: 'Price: Low to high' }]",
      'Price: Low to high',
    ],
    ["throw new Error('Invalid login')", 'Invalid login'],
    ['<p>Try again later</p>', 'Try again later'],
    ['<input placeholder="Search for products" />', 'Search for products'],
    ['<button aria-label="Close menu" />', 'Close menu'],
    ["toast.error('Something went wrong')", 'Something went wrong'],
    ["const field = { label: 'First name' }", 'First name'],
    ['<p>{`Showing ${n} results`}</p>', 'Showing  results'],
    ["<p>{open ? 'Close' : 'Abrir'}</p>", 'Close'],
    ["<p>{name || 'Unknown user'}</p>", 'Unknown user'],
  ])('acusa %s', (source, text) => {
    expect(texts(source)).toEqual([text])
  })

  test.each([
    "const sorting = [{ title: 'Preço: menor para maior' }]",
    "throw new Error('E-mail ou senha incorretos')",
    '<p>Seu carrinho está vazio.</p>',
    '<p>Total no Pix</p>',
    "import { Price } from '@/components/store/Price'",
    '<div className="text-sm font-medium" data-slot="price" />',
    "const sort = { slug: '-createdAt', reverse: true }",
    "console.log('cart updated')",
    "const field = { name: 'title', type: 'text' }",
    "<p>{tone === 'error' && <b>Falhou</b>}</p>",
    "<p>{open ? 'Fechar' : 'Abrir'}</p>",
    '<p>Pix e parcelas vêm de <code>src/lib/payment.ts</code>, a mesma regra</p>',
    '<p>Foto pela StoreImage (next/image + Cloudinary)</p>',
  ])('não acusa %s', (source) => {
    expect(texts(source)).toEqual([])
  })

  test('aponta arquivo e linha do texto', () => {
    const found = findEnglishUiText("const a = 1\nthrow new Error('Invalid login')", 'src/auth.tsx')
    expect(found).toEqual([
      { category: 'Texto em inglês', file: 'src/auth.tsx', line: 2, text: 'Invalid login' },
    ])
  })

  test('exceção na própria linha com motivo não acusa', () => {
    const source =
      '<p>Pix</p> {/* x */}\n<abbr title="Search Engine Optimization" /> // check-launch-ok: sigla técnica, só no admin'
    expect(texts(source)).toEqual([])
  })

  test('exceção sem motivo é acusada', () => {
    const found = findEnglishUiText("throw new Error('Invalid login') // check-launch-ok:", 'a.ts')
    expect(found.map((f) => f.category)).toEqual(['Exceção sem motivo'])
  })

  test('exceção só vale na própria linha', () => {
    const source = "// check-launch-ok: motivo qualquer escrito\nthrow new Error('Invalid login')"
    expect(texts(source)).toEqual(['Invalid login'])
  })
})
