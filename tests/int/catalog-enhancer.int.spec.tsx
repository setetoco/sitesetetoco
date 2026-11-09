import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { CatalogNavigation } from '@/components/catalog/CatalogNavigation.client'
import { FiltersDrawer } from '@/components/catalog/FiltersDrawer.client'
import { FiltersEnhancer } from '@/components/catalog/FiltersEnhancer.client'
import { RESULTS_ID, RESULTS_TITLE_ID } from '@/components/catalog/resultsTitle'
import { SortSelect } from '@/components/catalog/SortSelect.client'
import { type CatalogQuery, catalogHref } from '@/lib/catalog/params'
import { runCatalogQuery } from '@/lib/catalog/query'
import { priceRanges } from '@/lib/catalog/settings'
import type { CatalogData, CatalogFilterItem } from '@/lib/catalog/types'

/**
 * Etapa 7, tarefa 11: filtros com JavaScript. No computador, mudar aplica
 * sozinho (uma navegação depois de 250 ms, com a última escolha); no celular,
 * a gaveta "Filtrar" guarda um rascunho e só aplica em "Ver N produtos".
 */

const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))

const scrolled = vi.fn()
beforeAll(() => {
  Element.prototype.scrollIntoView = scrolled
  // O Radix Select usa APIs de ponteiro que o jsdom não tem.
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  router.push.mockReset()
  scrolled.mockClear()
})

const PATH = '/categoria/velas'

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

/** 9 velas: 8 de Ogum (a última esgotada), 1 de Oxum; mais 1 guia fora da base. */
const item = (id: number, linha: string, inStock = true): CatalogFilterItem => ({
  id,
  cents: 1000 * id,
  inStock,
  createdAt: `2026-10-${String(id).padStart(2, '0')}T00:00:00.000Z`,
  terms: { categoria: ['velas'], linha: [linha], finalidade: [], material: [] },
})
const ITEMS: CatalogFilterItem[] = [
  ...Array.from({ length: 7 }, (_, i) => item(i + 1, 'ogum')),
  item(8, 'ogum', false),
  item(9, 'oxum'),
  {
    ...item(10, 'ogum'),
    terms: { categoria: ['guias'], linha: ['ogum'], finalidade: [], material: [] },
  },
]
const LISTS: CatalogData['lists'] = {
  categoria: [
    { slug: 'velas', title: 'Velas' },
    { slug: 'guias', title: 'Guias' },
  ],
  linha: [
    { slug: 'ogum', title: 'Ogum' },
    { slug: 'oxum', title: 'Oxum' },
  ],
  finalidade: [],
  material: [],
}
const RANGES = priceRanges([50, 100, 200])
const BASE = { categoria: 'velas' }

const resultFor = (query: CatalogQuery) =>
  runCatalogQuery({ items: ITEMS, lists: LISTS }, query, { ranges: RANGES, base: BASE })

/** A seção dos resultados da página (sem `tabindex` fixo: `focusResults()` põe e tira), nomeada pelo título. */
function Results() {
  return (
    <section id={RESULTS_ID} aria-labelledby={RESULTS_TITLE_ID}>
      <h2 id={RESULTS_TITLE_ID}>Produtos</h2>
    </section>
  )
}

