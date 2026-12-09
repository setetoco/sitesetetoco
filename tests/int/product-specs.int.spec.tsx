import type { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ProductSpecs } from '@/components/product/ProductSpecs'
import { ProductStory } from '@/components/product/ProductStory'
import { specRows } from '@/lib/product/specs'
import type { PageVariant, ProductPageData } from '@/lib/product/types'

/**
 * Etapa 8, tarefa 11: a ficha do produto (montada do cadastro, linha vazia
 * some), "Sobre este produto" e "Uso e cuidados" (textos do painel, lidos no
 * servidor), como a `.ficha`, a `.desc` e a `.tradicao` de produto.html.
 */

// O RichText traz os blocos do template; o de código importa o @payloadcms/ui (CSS que o Node não lê).

afterEach(cleanup)

type SpecData = Parameters<typeof specRows>[0]

/** Só o que a ficha lê; o resto do produto não importa aqui. */
const product = (overrides: Partial<ProductPageData> = {}): SpecData =>
  ({
    materials: [],
    weightGrams: null,
    dimensionsCm: null,
    origin: null,
    sku: null,
    ...overrides,
  }) as SpecData

/** Só o que a ficha lê da variação escolhida (ou da padrão, antes da escolha). */
const chosen = (overrides: Partial<PageVariant> = {}) => ({
  sku: null,
  weightGrams: null,
  dimensionsCm: null,
  ...overrides,
})

const full = product({
  materials: ['Parafina', 'Pavio de algodão'],
  weightGrams: 700,
  dimensionsCm: { height: 8, width: 8, length: 14 },
  origin: 'Brasil',
  sku: 'VEL-7D',
})

const textNode = (text: string, format = 0) => ({
  type: 'text',
  version: 1,
  text,
  format,
  detail: 0,
  mode: 'normal',
  style: '',
})

const paragraph = (...children: object[]) => ({
  type: 'paragraph',
  version: 1,
  direction: 'ltr',
  format: '',
  indent: 0,
  textFormat: 0,
  children,
})

const editorState = (...children: object[]): SerializedEditorState =>
  ({
    root: { type: 'root', version: 1, direction: 'ltr', format: '', indent: 0, children },
  }) as unknown as SerializedEditorState

/** Rich text com um parágrafo por texto. */
const richText = (...paragraphs: string[]) =>
  editorState(...paragraphs.map((text) => paragraph(textNode(text))))

describe('specRows', () => {
  test('ordem Material, Peso, Dimensões, Origem, SKU, no formato da loja', () => {
    expect(specRows(full, null)).toEqual([
      { label: 'Material', value: 'Parafina, Pavio de algodão' },
      { label: 'Peso', value: '700 g' },
      { label: 'Dimensões', value: '8 × 8 × 14 cm' },
      { label: 'Origem', value: 'Brasil' },
      { label: 'SKU', value: 'VEL-7D' },
    ])
  })

  test('ficha com variação escolhida mostra o peso, as medidas e o SKU dela ("Peso" → "40 g")', () => {
    const pequena = chosen({
      sku: 'VEL-7D-P',
      weightGrams: 40,
      dimensionsCm: { height: 3, width: 10, length: 15 },
    })
    expect(specRows(full, pequena)).toEqual([
      { label: 'Material', value: 'Parafina, Pavio de algodão' },
      { label: 'Peso', value: '40 g' },
      { label: 'Dimensões', value: '3 × 10 × 15 cm' },
      { label: 'Origem', value: 'Brasil' },
      { label: 'SKU', value: 'VEL-7D-P' },
    ])
  })

  test('variação sem peso nem medidas (linha antiga): nem os do produto, que não são dela', () => {
    expect(specRows(full, chosen({ sku: 'VEL-7D-P' })).map((row) => row.label)).toEqual([
      'Material',
      'Origem',
      'SKU',
    ])
  })

  test('decimais com vírgula e milhar com ponto (pt-BR)', () => {
    const rows = specRows(
      product({ weightGrams: 1200.5, dimensionsCm: { height: 8.5, width: 8, length: 14.25 } }),
      null,
    )
    expect(rows).toEqual([
      { label: 'Peso', value: '1.200,5 g' },
      { label: 'Dimensões', value: '8,5 × 8 × 14,25 cm' },
    ])
  })

  test('linha sem valor some', () => {
    expect(specRows(product({ origin: 'Brasil' }), null)).toEqual([
      { label: 'Origem', value: 'Brasil' },
    ])
  })

  test('sem SKU da variação, o do produto', () => {
    expect(specRows(product({ sku: 'VEL-7D' }), chosen())).toEqual([
      { label: 'SKU', value: 'VEL-7D' },
    ])
  })

  test('produto sem nada → nenhuma linha', () => {
    expect(specRows(product(), null)).toEqual([])
  })
})

