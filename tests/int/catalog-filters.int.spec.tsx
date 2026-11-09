import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { CatalogFilters } from '@/components/catalog/CatalogFilters.client'
import type { CatalogQuery } from '@/lib/catalog/params'
import type { CatalogResult } from '@/lib/catalog/query'

afterEach(cleanup)

const QUERY: CatalogQuery = {
  linha: [],
  finalidade: [],
  material: [],
  categoria: [],
  preco: null,
  emEstoque: false,
  ordem: 'relevancia',
  pagina: 1,
  q: null,
}

const RESULT: CatalogResult = {
  items: [],
  total: 9,
  page: 1,
  pageCount: 1,
  outOfRange: false,
  groups: [
    {
      key: 'linha',
      legend: 'Linha',
      options: [
        { slug: 'ogum', title: 'Ogum', count: 8, checked: false, disabled: false },
        { slug: 'oxum', title: 'Oxum', count: 1, checked: false, disabled: false },
        { slug: 'xango', title: 'Xangô', count: 0, checked: false, disabled: true },
      ],
    },
    {
      key: 'material',
      legend: 'Material',
      options: [{ slug: 'cristal', title: 'Cristal', count: 3, checked: false, disabled: false }],
    },
  ],
  prices: [
    {
      id: 'ate-50',
      label: 'Até R$ 50',
      minCents: 0,
      maxCents: 5000,
      count: 6,
      checked: false,
      disabled: false,
    },
    {
      id: '50-mais',
      label: 'Acima de R$ 50',
      minCents: 5000,
      maxCents: null,
      count: 0,
      checked: false,
      disabled: true,
    },
  ],
  inStock: { count: 7, checked: false, disabled: false },
}

function setup(query: Partial<CatalogQuery> = {}, result: CatalogResult = RESULT) {
  const onChange = vi.fn()
  render(<CatalogFilters result={result} query={{ ...QUERY, ...query }} onChange={onChange} />)
  return { onChange }
}