describe('FiltersEnhancer (computador)', () => {
  function desktop(query: Partial<CatalogQuery> = {}) {
    const q = { ...QUERY, ...query }
    const view = render(
      <>
        <Results />
        <FiltersEnhancer result={resultFor(q)} query={q} path={PATH} />
      </>,
    )
    const rerender = (next: Partial<CatalogQuery>) => {
      const n = { ...QUERY, ...next }
      view.rerender(
        <>
          <Results />
          <FiltersEnhancer result={resultFor(n)} query={n} path={PATH} />
        </>,
      )
    }
    return { rerender }
  }

  test('coluna só a partir de lg (CSS), com nome', () => {
    desktop()
    const aside = screen.getByRole('complementary', { name: 'Filtros de produtos' })
    expect(aside.className).toMatch(/(^| )hidden( |$)/)
    expect(aside.className).toContain('lg:block')
  })

  test('marcar "Ogum" navega depois de 250 ms, sem rolar', () => {
    vi.useFakeTimers()
    desktop()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    expect(router.push).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(250))
    expect(router.push).toHaveBeenCalledTimes(1)
    expect(router.push).toHaveBeenCalledWith('/categoria/velas?linha=ogum', { scroll: false })
  })

  test('duas mudanças rápidas viram um push só, com as duas (R4); a caixa marca na hora', () => {
    vi.useFakeTimers()
    desktop()
    const ogum = screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' })
    fireEvent.click(ogum)
    expect(ogum.getAttribute('aria-checked')).toBe('true')
    act(() => vi.advanceTimersByTime(100))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Oxum, 1 produto' }))
    act(() => vi.advanceTimersByTime(250))
    expect(router.push).toHaveBeenCalledTimes(1)
    expect(router.push).toHaveBeenCalledWith('/categoria/velas?linha=ogum&linha=oxum', {
      scroll: false,
    })
  })

  test('marcar e desmarcar antes da navegação: nada muda, nenhum push', () => {
    vi.useFakeTimers()
    desktop()
    const ogum = screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' })
    fireEvent.click(ogum)
    fireEvent.click(ogum)
    act(() => vi.advanceTimersByTime(500))
    expect(router.push).not.toHaveBeenCalled()
  })

  test('"Limpar filtros" também é uma mudança: mantém busca e ordem', () => {
    vi.useFakeTimers()
    desktop({ linha: ['ogum'], ordem: 'menor-preco', q: 'vela' })
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }))
    act(() => vi.advanceTimersByTime(250))
    expect(router.push).toHaveBeenCalledWith('/categoria/velas?q=vela&ordem=menor-preco', {
      scroll: false,
    })
  })

  test('o endereço muda por fora antes dos 250 ms (ordem, chip, voltar): a espera cai', () => {
    vi.useFakeTimers()
    const { rerender } = desktop()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    act(() => vi.advanceTimersByTime(100))
    rerender({ ordem: 'menor-preco' })
    act(() => vi.advanceTimersByTime(500))
    expect(router.push).not.toHaveBeenCalled()
    // o endereço volta a mandar: Ogum não está nele
    const ogum = screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' })
    expect(ogum.getAttribute('aria-checked')).toBe('false')
  })

  test('na página 3, marcar e desmarcar (ou "Limpar" sem filtro) não navega para a página 1', () => {
    vi.useFakeTimers()
    desktop({ pagina: 3 })
    const ogum = screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' })
    fireEvent.click(ogum)
    fireEvent.click(ogum)
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }))
    act(() => vi.advanceTimersByTime(500))
    expect(router.push).not.toHaveBeenCalled()
    expect(scrolled).not.toHaveBeenCalled()
  })

  test('2ª mudança esperando quando a 1ª navegação chega: a caixa não pisca', () => {
    vi.useFakeTimers()
    const { rerender } = desktop()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    act(() => vi.advanceTimersByTime(250))
    expect(router.push).toHaveBeenLastCalledWith('/categoria/velas?linha=ogum', { scroll: false })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Oxum, 1 produto' }))
    act(() => vi.advanceTimersByTime(100))
    rerender({ linha: ['ogum'] }) // a 1ª navegação chegou
    expect(
      screen.getByRole('checkbox', { name: 'Oxum, 1 produto' }).getAttribute('aria-checked'),
    ).toBe('true')
    act(() => vi.advanceTimersByTime(250))
    expect(router.push).toHaveBeenCalledTimes(2)
    expect(router.push).toHaveBeenLastCalledWith('/categoria/velas?linha=ogum&linha=oxum', {
      scroll: false,
    })
  })

  test('filtro que volta da página 3 para a 1: o foco fica no controle', () => {
    vi.useFakeTimers()
    const { rerender } = desktop({ pagina: 3 })
    const ogum = screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' })
    ogum.focus()
    fireEvent.click(ogum)
    act(() => vi.advanceTimersByTime(250))
    rerender({ linha: ['ogum'] })
    expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    expect(scrolled).not.toHaveBeenCalled()
  })

  test('trocar de página rola até os resultados e foca a seção', () => {
    const { rerender } = desktop({ linha: ['ogum'] })
    expect(document.activeElement).not.toBe(screen.getByRole('region', { name: 'Produtos' }))
    rerender({ linha: ['ogum'], pagina: 2 })
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Produtos' }))
    expect(scrolled).toHaveBeenCalledTimes(1)
  })

  test('filtro mudou e o foco se perdeu (chip removido, "Limpar tudo"): o foco vai aos resultados', () => {
    const { rerender } = desktop({ linha: ['ogum', 'oxum'] })
    // o link ativado sumiu com a navegação: o foco cai no body (o Next não o move)
    ;(document.activeElement as HTMLElement | null)?.blur()
    expect(document.activeElement).toBe(document.body)
    rerender({ linha: ['oxum'] })
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Produtos' }))
    expect(scrolled).toHaveBeenCalledTimes(1)
  })

  test('a navegação da própria coluna chega com o foco no body (Safari não foca botão no clique): nada se move', () => {
    vi.useFakeTimers()
    const { rerender } = desktop()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    act(() => vi.advanceTimersByTime(250))
    expect(router.push).toHaveBeenCalledWith('/categoria/velas?linha=ogum', { scroll: false })
    ;(document.activeElement as HTMLElement | null)?.blur()
    expect(document.activeElement).toBe(document.body)
    rerender({ linha: ['ogum'] }) // a nossa navegação chegou
    expect(document.activeElement).toBe(document.body)
    expect(scrolled).not.toHaveBeenCalled()
    // depois, um chip removido (navegação de fora) com o foco no body volta a levar aos resultados
    rerender({ linha: [] })
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Produtos' }))
    expect(scrolled).toHaveBeenCalledTimes(1)
  })

  test('"Limpar filtros" da coluna com o foco no body: nada se move', () => {
    vi.useFakeTimers()
    const { rerender } = desktop({ linha: ['ogum'] })
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }))
    act(() => vi.advanceTimersByTime(250))
    expect(router.push).toHaveBeenCalledWith('/categoria/velas', { scroll: false })
    ;(document.activeElement as HTMLElement | null)?.blur()
    rerender({})
    expect(document.activeElement).toBe(document.body)
    expect(scrolled).not.toHaveBeenCalled()
  })

  test('filtro mudou com o foco em outro controle: nada se move', () => {
    const { rerender } = desktop({ linha: ['ogum'] })
    const sort = document.createElement('button')
    document.body.append(sort)
    sort.focus()
    rerender({ linha: ['ogum'], ordem: 'menor-preco' })
    expect(document.activeElement).toBe(sort)
    expect(scrolled).not.toHaveBeenCalled()
    sort.remove()
  })
})

