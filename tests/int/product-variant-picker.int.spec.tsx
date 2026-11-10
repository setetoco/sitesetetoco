import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { VariantPicker } from '@/components/product/VariantPicker.client'
import type { PageVariant, VariantGroup } from '@/lib/product/types'

/**
 * Etapa 8, tarefa 8: seletor de variação. Um grupo de rádio por tipo
 * (`radiogroup` + `role="radio"` + `aria-checked`, um ponto de Tab por grupo),
 * setas do teclado, opção sem estoque visível e focável (texto "sem estoque",
 * `aria-disabled`), combinação inexistente ("indisponível") que não se escolhe,
 * formulário GET que funciona sem JavaScript (uma lista nativa das combinações
 * que existem, pintada pelo `:checked`) e região `aria-live` educada.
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
  test('um radiogroup por tipo, com o rótulo "Cor: Branca" (sem gênero fixo)', () => {
    renderPicker(twoGroups, brancaGrande)
    expect(screen.getAllByRole('radiogroup')).toHaveLength(2)
    expect(screen.getByRole('radiogroup', { name: 'Cor: Branca' })).toBeTruthy()
    expect(screen.getByRole('radiogroup', { name: 'Tamanho: Grande' })).toBeTruthy()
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

describe('VariantPicker: sem estoque e inexistente', () => {
  test('sem estoque mostra "sem estoque", tem aria-disabled, segue focável e não escolhe', () => {
    const onSelect = renderPicker(oneGroup, branca)
    const soldOut = radio(/Verde/)
    expect(soldOut.textContent).toContain('sem estoque')
    expect(soldOut.getAttribute('aria-disabled')).toBe('true')
    soldOut.focus()
    expect(document.activeElement).toBe(soldOut)
    fireEvent.click(soldOut)
    fireEvent.keyDown(soldOut, { key: ' ' })
    expect(onSelect).not.toHaveBeenCalled()
    expect(radio(/Vermelha/).getAttribute('aria-disabled')).toBeNull()
  })

  test('combinação que não existe diz "indisponível" (não "sem estoque") e não pode ser escolhida', () => {
    const onSelect = renderPicker(twoGroups, brancaGrande)
    const missing = radio(/Vermelha/)
    expect(missing.getAttribute('aria-disabled')).toBe('true')
    expect(missing.textContent).toContain('indisponível')
    expect(missing.textContent).not.toContain('sem estoque')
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
  const inputs = [...doc.querySelectorAll<HTMLInputElement>('input[name="variacao"]')]
  const labels = [...doc.querySelectorAll('label')]

  const oneGroupDoc = new DOMParser().parseFromString(
    renderToString(
      <VariantPicker {...oneGroup} selected={branca} action={ACTION} onSelect={() => {}} />,
    ),
    'text/html',
  )
  const oneGroupInputs = [
    ...oneGroupDoc.querySelectorAll<HTMLInputElement>('input[name="variacao"]'),
  ]

  test('formulário GET para a página do produto', () => {
    expect(form?.getAttribute('method')).toBe('get')
    expect(form?.getAttribute('action')).toBe(ACTION)
  })

  test('com dois tipos, UMA lista de rádios "variacao": as combinações que existem, "Branca · Pequena"', () => {
    expect(inputs.every((input) => input.type === 'radio')).toBe(true)
    expect(inputs.map((input) => input.value)).toEqual([
      'branca_pequena',
      'branca_grande',
      'vermelha_pequena',
    ])
    expect(labels.map((label) => label.textContent)).toEqual([
      'Branca · Pequena',
      'Branca · Grande',
      'Vermelha · Pequena',
    ])
    expect(doc.querySelectorAll('fieldset')).toHaveLength(1)
    expect(doc.querySelector('legend')?.textContent).toBe('Cor e Tamanho')
  })

  test('só a variação atual nasce marcada (um rádio marcado por nome)', () => {
    expect(inputs.filter((input) => input.hasAttribute('checked')).map((i) => i.value)).toEqual([
      'branca_pequena',
    ])
  })

  test('com um tipo, uma lista de opções; a sem estoque é rádio desabilitado com "sem estoque"', () => {
    expect(oneGroupInputs.map((input) => input.value)).toEqual(['branca', 'vermelha', 'verde'])
    expect(oneGroupInputs.map((input) => input.hasAttribute('disabled'))).toEqual([
      false,
      false,
      true,
    ])
    const verde = oneGroupInputs[2]?.closest('label')
    expect(verde?.textContent).toContain('sem estoque')
    expect(oneGroupDoc.querySelector('legend')?.textContent).toBe('Cor')
  })

  test('o visual da marcada vem do :checked nativo, não do estado do servidor', () => {
    // mesmas classes em todas (quem pinta é o has-[:checked]), check sempre no DOM
    expect(new Set(labels.map((label) => label.className)).size).toBe(1)
    expect(labels[0]?.className).toMatch(/has-\[:checked\]:/)
    expect(labels[0]?.className).toMatch(/has-\[:disabled\]:/)
    for (const label of labels) {
      expect(label.querySelector('svg.lucide-check')).not.toBeNull()
    }
    expect(labels[0]?.querySelector('svg')?.getAttribute('class')).toMatch(
      /group-has-\[:checked\]:/,
    )
  })

  test('sem JS os rádios são os nativos (sem role="radio" nem radiogroup duplicados)', () => {
    expect(doc.querySelectorAll('[role="radio"]')).toHaveLength(0)
    expect(doc.querySelectorAll('[role="radiogroup"]')).toHaveLength(0)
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

  test('ao tentar a sem estoque, diz "Verde: sem estoque"', () => {
    renderPicker(oneGroup, branca)
    act(() => fireEvent.click(radio(/Verde/)))
    expect(live()?.textContent).toBe('Verde: sem estoque')
  })

  test('ao tentar a combinação inexistente, diz "Vermelha: indisponível"', () => {
    renderPicker(twoGroups, brancaGrande)
    act(() => fireEvent.click(radio(/Vermelha/)))
    expect(live()?.textContent).toBe('Vermelha: indisponível')
  })
})
