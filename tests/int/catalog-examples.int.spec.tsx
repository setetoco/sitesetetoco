import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { ComponentsSection } from '@/app/(app)/design-system/_sections/ComponentsSection'
import { CatalogPage } from '@/components/catalog/CatalogPage'
import { toast } from '@/components/ui/sonner'
import type { CatalogQuery } from '@/lib/catalog/params'
import { DEFAULT_PRICE_LIMITS, priceRanges } from '@/lib/catalog/settings'
import type { CatalogData, CatalogItem } from '@/lib/catalog/types'
import { EXAMPLE_ITEM_TOAST } from '@/lib/example'

/**
 * Etapa 7, tarefa 15: os itens do protótipo que ainda não existem (ordenar por
 * avaliação, "Últimas unidades", "Sob encomenda", o coração do favorito) só no
 * desenvolvimento, com o selo EXEMPLO e inertes (só o aviso de exemplo: nem
 * endereço nem resultado mudam). Em produção, nada disso é renderizado. Nota,
 * "de/por" e "restam 3" nunca entram num card real: só no card de exemplo do
 * `/design-system`.
 */

const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
const cart = vi.hoisted(() => ({ addItem: vi.fn(() => Promise.resolve()) }))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useCart: () => ({ addItem: cart.addItem }),
}))

beforeAll(() => {
  // O Radix Select usa APIs de ponteiro e rolagem que o jsdom não tem.
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  Element.prototype.scrollIntoView = () => {}
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
  router.push.mockClear()
  cart.addItem.mockClear()
})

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

const vela = (id: number): CatalogItem => ({
  id,
  slug: `vela-${id}`,
  title: `Vela ${id}`,
  cents: 1290 + id,
  hasVariants: false,
  inStock: true,
  createdAt: `2026-10-0${id}T00:00:00.000Z`,
  categoryTitle: 'Velas',
  terms: { categoria: ['velas'], linha: ['ogum'], finalidade: [], material: [] },
})

const DATA: CatalogData = {
  items: [vela(1), vela(2), vela(3)],
  lists: {
    categoria: [{ slug: 'velas', title: 'Velas' }],
    linha: [{ slug: 'ogum', title: 'Ogum' }],
    finalidade: [],
    material: [],
  },
}

function renderCatalog(isProduction: boolean) {
  return render(
    <CatalogPage
      title="Velas"
      path="/categoria/velas"
      data={DATA}
      settings={{ ranges: priceRanges(DEFAULT_PRICE_LIMITS) }}
      query={QUERY}
      base={{ categoria: 'velas' }}
      breadcrumb={[
        { name: 'Início', href: '/' },
        { name: 'Velas', href: '/categoria/velas' },
      ]}
      isProduction={isProduction}
    />,
  )
}

const openSort = () => {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Ordenar por' }), { key: 'Enter' })
  return screen.getByRole('listbox')
}

const openDrawer = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }))
  return screen.getByRole('dialog', { name: 'Filtrar' })
}

const filterColumn = () => screen.getByRole('complementary', { name: 'Filtros de produtos' })

const EXAMPLE_TEXT = ['Mais avaliados', 'Melhor nota', 'Últimas unidades', 'Sob encomenda']