/**
 * Coluna e "Ordenar por" juntos (como na página, dentro do `CatalogNavigation`).
 * O `router.push` simulado nunca entrega props novas sozinho: é a resposta
 * lenta do servidor, até o `rerender`.
 */
describe('FiltersEnhancer + SortSelect: a ordem compõe com o filtro pendente', () => {
  const ui = (q: CatalogQuery) => (
    <CatalogNavigation current={catalogHref(PATH, q)}>
      <Results />
      <FiltersEnhancer result={resultFor(q)} query={q} path={PATH} />
      <SortSelect query={q} path={PATH} />
    </CatalogNavigation>
  )
  function together(query: Partial<CatalogQuery> = {}) {
    const view = render(ui({ ...QUERY, ...query }))
    return { rerender: (next: Partial<CatalogQuery>) => view.rerender(ui({ ...QUERY, ...next })) }
  }
  const chooseSort = (name: string) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Ordenar por' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('option', { name }))
  }
  const ogum = () => screen.getByRole('checkbox', { name: 'Ogum, 8 produtos' })

  test('marcar "Ogum" e escolher "Menor preço" antes dos 250 ms: um push só, com os dois; a espera cai', () => {
    vi.useFakeTimers()
    together()
    fireEvent.click(ogum())
    act(() => vi.advanceTimersByTime(100))
    chooseSort('Menor preço')
    // a ordem não espera; o filtro pendente vai junto
    expect(router.push).toHaveBeenCalledTimes(1)
    expect(router.push).toHaveBeenCalledWith('/categoria/velas?linha=ogum&ordem=menor-preco', {
      scroll: false,
    })
    act(() => vi.advanceTimersByTime(500))
    // o timer do filtro foi cancelado: nenhum push depois que perderia a ordem
    expect(router.push).toHaveBeenCalledTimes(1)
    // a caixa segue marcada enquanto a navegação não chega
    expect(ogum().getAttribute('aria-checked')).toBe('true')
  })

  test('push da coluna a caminho (sem resposta ainda): a ordem compõe com ele e volta à página 1', () => {
    vi.useFakeTimers()
    together({ pagina: 2 })
    fireEvent.click(ogum())
    act(() => vi.advanceTimersByTime(250))
    expect(router.push).toHaveBeenLastCalledWith('/categoria/velas?linha=ogum', { scroll: false })
    chooseSort('Maior preço')
    expect(router.push).toHaveBeenCalledTimes(2)
    expect(router.push).toHaveBeenLastCalledWith('/categoria/velas?linha=ogum&ordem=maior-preco', {
      scroll: false,
    })
  })

  test('a ordem chegou com outra mudança esperando: a caixa não pisca e o push seguinte leva a ordem', () => {
    vi.useFakeTimers()
    const { rerender } = together()
    fireEvent.click(ogum())
    chooseSort('Menor preço')
    expect(router.push).toHaveBeenLastCalledWith('/categoria/velas?linha=ogum&ordem=menor-preco', {
      scroll: false,
    })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Oxum, 1 produto' }))
    act(() => vi.advanceTimersByTime(100))
    rerender({ linha: ['ogum'], ordem: 'menor-preco' }) // a navegação da ordem chegou
    expect(
      screen.getByRole('checkbox', { name: 'Oxum, 1 produto' }).getAttribute('aria-checked'),
    ).toBe('true')
    act(() => vi.advanceTimersByTime(250))
    expect(router.push).toHaveBeenCalledTimes(2)
    expect(router.push).toHaveBeenLastCalledWith(
      '/categoria/velas?linha=ogum&linha=oxum&ordem=menor-preco',
      { scroll: false },
    )
  })

  test('o select mostra a ordem pedida enquanto a resposta não vem: voltar à anterior é uma mudança', () => {
    together()
    const trigger = screen.getByRole('combobox', { name: 'Ordenar por' })
    chooseSort('Menor preço')
    expect(router.push).toHaveBeenCalledTimes(1)
    // props ainda no endereço antigo ("Relevância"): o select já mostra o que foi pedido
    expect(trigger.textContent).toContain('Menor preço')
    // escolher "Relevância" de novo é uma mudança (senão o Radix não dispara e "Menor preço" chega)
    chooseSort('Relevância')
    expect(router.push).toHaveBeenCalledTimes(2)
    expect(router.push).toHaveBeenLastCalledWith('/categoria/velas', { scroll: false })
    expect(trigger.textContent).toContain('Relevância')
  })

  test('sem filtro pendente, a ordem navega como antes (página 1, filtros do endereço); o foco fica no select', () => {
    vi.useFakeTimers()
    const { rerender } = together({ linha: ['ogum'], pagina: 3 })
    const trigger = screen.getByRole('combobox', { name: 'Ordenar por' })
    chooseSort('Menor preço')
    expect(router.push).toHaveBeenCalledTimes(1)
    expect(router.push).toHaveBeenCalledWith('/categoria/velas?linha=ogum&ordem=menor-preco', {
      scroll: false,
    })
    trigger.focus()
    rerender({ linha: ['ogum'], ordem: 'menor-preco' })
    expect(document.activeElement).toBe(trigger)
    expect(scrolled).not.toHaveBeenCalled()
  })
})

