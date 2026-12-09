import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { useState } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { VariantPicker } from '@/components/product/VariantPicker.client'
import type { PageVariant, VariantGroup } from '@/lib/product/types'

/**
 * Etapa 8, tarefa 8: seletor de variação. Um grupo de rádio por tipo
 * (`radiogroup` + `role="radio"` + `aria-checked`, um ponto de Tab por grupo),
 * setas do teclado, opção sem estoque visível e focável (texto "sem estoque",
 * `aria-disabled`), opção que nenhuma variação usa ("indisponível") que não se
 * escolhe, opção que leva a uma variação cadastrada mesmo quando a combinação
 * com a escolha atual não existe (troca o outro grupo e anuncia), o mesmo HTML no servidor e no cliente (sem salto na hidratação), formulário
 * GET dentro de `<noscript>` (uma lista nativa das combinações que existem,
 * pintada pelo `:checked`) e região `aria-live` educada.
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
  ({
    id,
    optionIds,
    cents,
    inventory,
    sku: null,
    weightGrams: null,
    dimensionsCm: null,
  }) satisfies PageVariant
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

/** Só Branca/Pequena e Vermelha/Grande: toda opção troca também o outro grupo. */
const vermelhaGrande = variant(34, [2, 22], 5, 2990)
const sparse = { groups: twoGroups.groups, variants: [brancaPequena, vermelhaGrande] }

/** Aberta por link na Branca/Pequena sem estoque; a Branca/Grande está à venda. */
const brancaPequenaSoldOut = variant(31, [1, 21], 0)
const soldOutByLink = { groups: twoGroups.groups, variants: [brancaPequenaSoldOut, brancaGrande] }

/** "Verde" sobrou no grupo, mas nenhuma variação que a página mostra a usa. */
const unusedOption = { groups: [cor], variants: [branca, vermelha] }

type Data = { groups: VariantGroup[]; variants: PageVariant[] }

