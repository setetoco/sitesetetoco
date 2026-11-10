import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { VariantPicker } from '@/components/product/VariantPicker.client'
import type { PageVariant, VariantGroup } from '@/lib/product/types'

/**
 * Etapa 8, tarefa 8: seletor de variação. Um grupo de rádio por tipo
 * (`radiogroup` + `role="radio"` + `aria-checked`, um ponto de Tab por grupo),
 * setas do teclado, opção esgotada visível e focável (texto "esgotada",
 * `aria-disabled`), combinação inexistente que não se escolhe, formulário GET
 * que funciona sem JavaScript e região `aria-live` educada.
 */

afterEach(cleanup)

const ACTION = '/produto/vela-de-7-dias'

const cor: VariantGroup = {
  typeId: 1,
  label: 'Cor',
  options: [
    { id: 1, label: 'Branca', slug: 'branca' },
    { id: 2, label: 'Vermelha', slug: 'vermelha' },
    { id: 3, label: 'Verde', slug: 'verde' },
  ],
}
const variant = (id: number, optionIds: number[], inventory = 5, cents: number | null = 2490) =>
  ({ id, optionIds, cents, inventory, sku: null }) satisfies PageVariant
const branca = variant(11, [1])
const vermelha = variant(12, [2], 3)
const verde = variant(13, [3], 0)
const oneGroup = { groups: [cor], variants: [branca, vermelha, verde] }

/** Dois tipos; "Vermelha + Grande" não existe. */
const tamanho: VariantGroup = {
  typeId: 2,
  label: 'Tamanho',
  options: [
    { id: 21, label: 'Pequena', slug: 'pequena' },
    { id: 22, label: 'Grande', slug: 'grande' },
  ],
}
const brancaPequena = variant(31, [1, 21])
const brancaGrande = variant(32, [1, 22])
const vermelhaPequena = variant(33, [2, 21])
const twoGroups = {
  groups: [{ ...cor, options: cor.options.slice(0, 2) }, tamanho],
  variants: [brancaPequena, brancaGrande, vermelhaPequena],
}

type Data = { groups: VariantGroup[]; variants: PageVariant[] }

/** Como a tarefa 9: o pai guarda a escolha e a devolve em `selected`. */
function Stateful({ data, initial, spy }: { data: Data; initial: PageVariant; spy: () => void }) {
  const [selected, setSelected] = useState(initial)
  return (
    <VariantPicker
      {...data}
      selected={selected}
      action={ACTION}
      onSelect={(next) => {
        spy()
        setSelected(next)
      }}
    />
  )
}

const renderPicker = (data: Data, selected: PageVariant) => {
  const onSelect = vi.fn()
  render(<VariantPicker {...data} selected={selected} action={ACTION} onSelect={onSelect} />)
  return onSelect
}

const radio = (name: RegExp) => screen.getByRole('radio', { name })