/** Sem a coluna registrada: o select navega sozinho, partindo do `requested`. */
describe('SortSelect sem coluna, no CatalogNavigation', () => {
  const ui = (q: CatalogQuery) => (
    <CatalogNavigation current={catalogHref(PATH, q)}>
      <SortSelect query={q} path={PATH} />
    </CatalogNavigation>
  )
  const chooseSort = (name: string) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Ordenar por' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('option', { name }))
  }

  test('mostra a ordem pedida enquanto a resposta não vem; voltar à anterior navega', () => {
    const view = render(ui(QUERY))
    const trigger = screen.getByRole('combobox', { name: 'Ordenar por' })
    chooseSort('Menor preço')
    expect(router.push).toHaveBeenLastCalledWith('/categoria/velas?ordem=menor-preco', {
      scroll: false,
    })
    expect(trigger.textContent).toContain('Menor preço')
    chooseSort('Relevância')
    expect(router.push).toHaveBeenCalledTimes(2)
    expect(router.push).toHaveBeenLastCalledWith('/categoria/velas', { scroll: false })
    // a resposta chega (props novas): o endereço manda
    view.rerender(ui({ ...QUERY, ordem: 'maior-preco' }))
    expect(trigger.textContent).toContain('Maior preço')
  })
})

/**
 * Gaveta, coluna (montada também no celular, só escondida pelo CSS) e "Ordenar
 * por" juntos, no `CatalogNavigation`. A gaveta é modal, mas "Ver N produtos"
 * fecha na hora e a navegação demora: a ordem escolhida nesse meio tempo tem de
 * levar o filtro recém-aplicado (a coluna ainda vê o endereço antigo).
 */