describe('em produção: nenhum item de exemplo', () => {
  test('ordem: só as 3 reais; nada de avaliação no HTML', () => {
    const { container } = renderCatalog(true)
    const list = openSort()
    // Não passa no vazio: as ordens reais estão lá.
    expect(
      within(list)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Relevância', 'Menor preço', 'Maior preço'])
    for (const text of EXAMPLE_TEXT) expect(document.body.textContent).not.toContain(text)
    expect(container.querySelector('[data-slot="example-seal"]')).toBeNull()
    expect(document.body.innerHTML).not.toContain('EXEMPLO')
  })

  test('filtros (coluna e gaveta): só "Em estoque" na Disponibilidade', () => {
    renderCatalog(true)
    const column = within(filterColumn()).getByRole('group', { name: 'Disponibilidade' })
    expect(
      within(column)
        .getAllByRole('checkbox')
        .map((c) => c.id),
    ).toHaveLength(1)
    expect(within(column).getByRole('checkbox', { name: /Em estoque/ })).toBeTruthy()

    const drawer = within(openDrawer()).getByRole('group', { name: 'Disponibilidade' })
    expect(within(drawer).getByRole('checkbox', { name: /Em estoque/ })).toBeTruthy()
    for (const text of EXAMPLE_TEXT) expect(document.body.textContent).not.toContain(text)
    expect(document.body.innerHTML).not.toContain('EXEMPLO')
  })

  test('cards reais sem coração', () => {
    renderCatalog(true)
    expect(screen.getAllByRole('link', { name: /^Vela \d$/ })).toHaveLength(3)
    expect(screen.queryByRole('button', { name: /favoritos/ })).toBeNull()
    expect(document.body.innerHTML).not.toContain('EXEMPLO')
  })
})

describe('em desenvolvimento: itens de exemplo com selo, inertes', () => {
  test('ordem: as 2 de avaliação depois das reais, cada uma com o selo', () => {
    renderCatalog(false)
    const options = within(openSort()).getAllByRole('option')
    expect(options).toHaveLength(5)
    for (const name of ['Mais avaliados', 'Melhor nota']) {
      const option = screen.getByRole('option', { name: new RegExp(name) })
      expect(within(option).getByText('EXEMPLO').dataset.slot).toBe('example-seal')
    }
    expect(within(options[0]!).queryByText('EXEMPLO')).toBeNull()
  })

  test.each(['Melhor nota', 'Mais avaliados'])(
    'escolher "%s": aviso de exemplo, sem navegar, a ordem fica',
    (name) => {
      const success = vi.spyOn(toast, 'success').mockImplementation(() => 1)
      renderCatalog(false)
      openSort()
      fireEvent.click(screen.getByRole('option', { name: new RegExp(name) }))
      expect(success).toHaveBeenCalledWith(EXAMPLE_ITEM_TOAST)
      expect(router.push).not.toHaveBeenCalled()
      expect(screen.getByRole('combobox', { name: 'Ordenar por' }).textContent).toBe('Relevância')
    },
  )

  test('coluna: "Últimas unidades" e "Sob encomenda" com selo; marcar só avisa', () => {
    vi.useFakeTimers()
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 1)
    renderCatalog(false)
    const group = within(filterColumn()).getByRole('group', { name: 'Disponibilidade' })
    expect(within(group).getAllByRole('checkbox')).toHaveLength(3)
    for (const name of ['Últimas unidades', 'Sob encomenda']) {
      const box = within(group).getByRole('checkbox', { name: new RegExp(name) })
      expect(box.closest('div')!.querySelector('[data-slot="example-seal"]')).not.toBeNull()
      fireEvent.click(box)
      expect(box.getAttribute('aria-checked')).toBe('false')
    }
    expect(success).toHaveBeenCalledTimes(2)
    expect(success).toHaveBeenCalledWith(EXAMPLE_ITEM_TOAST)
    // A coluna navega 250 ms depois da mudança: nada foi mudado, nada navega.
    act(() => vi.advanceTimersByTime(1000))
    expect(router.push).not.toHaveBeenCalled()
  })

  test('gaveta: os mesmos itens; marcar só avisa e a contagem não muda', () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 1)
    renderCatalog(false)
    const dialog = within(openDrawer())
    const box = dialog.getByRole('checkbox', { name: /Sob encomenda/ })
    expect(box.closest('div')!.querySelector('[data-slot="example-seal"]')).not.toBeNull()
    expect(dialog.getByRole('checkbox', { name: /Últimas unidades/ })).toBeTruthy()
    fireEvent.click(box)
    expect(success).toHaveBeenCalledWith(EXAMPLE_ITEM_TOAST)
    expect(box.getAttribute('aria-checked')).toBe('false')
    expect(dialog.getByRole('button', { name: 'Ver 3 produtos' })).toBeTruthy()
  })

  test('coração no card: "Adicionar {nome} aos favoritos", com selo; clicar só avisa', () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 1)
    renderCatalog(false)
    const heart = screen.getByRole('button', { name: 'Adicionar Vela 1 aos favoritos' })
    expect(heart.getAttribute('aria-pressed')).toBeNull()
    expect(screen.getAllByRole('button', { name: /aos favoritos$/ })).toHaveLength(3)
    const card = heart.closest('article')!
    const seal = card.querySelector('[data-slot="example-seal"]')
    expect(seal).not.toBeNull()
    // O selo some e aparece junto com o coração (mesmo bloco com as classes de opacidade):
    // nunca um selo solto no canto do card.
    const fades = (el: Element) => el.closest('[class*="group-hover:opacity-100"]')
    expect(fades(seal!)).not.toBeNull()
    expect(fades(seal!)).toBe(fades(heart))
    fireEvent.click(heart)
    expect(success).toHaveBeenCalledWith(EXAMPLE_ITEM_TOAST)
    expect(cart.addItem).not.toHaveBeenCalled()
    expect(router.push).not.toHaveBeenCalled()
  })

  test('card real nunca ganha nota, "de/por" nem "restam"', () => {
    renderCatalog(false)
    const card = screen.getByRole('link', { name: 'Vela 1' }).closest('article')!
    expect(card.textContent).not.toMatch(/Restam|\(\d+\)|\d,\d(?!\d)/)
    expect(card.querySelector('.line-through')).toBeNull()
  })
})

test('/design-system: card de exemplo com nota, "de/por" e "restam 3", com selo', () => {
  render(<ComponentsSection />)
  const card = screen.getByText('Guia de Xangô em cristal').closest('article')!
  const scope = within(card)
  expect(scope.getByText('EXEMPLO').dataset.slot).toBe('example-seal')
  expect(scope.getByText('4,9')).toBeTruthy()
  expect(scope.getByText('(66)')).toBeTruthy()
  expect(scope.getByText('Restam 3 unidades')).toBeTruthy()
  expect(card.querySelector('.line-through')?.textContent).toMatch(/R\$\s165,48/)
  // Nome inteiro também no exemplo (WCAG 1.4.12): sem corte, quebra e reserva 2 linhas, como o ProductCard.
  const heading = card.querySelector('h3')!
  expect(heading.outerHTML).not.toMatch(/line-clamp|truncate|text-ellipsis/)
  const classes = heading.className.split(' ')
  expect(classes).toEqual(expect.arrayContaining(['break-words', 'min-h-[2lh]', 'text-balance']))
})