/** Como a tarefa 9: o pai guarda a escolha e a devolve em `selected`. */
function Stateful({
  data,
  initial,
  spy,
}: {
  data: Data
  initial: PageVariant
  spy: (next: PageVariant) => void
}) {
  const [selected, setSelected] = useState(initial)
  return (
    <VariantPicker
      {...data}
      selected={selected}
      action={ACTION}
      onSelect={(next) => {
        spy(next)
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
    // pela seta: troca a entrada do histórico, sem empilhar uma por tecla
    expect(onSelect).toHaveBeenCalledWith(branca, { replace: true })
  })

  test('← na primeira vai para a última', () => {
    renderPicker(oneGroup, branca)
    fireEvent.keyDown(radio(/Branca/), { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(radio(/Verde/))
  })

  test('a seta chega e escolhe a opção cuja combinação com a escolha atual não existe', () => {
    const spy = vi.fn()
    render(<Stateful data={sparse} initial={brancaPequena} spy={spy} />)
    const start = radio(/Branca/)
    start.focus()
    fireEvent.keyDown(start, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(radio(/Vermelha/))
    expect(spy).toHaveBeenCalledExactlyOnceWith(vermelhaGrande)
    expect(radio(/Vermelha/).getAttribute('aria-checked')).toBe('true')
    expect(radio(/Grande/).getAttribute('aria-checked')).toBe('true')
    expect(radio(/Grande/).getAttribute('tabindex')).toBe('0')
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

  test('opção que nenhuma variação usa diz "indisponível" (não "sem estoque") e não pode ser escolhida', () => {
    const onSelect = renderPicker(unusedOption, branca)
    const missing = radio(/Verde/)
    expect(missing.getAttribute('aria-disabled')).toBe('true')
    expect(missing.textContent).toContain('indisponível')
    expect(missing.textContent).not.toContain('sem estoque')
    fireEvent.click(missing)
    expect(onSelect).not.toHaveBeenCalled()
  })

  test('combinação com a escolha atual não existe: a opção segue livre e leva à variação cadastrada', () => {
    const onSelect = renderPicker(sparse, brancaPequena)
    for (const option of [radio(/Vermelha/), radio(/Grande/)]) {
      expect(option.getAttribute('aria-disabled')).toBeNull()
      expect(option.textContent).not.toContain('indisponível')
      expect(option.textContent).not.toContain('sem estoque')
      expect(option.className).not.toContain('border-dashed')
    }
    fireEvent.click(radio(/Vermelha/))
    expect(onSelect).toHaveBeenLastCalledWith(vermelhaGrande)
    fireEvent.click(radio(/Grande/))
    expect(onSelect).toHaveBeenLastCalledWith(vermelhaGrande)
    expect(onSelect).toHaveBeenCalledTimes(2)
  })

  test('combinação com a escolha atual sem estoque, outra com a opção à venda: leva à que está à venda', () => {
    const data = {
      groups: twoGroups.groups,
      variants: [brancaPequena, variant(32, [1, 22], 0), variant(33, [2, 21], 0), vermelhaGrande],
    }
    const onSelect = renderPicker(data, brancaPequena)
    expect(radio(/Vermelha/).getAttribute('aria-disabled')).toBeNull()
    expect(radio(/Grande/).textContent).not.toContain('sem estoque')
    fireEvent.click(radio(/Grande/))
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(vermelhaGrande)
  })

  test('opção só em variações sem estoque diz "sem estoque", mesmo sem a combinação com a escolha atual', () => {
    const data = { groups: twoGroups.groups, variants: [brancaPequena, variant(34, [2, 22], 0)] }
    const onSelect = renderPicker(data, brancaPequena)
    const soldOut = radio(/Vermelha/)
    expect(soldOut.getAttribute('aria-disabled')).toBe('true')
    expect(soldOut.textContent).toContain('sem estoque')
    fireEvent.click(soldOut)
    expect(onSelect).not.toHaveBeenCalled()
  })

  test('com dois tipos, a opção escolhe a variação formada com a escolha do outro grupo', () => {
    const onSelect = renderPicker(twoGroups, brancaPequena)
    fireEvent.click(radio(/Vermelha/))
    expect(onSelect).toHaveBeenCalledWith(vermelhaPequena)
    fireEvent.click(radio(/Grande/))
    expect(onSelect).toHaveBeenLastCalledWith(brancaGrande)
  })

  test('clicar na opção já escolhida de uma variação à venda não chama onSelect nem anuncia', () => {
    const onSelect = renderPicker(oneGroup, branca)
    fireEvent.click(radio(/Branca/))
    expect(onSelect).not.toHaveBeenCalled()
    cleanup()
    const onSelectTwo = renderPicker(twoGroups, brancaPequena)
    fireEvent.click(radio(/Branca/))
    fireEvent.click(radio(/Pequena/))
    expect(onSelectTwo).not.toHaveBeenCalled()
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe('')
  })

  test('variação sem estoque aberta por link: a opção marcada que tem outra à venda leva a ela', () => {
    const onSelect = renderPicker(soldOutByLink, brancaPequenaSoldOut)
    const checked = radio(/Branca/)
    expect(checked.getAttribute('aria-checked')).toBe('true')
    expect(checked.getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(checked)
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(brancaGrande)
  })

  test('variação sem estoque aberta por link: a opção marcada sem nenhuma à venda não escolhe nada', () => {
    const onSelect = renderPicker(soldOutByLink, brancaPequenaSoldOut)
    const checked = radio(/Pequena/)
    expect(checked.getAttribute('aria-checked')).toBe('true')
    expect(checked.getAttribute('aria-disabled')).toBe('true')
    expect(checked.textContent).toContain('sem estoque')
    fireEvent.click(checked)
    expect(onSelect).not.toHaveBeenCalled()
  })
})

/** HTML sem os ids do `useId` (mudam entre servidor e cliente) nem os `<!-- -->` entre textos do servidor. */
const withoutIds = (html: string) =>
  html.replace(/ (?:id|aria-labelledby)="[^"]*"/g, '').replace(/<!-- -->/g, '')

describe('VariantPicker: servidor e cliente com o mesmo HTML (sem troca de modo)', () => {
  test('o servidor já manda os grupos ARIA, iguais aos do cliente (sem salto na hidratação)', () => {
    const html = renderToString(
      <VariantPicker {...twoGroups} selected={brancaPequena} action={ACTION} onSelect={() => {}} />,
    )
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const serverGroups = [...doc.querySelectorAll('[role="radiogroup"]')]
    expect(serverGroups).toHaveLength(2)
    expect(doc.querySelectorAll('[role="radio"]')).toHaveLength(4)
    expect(doc.body.textContent).toContain('Cor: Branca')
    expect(doc.body.textContent).toContain('Tamanho: Pequena')
    expect(doc.querySelector('[aria-live="polite"]')).toBeTruthy()

    const { container } = render(
      <VariantPicker {...twoGroups} selected={brancaPequena} action={ACTION} onSelect={() => {}} />,
    )
    const clientGroups = [...container.querySelectorAll('[role="radiogroup"]')]
    expect(serverGroups.map((g) => withoutIds(g.outerHTML))).toEqual(
      clientGroups.map((g) => withoutIds(g.outerHTML)),
    )
    expect(withoutIds(serverGroups[0]!.parentElement!.outerHTML)).toBe(
      withoutIds(clientGroups[0]!.parentElement!.outerHTML),
    )
  })

  test('não há troca de modo na hidratação (sem useSyncExternalStore nem useEffect)', () => {
    const source = readFileSync('src/components/product/VariantPicker.client.tsx', 'utf8')
    expect(source).not.toMatch(/useSyncExternalStore|useEffect|useLayoutEffect/)
  })
})

describe('VariantPicker: sem JavaScript (formulário dentro de <noscript>)', () => {
  const html = renderToString(
    <VariantPicker {...twoGroups} selected={brancaPequena} action={ACTION} onSelect={() => {}} />,
  )
  // o DOMParser não executa script: o conteúdo do <noscript> vira DOM de verdade
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const noscript = doc.querySelector('noscript')
  const form = noscript?.querySelector('form')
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

  test('o formulário GET para a página do produto fica dentro de <noscript>', () => {
    expect(noscript).toBeTruthy()
    expect(form?.getAttribute('method')).toBe('get')
    expect(form?.getAttribute('action')).toBe(ACTION)
    expect(doc.querySelectorAll('form')).toHaveLength(1)
  })

  test('com dois tipos, UMA lista de rádios "variacao": as combinações que existem, "Branca · Pequena"', () => {
    expect(inputs.every((input) => input.type === 'radio' && input.closest('noscript'))).toBe(true)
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

  /** Valores e rótulos da lista sem JavaScript, na ordem em que aparecem. */
  const listOf = (data: Data, selected: PageVariant) => {
    const parsed = new DOMParser().parseFromString(
      renderToString(
        <VariantPicker {...data} selected={selected} action={ACTION} onSelect={() => {}} />,
      ),
      'text/html',
    )
    return [...parsed.querySelectorAll<HTMLInputElement>('input[name="variacao"]')].map((input) => [
      input.value,
      input.closest('label')?.textContent,
    ])
  }

  test('a lista segue a ordem das opções de cada grupo (o 1º grupo pesa mais), não a do cadastro das variações', () => {
    const scrambled = {
      groups: twoGroups.groups,
      variants: [vermelhaGrande, vermelhaPequena, brancaGrande, brancaPequena],
    }
    expect(listOf(scrambled, brancaPequena)).toEqual([
      ['branca_pequena', 'Branca · Pequena'],
      ['branca_grande', 'Branca · Grande'],
      ['vermelha_pequena', 'Vermelha · Pequena'],
      ['vermelha_grande', 'Vermelha · Grande'],
    ])
  })

  test('combinação sem variação cadastrada fica fora da lista', () => {
    expect(listOf(sparse, brancaPequena)).toEqual([
      ['branca_pequena', 'Branca · Pequena'],
      ['vermelha_grande', 'Vermelha · Grande'],
    ])
  })

  test('variação que a página não pode mostrar (opção apagada ou faltando um grupo) fica fora da lista', () => {
    const deletedOption = variant(41, [2, 99])
    const missingGroup = variant(42, [2])
    const data = {
      groups: twoGroups.groups,
      variants: [deletedOption, missingGroup, brancaPequena],
    }
    expect(listOf(data, brancaPequena)).toEqual([['branca_pequena', 'Branca · Pequena']])
  })

  test('duas variações com a mesma combinação: uma linha só, a da primeira do cadastro', () => {
    const duplicate = variant(43, [1, 21], 0)
    const data = { groups: twoGroups.groups, variants: [brancaPequena, duplicate, brancaGrande] }
    const parsed = new DOMParser().parseFromString(
      renderToString(
        <VariantPicker {...data} selected={brancaGrande} action={ACTION} onSelect={() => {}} />,
      ),
      'text/html',
    )
    const first = parsed.querySelector<HTMLInputElement>('input[value="branca_pequena"]')
    expect(listOf(data, brancaGrande).map(([value]) => value)).toEqual([
      'branca_pequena',
      'branca_grande',
    ])
    // a primeira (com estoque) é a que vale: o rádio não nasce desabilitado
    expect(first?.hasAttribute('disabled')).toBe(false)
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

  test('o visual da marcada vem do :checked nativo, pelo grupo nomeado da opção', () => {
    // mesmas classes em todas (quem pinta é o has-[:checked]), check sempre no DOM
    expect(new Set(labels.map((label) => label.className)).size).toBe(1)
    expect(labels[0]?.className).toMatch(/has-\[:checked\]:/)
    expect(labels[0]?.className).toMatch(/has-\[:disabled\]:/)
    expect(labels[0]?.className).toMatch(/(^|\s)group\/opcao(\s|$)/)
    for (const label of labels) {
      expect(label.querySelector('svg.lucide-check')?.getAttribute('class')).toMatch(
        /group-has-\[:checked\]\/opcao:/,
      )
    }
  })

  test('sem JS só o formulário do <noscript> aparece: os grupos ARIA levam noscript:hidden', () => {
    const hiddenWithoutScript = '[class~="noscript:hidden"]'
    const wrapper = doc.querySelector('[role="radiogroup"]')?.closest(hiddenWithoutScript)
    expect(wrapper).toBeTruthy()
    expect(wrapper?.querySelectorAll('[role="radiogroup"]')).toHaveLength(2)
    expect(form?.closest(hiddenWithoutScript)).toBeNull()
    expect(form?.querySelector(hiddenWithoutScript)).toBeNull()
    // a região aria-live fica fora do que some sem JS
    expect(doc.querySelector('[aria-live="polite"]')?.closest(hiddenWithoutScript)).toBeNull()
  })

  test('o botão "Escolher" é o envio do formulário do <noscript>', () => {
    const button = form?.querySelector('button[type="submit"]')
    expect(button?.textContent).toBe('Escolher')
  })

  test('com JavaScript o cliente não monta o conteúdo do <noscript> (nem rádio nativo nem formulário)', () => {
    renderPicker(oneGroup, branca)
    expect(document.querySelector('noscript')).toBeTruthy()
    expect(document.querySelector('input[name="variacao"]')).toBeNull()
    expect(document.querySelector('form')).toBeNull()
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

  test('ao tentar a opção que nenhuma variação usa, diz "Verde: indisponível"', () => {
    renderPicker(unusedOption, branca)
    act(() => fireEvent.click(radio(/Verde/)))
    expect(live()?.textContent).toBe('Verde: indisponível')
  })

  test('a opção marcada de uma variação sem estoque avisa para onde foi: "…; Tamanho mudou para Grande"', () => {
    renderPicker(soldOutByLink, brancaPequenaSoldOut)
    act(() => fireEvent.click(radio(/Branca/)))
    expect(live()?.textContent?.replace(/\s/g, ' ')).toBe(
      'Branca: R$ 24,90, disponível; Tamanho mudou para Grande',
    )
  })

  test('a opção marcada sem nenhuma à venda segue dizendo "Pequena: sem estoque"', () => {
    renderPicker(soldOutByLink, brancaPequenaSoldOut)
    act(() => fireEvent.click(radio(/Pequena/)))
    expect(live()?.textContent).toBe('Pequena: sem estoque')
  })

  test('a escolha que troca o outro grupo avisa: "…; Tamanho mudou para Grande"', () => {
    renderPicker(sparse, brancaPequena)
    act(() => fireEvent.click(radio(/Vermelha/)))
    expect(live()?.textContent?.replace(/\s/g, ' ')).toBe(
      'Vermelha: R$ 29,90, disponível; Tamanho mudou para Grande',
    )
  })

  test('o aviso segue a ordem dos grupos e só cita o grupo que mudou', () => {
    renderPicker(sparse, brancaPequena)
    act(() => fireEvent.click(radio(/Grande/)))
    expect(live()?.textContent?.replace(/\s/g, ' ')).toBe(
      'Grande: R$ 29,90, disponível; Cor mudou para Vermelha',
    )
    cleanup()
    // a combinação exata existe: nenhum outro grupo muda, nada a mais no aviso
    renderPicker(twoGroups, brancaPequena)
    act(() => fireEvent.click(radio(/Vermelha/)))
    expect(live()?.textContent?.replace(/\s/g, ' ')).toBe('Vermelha: R$ 24,90, disponível')
  })
})