describe('FiltersDrawer + FiltersEnhancer + SortSelect: a ordem leva o filtro da gaveta a caminho', () => {
  const ui = (q: CatalogQuery) => (
    <CatalogNavigation current={catalogHref(PATH, q)}>
      <Results />
      <FiltersEnhancer result={resultFor(q)} query={q} path={PATH} />
      <SortSelect query={q} path={PATH} />
      <FiltersDrawer
        query={q}
        path={PATH}
        items={ITEMS}
        lists={LISTS}
        ranges={RANGES}
        base={BASE}
      />
    </CatalogNavigation>
  )
  function all(query: Partial<CatalogQuery> = {}) {
    const view = render(ui({ ...QUERY, ...query }))
    return { rerender: (next: Partial<CatalogQuery>) => view.rerender(ui({ ...QUERY, ...next })) }
  }
  const chooseSort = (name: string) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Ordenar por' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('option', { name }))
  }
  /** O Radix devolve o foco ao fechar num `setTimeout`: espera ele passar. */
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

  /**
   * Aplica Ogum pela gaveta com a resposta demorando (até `land()`) e escolhe uma ordem.
   * Todo teste chama `land()`: uma transição assíncrona aberta entrelaçaria as dos
   * testes seguintes (estado global do React).
   */
  async function applyOgumThenSort(sort: string) {
    let land!: () => void
    router.push.mockImplementationOnce(() => new Promise<void>((resolve) => (land = resolve)))
    const view = all()
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }))
    const dialog = screen.getByRole('dialog', { name: 'Filtrar' })
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ver 8 produtos' }))
    expect(router.push).toHaveBeenLastCalledWith('/categoria/velas?linha=ogum', { scroll: false })
    await settle()
    chooseSort(sort)
    return { ...view, land: () => act(async () => land()) }
  }

  test('"Ver N produtos" a caminho e a ordem muda: o push da ordem leva o filtro da gaveta', async () => {
    const { land } = await applyOgumThenSort('Menor preço')
    await land()
    expect(router.push).toHaveBeenCalledTimes(2)
    expect(router.push).toHaveBeenLastCalledWith('/categoria/velas?linha=ogum&ordem=menor-preco', {
      scroll: false,
    })
  })

  test('a navegação da gaveta chega com o foco já no "Ordenar por": o foco fica lá', async () => {
    const { land, rerender } = await applyOgumThenSort('Menor preço')
    const trigger = screen.getByRole('combobox', { name: 'Ordenar por' })
    trigger.focus()
    await land()
    expect(document.activeElement).toBe(trigger)
    rerender({ linha: ['ogum'], ordem: 'menor-preco' })
    expect(document.activeElement).toBe(trigger)
    expect(scrolled).not.toHaveBeenCalled()
  })

  test('gaveta aberta sobre a ordem a caminho: a chegada dessa ordem não fecha a gaveta; uma mudança de fora fecha', async () => {
    let land!: () => void
    router.push.mockImplementationOnce(() => new Promise<void>((resolve) => (land = resolve)))
    const { rerender } = all()
    chooseSort('Menor preço')
    expect(router.push).toHaveBeenLastCalledWith('/categoria/velas?ordem=menor-preco', {
      scroll: false,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }))
    const dialog = screen.getByRole('dialog', { name: 'Filtrar' })
    const ogum = () => within(dialog).getByRole('checkbox', { name: 'Ogum, 8 produtos' })
    fireEvent.click(ogum())
    // a ordem chega enquanto o cliente marca: a gaveta e o rascunho ficam
    await act(async () => land())
    rerender({ ordem: 'menor-preco' })
    expect(screen.getByRole('dialog', { name: 'Filtrar' })).toBe(dialog)
    expect(ogum().getAttribute('aria-checked')).toBe('true')
    // mudança de fora de verdade (voltar/avançar): fecha e o rascunho cai
    rerender({ ordem: 'menor-preco', linha: ['oxum'] })
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar, 1 filtro ativo' }))
    const again = screen.getByRole('dialog', { name: 'Filtrar' })
    expect(
      within(again)
        .getByRole('checkbox', { name: 'Ogum, 8 produtos' })
        .getAttribute('aria-checked'),
    ).toBe('false')
    expect(
      within(again).getByRole('checkbox', { name: 'Oxum, 1 produto' }).getAttribute('aria-checked'),
    ).toBe('true')
  })

  test('depois que a navegação da gaveta chegou, a ordem segue o endereço (um chip tirou Ogum)', async () => {
    const { land, rerender } = await applyOgumThenSort('Menor preço')
    await land()
    rerender({ linha: ['ogum'], ordem: 'menor-preco' })
    rerender({ ordem: 'menor-preco' }) // chip "Ogum" removido (navegação de fora)
    chooseSort('Maior preço')
    expect(router.push).toHaveBeenLastCalledWith('/categoria/velas?ordem=maior-preco', {
      scroll: false,
    })
  })
})