describe('CatalogFilters', () => {
  test('um fieldset por grupo, na ordem: facetas, Preço, Disponibilidade', () => {
    setup()
    const legends = screen.getAllByRole('group').map((g) => g.querySelector('legend')?.textContent)
    expect(legends).toEqual(['Linha', 'Material', 'Preço', 'Disponibilidade'])
    const linha = screen.getByRole('group', { name: 'Linha' })
    expect(within(linha).getAllByRole('checkbox')).toHaveLength(3)
  })

  test('nome acessível com a contagem por extenso; "(8)" visível fica fora do leitor', () => {
    setup()
    expect(screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' })).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Oxum, 1 produto' })).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Em estoque, 7 produtos' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Até R$ 50, 6 produtos' })).toBeTruthy()
    const visible = screen.getByText('(8)')
    expect(visible.closest('[aria-hidden="true"]')).toBeTruthy()
  })

  test('caixa marcada para o slug do query', () => {
    setup(
      { linha: ['oxum'] },
      {
        ...RESULT,
        groups: RESULT.groups.map((g) =>
          g.key === 'linha'
            ? { ...g, options: g.options.map((o) => ({ ...o, checked: o.slug === 'oxum' })) }
            : g,
        ),
      },
    )
    expect(
      screen.getByRole('checkbox', { name: 'Oxum, 1 produto' }).getAttribute('aria-checked'),
    ).toBe('true')
    expect(
      screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' }).getAttribute('aria-checked'),
    ).toBe('false')
  })

  test('preço: "Qualquer preço" marcado sem faixa; faixa do query marcada', () => {
    setup()
    expect(
      (screen.getByRole('radio', { name: 'Qualquer preço' }) as HTMLInputElement).checked,
    ).toBe(true)
    cleanup()
    setup({ preco: 'ate-50' })
    expect(
      (screen.getByRole('radio', { name: 'Até R$ 50, 6 produtos' }) as HTMLInputElement).checked,
    ).toBe(true)
  })

  test('opção que daria zero: desabilitada, estilo de indisponível, nunca opacidade', () => {
    setup()
    const xango = screen.getByRole('checkbox', { name: 'Xangô, 0 produtos' })
    expect(xango.hasAttribute('disabled')).toBe(true)
    const range = screen.getByRole('radio', { name: 'Acima de R$ 50, 0 produtos' })
    expect(range.hasAttribute('disabled')).toBe(true)
    const labels = [document.querySelector(`label[for="${xango.id}"]`), range.closest('label')]
    for (const label of labels) {
      expect(label?.classList.contains('text-texto-desabilitado')).toBe(true)
    }
    for (const el of [xango, range]) {
      const row = el.parentElement as HTMLElement
      expect(row.outerHTML).not.toMatch(/opacity-/)
    }
    // a caixa de seleção já é tracejada no ui/checkbox; o rádio segue a mesma regra
    expect(xango.className).toMatch(/disabled:border-dashed/)
    expect(range.className).toMatch(/disabled:border-dashed/)
    // a opção habilitada não pinta de desabilitado
    const ogum = screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' })
    expect(
      document
        .querySelector(`label[for="${ogum.id}"]`)
        ?.classList.contains('text-texto-desabilitado'),
    ).toBe(false)
  })

  test('marcar "Ogum" chama onChange com linha: ["ogum"]', () => {
    const { onChange } = setup()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    expect(onChange).toHaveBeenCalledWith({ ...QUERY, linha: ['ogum'] })
  })

  test('marcar mantém a ordem do cadastro; desmarcar tira só aquela', () => {
    const checked = (slugs: string[]): CatalogResult => ({
      ...RESULT,
      groups: RESULT.groups.map((g) =>
        g.key === 'linha'
          ? { ...g, options: g.options.map((o) => ({ ...o, checked: slugs.includes(o.slug) })) }
          : g,
      ),
    })
    const { onChange } = setup({ linha: ['oxum'] }, checked(['oxum']))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    expect(onChange).toHaveBeenLastCalledWith({ ...QUERY, linha: ['ogum', 'oxum'] })
    cleanup()
    const second = setup({ linha: ['ogum', 'oxum'] }, checked(['ogum', 'oxum']))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    expect(second.onChange).toHaveBeenLastCalledWith({ ...QUERY, linha: ['oxum'] })
  })

  test('preço e estoque chamam onChange com a consulta nova', () => {
    const { onChange } = setup({ preco: 'ate-50' })
    fireEvent.click(screen.getByRole('radio', { name: 'Qualquer preço' }))
    expect(onChange).toHaveBeenLastCalledWith({ ...QUERY, preco: null })
    cleanup()
    const second = setup()
    fireEvent.click(screen.getByRole('radio', { name: 'Até R$ 50, 6 produtos' }))
    expect(second.onChange).toHaveBeenLastCalledWith({ ...QUERY, preco: 'ate-50' })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Em estoque, 7 produtos' }))
    expect(second.onChange).toHaveBeenLastCalledWith({ ...QUERY, emEstoque: true })
  })

  test('na página 3, qualquer mudança manda pagina: 1', () => {
    const { onChange } = setup({ pagina: 3 })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    expect(onChange).toHaveBeenLastCalledWith({ ...QUERY, linha: ['ogum'], pagina: 1 })
    fireEvent.click(screen.getByRole('radio', { name: 'Até R$ 50, 6 produtos' }))
    expect(onChange).toHaveBeenLastCalledWith({ ...QUERY, preco: 'ate-50', pagina: 1 })
  })

  test('"Limpar filtros" é botão (age, não navega): mantém q e ordem, tira os filtros, volta à página 1', () => {
    const { onChange } = setup({
      q: 'vela',
      ordem: 'menor-preco',
      linha: ['ogum'],
      preco: 'ate-50',
      emEstoque: true,
      pagina: 2,
    })
    expect(screen.queryByRole('link', { name: 'Limpar filtros' })).toBeNull()
    const clear = screen.getByRole('button', { name: 'Limpar filtros' })
    expect(clear.tagName).toBe('BUTTON')
    expect(clear.dataset.slot).toBe('button') // o ui/button da loja
    fireEvent.click(clear)
    expect(onChange).toHaveBeenCalledWith({ ...QUERY, q: 'vela', ordem: 'menor-preco', pagina: 1 })
  })

  test('"Limpar filtros": contorno marrom (secundário), pílula, borda padrão do protótipo (.f-clear)', () => {
    setup()
    const classes = screen.getByRole('button', { name: 'Limpar filtros' }).className.split(' ')
    expect(classes).toEqual(
      expect.arrayContaining(['rounded-pill', 'border-borda-padrao', 'text-texto-secundario']),
    )
    expect(classes).not.toContain('border-borda-enfase')
    // nunca o dourado: só a compra é dourada
    expect(classes.join(' ')).not.toMatch(/destaque/)
  })
})