describe('VariantPicker: grupo de rádio', () => {
  test('um radiogroup por tipo, com o rótulo "Cor — Branca selecionada"', () => {
    renderPicker(twoGroups, brancaGrande)
    expect(screen.getAllByRole('radiogroup')).toHaveLength(2)
    expect(screen.getByRole('radiogroup', { name: 'Cor — Branca selecionada' })).toBeTruthy()
    expect(screen.getByRole('radiogroup', { name: 'Tamanho — Grande selecionada' })).toBeTruthy()
  })

  test('a opção atual tem aria-checked="true" e é o único ponto de Tab do grupo', () => {
    renderPicker(oneGroup, branca)
    const group = screen.getByRole('radiogroup', { name: /^Cor/ })
    const options = within(group).getAllByRole('radio')
    expect(options.map((o) => o.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false'])
    expect(options.map((o) => o.getAttribute('tabindex'))).toEqual(['0', '-1', '-1'])
  })

  test('a escolhida mostra o check (estado nunca só pela cor)', () => {
    renderPicker(oneGroup, branca)
    expect(radio(/Branca/).querySelector('svg')).toBeTruthy()
    expect(radio(/Vermelha/).querySelector('svg')).toBeNull()
  })
})

describe('VariantPicker: teclado', () => {
  test('→ move o foco e escolhe a próxima opção comprável', () => {
    const spy = vi.fn()
    render(<Stateful data={oneGroup} initial={branca} spy={spy} />)
    const start = radio(/Branca/)
    start.focus()
    fireEvent.keyDown(start, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(radio(/Vermelha/))
    expect(spy).toHaveBeenCalledOnce()
    expect(radio(/Vermelha/).getAttribute('aria-checked')).toBe('true')
    expect(radio(/Vermelha/).getAttribute('tabindex')).toBe('0')
    expect(radio(/Branca/).getAttribute('tabindex')).toBe('-1')
  })

  test('↓ faz o mesmo que →, e ← / ↑ voltam', () => {
    const spy = vi.fn()
    render(<Stateful data={oneGroup} initial={vermelha} spy={spy} />)
    fireEvent.keyDown(radio(/Vermelha/), { key: 'ArrowUp' })
    expect(document.activeElement).toBe(radio(/Branca/))
    expect(radio(/Branca/).getAttribute('aria-checked')).toBe('true')
    fireEvent.keyDown(radio(/Branca/), { key: 'ArrowDown' })
    expect(document.activeElement).toBe(radio(/Vermelha/))
    expect(radio(/Vermelha/).getAttribute('aria-checked')).toBe('true')
    fireEvent.keyDown(radio(/Vermelha/), { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(radio(/Branca/))
    expect(spy).toHaveBeenCalledTimes(3)
  })

  test('a seta chega na esgotada (foco) sem trocar a escolha, e dá a volta no fim', () => {
    const onSelect = renderPicker(oneGroup, vermelha)
    fireEvent.keyDown(radio(/Vermelha/), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(radio(/Verde/))
    expect(onSelect).not.toHaveBeenCalled()
    fireEvent.keyDown(radio(/Verde/), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(radio(/Branca/))
    expect(onSelect).toHaveBeenCalledWith(branca)
  })

  test('← na primeira vai para a última', () => {
    renderPicker(oneGroup, branca)
    fireEvent.keyDown(radio(/Branca/), { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(radio(/Verde/))
  })
})

describe('VariantPicker: esgotada e inexistente', () => {
  test('esgotada mostra "esgotada", tem aria-disabled, segue focável e não escolhe', () => {
    const onSelect = renderPicker(oneGroup, branca)
    const soldOut = radio(/Verde/)
    expect(soldOut.textContent).toContain('esgotada')
    expect(soldOut.getAttribute('aria-disabled')).toBe('true')
    soldOut.focus()
    expect(document.activeElement).toBe(soldOut)
    fireEvent.click(soldOut)
    fireEvent.keyDown(soldOut, { key: ' ' })
    expect(onSelect).not.toHaveBeenCalled()
    expect(radio(/Vermelha/).getAttribute('aria-disabled')).toBeNull()
  })

  test('combinação que não existe não pode ser escolhida', () => {
    const onSelect = renderPicker(twoGroups, brancaGrande)
    const missing = radio(/Vermelha/)
    expect(missing.getAttribute('aria-disabled')).toBe('true')
    expect(missing.textContent).toContain('esgotada')
    fireEvent.click(missing)
    expect(onSelect).not.toHaveBeenCalled()
  })

  test('com dois tipos, a opção escolhe a variação formada com a escolha do outro grupo', () => {
    const onSelect = renderPicker(twoGroups, brancaPequena)
    fireEvent.click(radio(/Vermelha/))
    expect(onSelect).toHaveBeenCalledWith(vermelhaPequena)
    fireEvent.click(radio(/Grande/))
    expect(onSelect).toHaveBeenLastCalledWith(brancaGrande)
  })

  test('clicar na opção já escolhida não chama onSelect', () => {
    const onSelect = renderPicker(oneGroup, branca)
    fireEvent.click(radio(/Branca/))
    expect(onSelect).not.toHaveBeenCalled()
  })
})

describe('VariantPicker: sem JavaScript', () => {
  const html = renderToString(
    <VariantPicker {...twoGroups} selected={brancaPequena} action={ACTION} onSelect={() => {}} />,
  )
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const form = doc.querySelector('form')

  test('formulário GET para a página do produto', () => {
    expect(form?.getAttribute('method')).toBe('get')
    expect(form?.getAttribute('action')).toBe(ACTION)
  })

  test('cada opção escolhível é um rádio nativo "variacao" com o valor da variação formada', () => {
    const inputs = [...doc.querySelectorAll<HTMLInputElement>('input[name="variacao"]')]
    expect(inputs.every((input) => input.type === 'radio')).toBe(true)
    expect(inputs.map((input) => input.value)).toEqual([
      'branca_pequena',
      'vermelha_pequena',
      'branca_pequena',
      'branca_grande',
    ])
    expect(inputs.filter((input) => input.hasAttribute('checked')).map((i) => i.value)).toEqual([
      'branca_pequena',
      'branca_pequena',
    ])
  })

  test('esgotada não tem rádio nativo (não se escolhe), mas aparece com "esgotada"', () => {
    const soldOutHtml = renderToString(
      <VariantPicker {...oneGroup} selected={branca} action={ACTION} onSelect={() => {}} />,
    )
    const soldOutDoc = new DOMParser().parseFromString(soldOutHtml, 'text/html')
    const values = [...soldOutDoc.querySelectorAll<HTMLInputElement>('input[name="variacao"]')]
    expect(values.map((input) => input.value)).toEqual(['branca', 'vermelha'])
    expect(soldOutDoc.body.textContent).toContain('esgotada')
  })

  test('sem JS os rádios são os nativos (sem role="radio" duplicado)', () => {
    expect(doc.querySelectorAll('[role="radio"]')).toHaveLength(0)
    expect(doc.querySelectorAll('[role="radiogroup"]')).toHaveLength(2)
  })

  test('o botão "Escolher" fica dentro de <noscript>', () => {
    const noscript = form?.querySelector('noscript')
    expect(noscript?.innerHTML).toMatch(/<button[^>]*type="submit"[^>]*>Escolher<\/button>/)
  })

  test('com JavaScript o formulário não envia (a troca é pelo onSelect)', () => {
    renderPicker(oneGroup, branca)
    const clientForm = document.querySelector('form')
    expect(clientForm?.querySelector('input[name="variacao"]')).toBeNull()
    const submit = new Event('submit', { bubbles: true, cancelable: true })
    clientForm?.dispatchEvent(submit)
    expect(submit.defaultPrevented).toBe(true)
  })
})

describe('VariantPicker: região aria-live', () => {
  const live = () => document.querySelector('[aria-live="polite"]')

  test('existe desde o 1º render, vazia', () => {
    renderPicker(oneGroup, branca)
    expect(live()).toBeTruthy()
    expect(live()?.textContent).toBe('')
  })

  test('ao escolher, diz "Vermelha: R$ 24,90, disponível"', () => {
    renderPicker(oneGroup, branca)
    act(() => fireEvent.click(radio(/Vermelha/)))
    expect(live()?.textContent?.replace(/\s/g, ' ')).toBe('Vermelha: R$ 24,90, disponível')
  })

  test('ao tentar a esgotada, diz "Verde: esgotada"', () => {
    renderPicker(oneGroup, branca)
    act(() => fireEvent.click(radio(/Verde/)))
    expect(live()?.textContent).toBe('Verde: esgotada')
  })
})