/**
 * Uma fonte só para "o que foi pedido e ainda não chegou" (`requested`, no
 * `CatalogNavigation`): qualquer controle que navegue antes da resposta do
 * outro parte dela, em qualquer ordem. O push simulado só resolve em `land()`.
 * Pares fora da tabela: coluna ↔ gaveta não acontecem na tela (a coluna só
 * existe a partir de `lg` e o botão da gaveta só abaixo; seria preciso
 * redimensionar a janela com a resposta a caminho).
 */
describe('CatalogNavigation: duas ações antes da resposta, em qualquer ordem', () => {
  const ui = (q: CatalogQuery) => (
    <CatalogNavigation current={catalogHref(PATH, q)}>
      <Results />
      <FiltersEnhancer result={resultFor(q)} query={q} path={PATH} />
      <SortSelect query={q} path={PATH} />
      <FiltersDrawer
        query={q}
        path={PATH}
        items={ITEMS}
        lists={LISTS}
        ranges={RANGES}
        base={BASE}
      />
    </CatalogNavigation>
  )
  const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)))
  const chooseSort = (name: string) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Ordenar por' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('option', { name }))
  }

  type Action = () => Promise<void>
  /** "Ordenar por": navega na hora. */
  const sort: Action = async () => chooseSort('Menor preço')
  /** Coluna do computador: marca uma linha e espera os 250 ms (o push sai). */
  const columnCheck =
    (name: string): Action =>
    async () => {
      const aside = screen.getByRole('complementary', { name: 'Filtros de produtos' })
      fireEvent.click(within(aside).getByRole('checkbox', { name }))
      await wait(300)
    }
  const column = columnCheck('Ogum, 8 produtos')
  const columnOxum = columnCheck('Oxum, 1 produto')
  /** Gaveta do celular: marca Ogum, "Ver 8 produtos" (o push sai) e o Radix devolve o foco. */
  const drawer: Action = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }))
    const dialog = screen.getByRole('dialog', { name: 'Filtrar' })
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ver 8 produtos' }))
    await wait(20)
  }

  /** Nome, ações (sem resposta entre elas) e a consulta que o último push tem de levar. */
  const cases: [string, Action[], Partial<CatalogQuery>][] = [
    ['ordem, depois gaveta', [sort, drawer], { linha: ['ogum'], ordem: 'menor-preco' }],
    ['gaveta, depois ordem', [drawer, sort], { linha: ['ogum'], ordem: 'menor-preco' }],
    ['coluna, depois ordem', [column, sort], { linha: ['ogum'], ordem: 'menor-preco' }],
    ['ordem, depois coluna', [sort, column], { linha: ['ogum'], ordem: 'menor-preco' }],
    [
      'coluna, ordem e coluna de novo',
      [column, sort, columnOxum],
      { linha: ['ogum', 'oxum'], ordem: 'menor-preco' },
    ],
  ]

  /** Cada push só resolve em `landAll()`; também ao fim de cada teste (um que falhe não deixa transição aberta). */
  const lands: (() => void)[] = []
  const landAll = () => act(async () => lands.splice(0).forEach((land) => land()))
  afterEach(landAll)

  test.each(cases)(
    '%s: o último push leva todas as escolhas; chegada a navegação, a ação seguinte parte do endereço',
    async (_, actions, landed) => {
      router.push.mockImplementation(() => new Promise<void>((resolve) => void lands.push(resolve)))
      const view = render(ui(QUERY))
      for (const action of actions) await action()
      await wait(300) // nenhuma espera sobrou
      expect(router.push).toHaveBeenCalledTimes(actions.length)
      expect(router.push).toHaveBeenLastCalledWith(catalogHref(PATH, { ...QUERY, ...landed }), {
        scroll: false,
      })

      // a navegação chega: o pedido some e o endereço manda
      await landAll()
      view.rerender(ui({ ...QUERY, ...landed }))
      view.rerender(ui({ ...QUERY, ordem: 'menor-preco' })) // "Limpar tudo" (de fora) manteve a ordem
      chooseSort('Maior preço')
      expect(router.push).toHaveBeenCalledTimes(actions.length + 1)
      expect(router.push).toHaveBeenLastCalledWith('/categoria/velas?ordem=maior-preco', {
        scroll: false,
      })
    },
  )
})