describe('ProductSpecs', () => {
  const pairs = () =>
    within(document.querySelector('dl')!)
      .getAllByRole('term')
      .map((term) => [term.textContent, term.nextElementSibling?.textContent])

  test('"Ficha do produto" (h2) e as linhas em dl, na ordem', () => {
    render(<ProductSpecs rows={specRows(full, null)} />)
    expect(screen.getByRole('heading', { level: 2, name: 'Ficha do produto' })).toBeTruthy()
    expect(pairs()).toEqual([
      ['Material', 'Parafina, Pavio de algodão'],
      ['Peso', '700 g'],
      ['Dimensões', '8 × 8 × 14 cm'],
      ['Origem', 'Brasil'],
      ['SKU', 'VEL-7D'],
    ])
  })

  test('divisória inteira: a linha do rótulo e a do valor são uma só, na base do par, e o texto fica na mesma linha de base', () => {
    // com a borda no dt e no dd, o vão entre as colunas cortava a divisória em duas
    render(<ProductSpecs rows={specRows(full, null)} />)
    const terms = within(document.querySelector('dl')!).getAllByRole('term')
    for (const term of terms) {
      const row = term.parentElement!
      expect(row.tagName).toBe('DIV')
      expect(row.querySelector('dd')).toBe(term.nextElementSibling)
      expect(row.className.split(' ')).toEqual(
        expect.arrayContaining(['col-span-2', 'grid-cols-subgrid', 'items-baseline']),
      )
      expect(term.className).not.toMatch(/\bborder-b\b/)
      expect(term.nextElementSibling!.className).not.toMatch(/\bborder-b\b/)
    }
    // divisória entre as linhas, nunca depois da última
    expect(terms.slice(0, -1).every((t) => t.parentElement!.className.includes('border-b'))).toBe(
      true,
    )
    expect(terms.at(-1)!.parentElement!.className).toMatch(/\blast:border-b-0\b/)
  })

  test('sem linhas: nenhuma ficha', () => {
    const { container } = render(<ProductSpecs rows={[]} />)
    expect(container.innerHTML).toBe('')
  })
})