// A gaveta do celular é modal (Sheet): com ela aberta, o "Ordenar por" não é alcançável, e
// "Ver N produtos" empurra na hora (sem espera). A composição com a navegação a caminho
// está nos describes acima.
describe('FiltersDrawer (celular)', () => {
  const drawer = (q: CatalogQuery) => (
    <>
      <Results />
      <FiltersDrawer
        query={q}
        path={PATH}
        items={ITEMS}
        lists={LISTS}
        ranges={RANGES}
        base={BASE}
      />
    </>
  )
  function mobile(query: Partial<CatalogQuery> = {}) {
    const view = render(drawer({ ...QUERY, ...query }))
    return {
      rerender: (next: Partial<CatalogQuery>) => view.rerender(drawer({ ...QUERY, ...next })),
    }
  }
  const open = (name = 'Filtrar') => {
    fireEvent.click(screen.getByRole('button', { name }))
    return screen.getByRole('dialog', { name: 'Filtrar' })
  }

  test('botão "Filtrar" só abaixo de lg (CSS); sem filtro, sem número', () => {
    mobile()
    const trigger = screen.getByRole('button', { name: 'Filtrar' })
    expect(trigger.className).toContain('lg:hidden')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })

  test('"Filtrar (2)": conta valores ativos, não grupos', () => {
    mobile({ linha: ['ogum', 'oxum'] })
    const trigger = screen.getByRole('button', { name: 'Filtrar, 2 filtros ativos' })
    expect(within(trigger).getByText('2').getAttribute('aria-hidden')).toBe('true')
    cleanup()
    mobile({ linha: ['ogum'], preco: 'ate-50', emEstoque: true })
    expect(screen.getByRole('button', { name: 'Filtrar, 3 filtros ativos' })).toBeTruthy()
    cleanup()
    mobile({ emEstoque: true })
    expect(screen.getByRole('button', { name: 'Filtrar, 1 filtro ativo' })).toBeTruthy()
  })

  test('marcar "Ogum" na gaveta não navega e muda para "Ver 8 produtos"', () => {
    mobile()
    const dialog = open()
    expect(within(dialog).getByRole('button', { name: 'Ver 9 produtos' })).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    expect(router.push).not.toHaveBeenCalled()
    expect(within(dialog).getByRole('button', { name: 'Ver 8 produtos' })).toBeTruthy()
    // as contagens da gaveta seguem o rascunho: com Ogum, só 7 em estoque
    expect(within(dialog).getByRole('checkbox', { name: 'Em estoque, 7 produtos' })).toBeTruthy()
  })

  test('título "Filtrar" da gaveta em texto claro sobre a faixa escura (SheetTitle é escuro por padrão)', () => {
    mobile()
    const dialog = open()
    const title = within(dialog).getByRole('heading', { name: 'Filtrar' })
    expect(title.className).toContain('text-texto-inverso')
  })

  test('a contagem nova é anunciada dentro da gaveta: um status (sr-only) que segue o rascunho', () => {
    mobile()
    const dialog = open()
    const statuses = within(dialog).getAllByRole('status')
    expect(statuses).toHaveLength(1)
    const status = statuses[0]!
    expect(status.textContent).toBe('9 produtos')
    expect(status.className.split(' ')).toContain('sr-only')
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    expect(within(dialog).getByRole('status')).toBe(status) // a mesma região: o leitor anuncia a mudança
    expect(status.textContent).toBe('8 produtos')
  })

  test('singular: "Ver 1 produto"', () => {
    mobile()
    const dialog = open()
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Oxum, 1 produto' }))
    expect(within(dialog).getByRole('button', { name: 'Ver 1 produto' })).toBeTruthy()
  })

  /** O Radix devolve o foco ao fechar num `setTimeout`: espera ele passar. */
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

  test('"Ver N produtos" aplica com um push, fecha e foca os resultados só quando a navegação chega', async () => {
    // push que demora: a transição fica pendente até `land()`
    let land!: () => void
    router.push.mockImplementationOnce(() => new Promise<void>((resolve) => (land = resolve)))
    mobile()
    const dialog = open()
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ver 8 produtos' }))
    expect(router.push).toHaveBeenCalledTimes(1)
    expect(router.push).toHaveBeenCalledWith('/categoria/velas?linha=ogum', { scroll: false })
    expect(screen.queryByRole('dialog')).toBeNull()
    await settle()
    const results = screen.getByRole('region', { name: 'Produtos' })
    expect(document.activeElement).not.toBe(results) // ainda navegando
    await act(async () => land())
    expect(document.activeElement).toBe(results)
  })

  test('rota muda por fora com a gaveta aberta (voltar/avançar): fecha e descarta o rascunho', () => {
    const { rerender } = mobile()
    const dialog = open()
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    rerender({ ordem: 'menor-preco' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(router.push).not.toHaveBeenCalled()
    const again = open()
    expect(
      within(again)
        .getByRole('checkbox', { name: 'Ogum, 8 produtos' })
        .getAttribute('aria-checked'),
    ).toBe('false')
  })

  test('Esc fecha sem aplicar, devolve o foco ao botão e descarta o rascunho', async () => {
    mobile()
    const dialog = open()
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(router.push).not.toHaveBeenCalled()
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Filtrar' })),
    )
    const again = open()
    const ogum = within(again).getByRole('checkbox', { name: 'Ogum, 8 produtos' })
    expect(ogum.getAttribute('aria-checked')).toBe('false')
  })

  test('"Fechar filtros" fecha sem aplicar', () => {
    mobile()
    const dialog = open()
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Ogum, 8 produtos' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar filtros' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(router.push).not.toHaveBeenCalled()
  })

  test('"Limpar filtros" na gaveta limpa só o rascunho', () => {
    mobile({ linha: ['ogum'] })
    const dialog = open('Filtrar, 1 filtro ativo')
    expect(within(dialog).getByRole('button', { name: 'Ver 8 produtos' })).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Limpar filtros' }))
    expect(router.push).not.toHaveBeenCalled()
    expect(within(dialog).getByRole('button', { name: 'Ver 9 produtos' })).toBeTruthy()
  })

  test('sem mudança, "Ver N produtos" só fecha', () => {
    mobile()
    const dialog = open()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ver 9 produtos' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(router.push).not.toHaveBeenCalled()
  })

  test('na página 2, marcar e desmarcar e "Ver N" não navega para a página 1', () => {
    mobile({ pagina: 2 })
    const dialog = open()
    const ogum = within(dialog).getByRole('checkbox', { name: 'Ogum, 8 produtos' })
    fireEvent.click(ogum)
    fireEvent.click(ogum)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ver 9 produtos' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(router.push).not.toHaveBeenCalled()
  })
})