describe('ProductStory', () => {
  const section = (name: string) => screen.queryByRole('region', { name })

  test('"Sobre este produto" e "Uso e cuidados": seções nomeadas pelo próprio h2 (aria-labelledby)', () => {
    render(
      <ProductStory
        description={richText('Vela de parafina para sete dias.')}
        usageCare={richText('Acenda num suporte firme.')}
      />,
    )
    for (const name of ['Sobre este produto', 'Uso e cuidados']) {
      const region = section(name)!
      const heading = within(region).getByRole('heading', { level: 2, name })
      expect(region.getAttribute('aria-labelledby')).toBe(heading.id)
      expect(region.classList.contains('max-w-leitura')).toBe(true)
    }
    expect(within(section('Sobre este produto')!).getByText('Vela de parafina para sete dias.'))
    expect(within(section('Uso e cuidados')!).getByText('Acenda num suporte firme.'))
  })

  test('no desktop, as duas seções lado a lado (a metade direita não fica vazia); no celular, uma embaixo da outra', () => {
    render(
      <ProductStory
        description={richText('Vela de parafina para sete dias.')}
        usageCare={richText('Acenda num suporte firme.')}
      />,
    )
    const wrapper = section('Sobre este produto')!.parentElement!
    expect(section('Uso e cuidados')!.parentElement).toBe(wrapper)
    expect(wrapper.className.split(' ')).toEqual(
      expect.arrayContaining(['grid', 'gap-secao', 'lg:grid-cols-2', 'lg:items-start']),
    )
  })

  test('só uma das seções: largura de leitura inteira, sem a 2ª coluna vazia', () => {
    render(<ProductStory description={richText('Vela de parafina.')} usageCare={null} />)
    const wrapper = section('Sobre este produto')!.parentElement!
    expect(wrapper.className.split(' ')).not.toContain('lg:grid-cols-2')
  })

  test('"Uso e cuidados" termina com a linha fixa da loja', () => {
    render(<ProductStory description={null} usageCare={richText('Acenda num suporte firme.')} />)
    const paragraphs = within(section('Uso e cuidados')!).getAllByRole('paragraph')
    expect(paragraphs.at(-1)!.textContent).toBe(
      'Dúvida sobre a prática? Converse com quem te orienta.',
    )
  })

  test('o texto do painel sai com a tipografia da loja (sem prose, sem gutter)', () => {
    render(<ProductStory description={richText('Vela de parafina.')} usageCare={null} />)
    // o invólucro do RichText: o pai do parágrafo
    const text = screen.getByText('Vela de parafina.').closest('p')!.parentElement!
    expect(text.classList.contains('prose')).toBe(false)
    expect(text.classList.contains('texto-painel')).toBe(true)
    expect(text.classList.contains('container')).toBe(false)
  })

  test('usageCare nulo → sem "Uso e cuidados"', () => {
    render(<ProductStory description={richText('Vela de parafina.')} usageCare={null} />)
    expect(section('Sobre este produto')).toBeTruthy()
    expect(section('Uso e cuidados')).toBeNull()
    expect(screen.queryByText(/Converse com quem te orienta/)).toBeNull()
  })

  test('texto apagado no painel (só parágrafo vazio) conta como vazio', () => {
    render(<ProductStory description={editorState(paragraph())} usageCare={editorState()} />)
    expect(section('Sobre este produto')).toBeNull()
    expect(section('Uso e cuidados')).toBeNull()
  })

  test('sem nenhum texto: nada renderizado', () => {
    const { container } = render(<ProductStory description={null} usageCare={null} />)
    expect(container.innerHTML).toBe('')
  })

  const linebreak = { type: 'linebreak', version: 1 }
  const list = (...items: object[][]) => ({
    type: 'list',
    version: 1,
    listType: 'bullet',
    tag: 'ul',
    start: 1,
    direction: 'ltr',
    format: '',
    indent: 0,
    children: items.map((children, i) => ({
      type: 'listitem',
      version: 1,
      value: i + 1,
      direction: 'ltr',
      format: '',
      indent: 0,
      children,
    })),
  })
  const horizontalRule = { type: 'horizontalrule', version: 1 }
  const upload = {
    type: 'upload',
    version: 3,
    relationTo: 'media',
    fields: null,
    value: { id: 1, url: '/vela.jpg', mimeType: 'image/jpeg', width: 10, height: 10, alt: 'Vela' },
  }

  test.each([
    ['só espaços', editorState(paragraph(textNode('  ')))],
    ['só uma quebra de linha', editorState(paragraph(linebreak))],
    ['só um item de lista vazio', editorState(list([]))],
    ['só uma linha horizontal', editorState(horizontalRule)],
    [
      'linha horizontal entre parágrafos vazios',
      editorState(paragraph(), horizontalRule, paragraph()),
    ],
  ])('texto em branco no painel (%s) conta como vazio', (_, state) => {
    render(<ProductStory description={state} usageCare={state} />)
    expect(section('Sobre este produto')).toBeNull()
    expect(section('Uso e cuidados')).toBeNull()
  })

  test('linha horizontal junto de texto segue no texto', () => {
    const state = editorState(paragraph(textNode('Vela de parafina.')), horizontalRule)
    render(<ProductStory description={state} usageCare={null} />)
    expect(within(section('Sobre este produto')!).getByRole('separator')).toBeTruthy()
  })

  test('só uma imagem (upload), sem texto, é conteúdo: a seção aparece', () => {
    render(<ProductStory description={editorState(upload)} usageCare={null} />)
    expect(within(section('Sobre este produto')!).getByRole('img', { name: 'Vela' })).toBeTruthy()
  })

  const heading = (tag: 'h1' | 'h2' | 'h3' | 'h4', text: string) => ({
    type: 'heading',
    version: 1,
    tag,
    direction: 'ltr',
    format: '',
    indent: 0,
    children: [textNode(text)],
  })

  const headingsAt = (region: HTMLElement, level: number) =>
    within(region)
      .queryAllByRole('heading', { level })
      .map((node) => node.textContent)

  test('títulos do painel: h1 e h2 viram h3 (um só h1 na página, h2 só da seção); h3 e h4 ficam', () => {
    render(
      <ProductStory
        description={editorState(
          heading('h1', 'Origem'),
          heading('h2', 'Preparo'),
          heading('h3', 'Ritual'),
          heading('h4', 'Dica'),
          paragraph(textNode('Texto.')),
        )}
        usageCare={null}
      />,
    )
    const region = section('Sobre este produto')!
    expect(headingsAt(region, 1)).toEqual([])
    expect(headingsAt(region, 2)).toEqual(['Sobre este produto'])
    expect(headingsAt(region, 3)).toEqual(['Origem', 'Preparo', 'Ritual'])
    expect(headingsAt(region, 4)).toEqual(['Dica'])
  })

  test('o mesmo rebaixamento vale em "Uso e cuidados"', () => {
    render(
      <ProductStory
        description={null}
        usageCare={editorState(heading('h1', 'Antes de acender'))}
      />,
    )
    const region = section('Uso e cuidados')!
    expect(headingsAt(region, 1)).toEqual([])
    expect(headingsAt(region, 2)).toEqual(['Uso e cuidados'])
    expect(headingsAt(region, 3)).toEqual(['Antes de acender'])
  })
})
