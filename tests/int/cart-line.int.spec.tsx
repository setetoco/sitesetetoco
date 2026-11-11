import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { CartLine } from '@/components/Cart/CartLine'
import type { useCartActions } from '@/components/Cart/useCartActions'
import type { CartLineData } from '@/lib/cart/lines'

/**
 * Etapa 9, tarefa 7: uma linha do carrinho, a mesma na página `/carrinho` e no
 * mini-carrinho (`compact`). As ações vêm de quem monta a lista (`useCartActions`
 * fica no nível da lista); aqui são falsas, e cada teste diz o que elas devolvem.
 */
type Actions = ReturnType<typeof useCartActions>

function fakeActions(overrides: Partial<Actions> = {}): Actions {
  return {
    add: vi.fn(async () => true),
    increment: vi.fn(async () => true),
    decrement: vi.fn(async () => true),
    remove: vi.fn(async () => true),
    pending: false,
    stock: undefined,
    ...overrides,
  }
}

const vela: CartLineData = {
  id: 'linha-1',
  status: 'ok',
  productId: 7,
  variantId: 21,
  title: 'Vela de 7 dias',
  category: 'Velas',
  variantLabel: 'Cor: Branca · Tamanho: Grande',
  href: '/produto/vela-de-7-dias?variacao=branca-grande',
  photo: null,
  unitCents: 2490,
  quantity: 2,
  max: 5,
  itemStock: 5,
  lineCents: 4980,
}

const line = (overrides: Partial<CartLineData> = {}): CartLineData => ({ ...vela, ...overrides })

function renderLine(
  data: CartLineData,
  {
    actions = fakeActions(),
    onRemoved = vi.fn(),
    index = 0,
    compact,
  }: {
    actions?: Actions
    onRemoved?: (line: CartLineData, index: number) => void
    index?: number
    compact?: boolean
  } = {},
) {
  const view = render(
    <ul>
      <CartLine
        line={data}
        index={index}
        actions={actions}
        onRemoved={onRemoved}
        compact={compact}
      />
    </ul>,
  )
  const rerender = (next: CartLineData, nextActions: Actions = actions) =>
    view.rerender(
      <ul>
        <CartLine
          line={next}
          index={index}
          actions={nextActions}
          onRemoved={onRemoved}
          compact={compact}
        />
      </ul>,
    )
  return { actions, onRemoved, rerender }
}

const minus = () => screen.getByRole('button', { name: 'Diminuir quantidade' })
const plus = () => screen.getByRole('button', { name: 'Aumentar quantidade' })
const removeButton = () => screen.getByRole('button', { name: /^Remover/ })
/** Algum elemento mostra exatamente este texto (espaço do `Intl` normalizado). */
const text = (value: string) =>
  screen.queryAllByText((_, element) => element?.textContent?.replace(/\s/g, ' ') === value)
    .length > 0

afterEach(cleanup)

describe('CartLine — linha à venda', () => {
  test('categoria, nome com link para a variação e a linha da variação', () => {
    renderLine(vela)
    expect(screen.getByText('Velas')).toBeTruthy()
    const name = screen.getByRole('link', { name: 'Vela de 7 dias' })
    expect(name.getAttribute('href')).toBe('/produto/vela-de-7-dias?variacao=branca-grande')
    expect(screen.getByText('Cor: Branca · Tamanho: Grande')).toBeTruthy()
  })

  test('preço da linha e, com mais de 1, "2 × R$ 24,90"', () => {
    renderLine(vela)
    expect(text('R$ 49,80')).toBeTruthy()
    expect(text('2 × R$ 24,90')).toBeTruthy()
  })

  test('com 1 unidade, sem a linha "1 × …"', () => {
    renderLine(line({ quantity: 1, lineCents: 2490 }))
    expect(text('R$ 24,90')).toBeTruthy()
    expect(screen.queryByText(/×/)).toBeNull()
  })

  test('quantidade só com os botões, com o nome do produto no grupo', () => {
    renderLine(vela)
    expect(screen.getByRole('group', { name: 'Quantidade de Vela de 7 dias' })).toBeTruthy()
    expect(document.querySelector('input')).toBeNull()
    expect(screen.queryByText('Indisponível')).toBeNull()
  })

  test('"+" pede increment e "−" pede decrement, pelo id da linha', () => {
    const { actions } = renderLine(vela)
    fireEvent.click(plus())
    expect(actions.increment).toHaveBeenCalledExactlyOnceWith('linha-1')
    fireEvent.click(minus())
    expect(actions.decrement).toHaveBeenCalledExactlyOnceWith('linha-1')
  })

  test('"+" trava no estoque com "Máximo disponível: N"', () => {
    const { actions } = renderLine(line({ quantity: 5, max: 5, lineCents: 12450 }))
    expect(plus().getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText('Máximo disponível: 5')).toBeTruthy()
    fireEvent.click(plus())
    expect(actions.increment).not.toHaveBeenCalled()
  })

  test('"−" trava em 1 (remover é o botão próprio)', () => {
    const { actions } = renderLine(line({ quantity: 1, lineCents: 2490 }))
    expect(minus().getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(minus())
    expect(actions.decrement).not.toHaveBeenCalled()
  })

  test('nome do "Remover" diz qual produto sai', () => {
    renderLine(vela)
    expect(screen.getByRole('button', { name: 'Remover Vela de 7 dias' })).toBeTruthy()
  })
})

describe('CartLine — acima do estoque', () => {
  const over = line({ status: 'overStock', quantity: 3, max: 2, itemStock: 2, lineCents: 7470 })
  const OTHER_LINE = 'Este item já está em outra linha do carrinho. Remova esta linha.'

  test('"Só N disponíveis. Diminua a quantidade.", nunca "Sem estoque"', () => {
    renderLine(over)
    expect(screen.getByText('Só 2 disponíveis. Diminua a quantidade.')).toBeTruthy()
    expect(screen.queryByText('Sem estoque')).toBeNull()
    expect(screen.queryByText(/Máximo disponível/)).toBeNull()
  })

  test('com 1 disponível, no singular', () => {
    renderLine(line({ status: 'overStock', quantity: 3, max: 1, itemStock: 1, lineCents: 7470 }))
    expect(screen.getByText('Só 1 disponível. Diminua a quantidade.')).toBeTruthy()
  })

  test('o motivo fica ligado aos botões', () => {
    renderLine(over)
    const reason = screen.getByText('Só 2 disponíveis. Diminua a quantidade.')
    expect((plus().getAttribute('aria-describedby') ?? '').split(' ')).toContain(reason.id)
  })

  test('"−" funciona e "+" fica travado', () => {
    const { actions } = renderLine(over)
    expect(plus().getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(plus())
    expect(actions.increment).not.toHaveBeenCalled()
    fireEvent.click(minus())
    expect(actions.decrement).toHaveBeenCalledExactlyOnceWith('linha-1')
  })

  // Ruling 18: duas linhas do mesmo item dividem o estoque. O texto diz o estoque do
  // item (`itemStock`), nunca o que sobra para a linha (`max`, que pode ser 0).
  describe('duas linhas do mesmo item, estoque 5', () => {
    test.each([
      ['A = 5 (com B = 1)', { quantity: 5, max: 4 }],
      ['A = 3 (com B = 3)', { quantity: 3, max: 2 }],
      ['B = 2 (com A = 5): sem lugar, mas ainda pode diminuir', { quantity: 2, max: 0 }],
    ])('%s: "Só 5 disponíveis. Diminua a quantidade."', (_, numbers) => {
      renderLine(line({ status: 'overStock', itemStock: 5, ...numbers }))
      expect(screen.getByText('Só 5 disponíveis. Diminua a quantidade.')).toBeTruthy()
      expect(screen.queryByText(OTHER_LINE)).toBeNull()
      expect(minus().hasAttribute('aria-disabled')).toBe(false)
    })

    test('B = 1 (com A = 5): não há como diminuir, o texto manda remover a linha', () => {
      const { actions } = renderLine(
        line({ status: 'overStock', quantity: 1, max: 0, itemStock: 5, lineCents: 2490 }),
      )
      const reason = screen.getByText(OTHER_LINE)
      expect(screen.queryByText(/^Só /)).toBeNull()
      expect(screen.queryByText('Sem estoque')).toBeNull()
      // os dois botões travados, com o motivo ligado a eles; "Remover" segue livre
      for (const button of [minus(), plus()]) {
        expect(button.getAttribute('aria-disabled')).toBe('true')
        expect((button.getAttribute('aria-describedby') ?? '').split(' ')).toContain(reason.id)
      }
      fireEvent.click(minus())
      fireEvent.click(plus())
      expect(actions.decrement).not.toHaveBeenCalled()
      expect(actions.increment).not.toHaveBeenCalled()
      expect(removeButton().hasAttribute('aria-disabled')).toBe(false)
    })
  })
})

describe('CartLine — fora de venda', () => {
  const unavailable = line({ status: 'unavailable', max: 0 })

  test('"Indisponível" em texto, sem a quantidade, com "Remover"', () => {
    renderLine(unavailable)
    expect(screen.getByText('Indisponível')).toBeTruthy()
    expect(screen.queryByRole('group')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Aumentar quantidade' })).toBeNull()
    expect(removeButton()).toBeTruthy()
  })

  test('mostra o que é (nome e link), sem preço: não entra no subtotal', () => {
    renderLine(unavailable)
    expect(screen.getByRole('link', { name: 'Vela de 7 dias' })).toBeTruthy()
    expect(screen.queryByText(/R\$/)).toBeNull()
  })
})

describe('CartLine — produto que o navegador não lê', () => {
  const unreadable = line({
    status: 'unreadable',
    title: null,
    category: null,
    variantLabel: null,
    href: null,
    photo: null,
    unitCents: null,
    lineCents: null,
  })

  test('"Produto indisponível" e só "Remover"', () => {
    renderLine(unreadable)
    expect(screen.getAllByText('Produto indisponível').length).toBeGreaterThan(0)
    expect(screen.queryByRole('link')).toBeNull()
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0].textContent).toBe('Remover')
    expect(buttons[0].getAttribute('aria-label')).toBe('Remover Produto indisponível')
  })
})

describe('CartLine — ação em andamento', () => {
  test('quantidade e "Remover" bloqueados por aria-disabled, nunca disabled', () => {
    const actions = fakeActions({ pending: true })
    renderLine(vela, { actions })
    for (const button of [minus(), plus(), removeButton()]) {
      expect(button.getAttribute('aria-disabled')).toBe('true')
      expect(button.hasAttribute('disabled')).toBe(false)
    }
    fireEvent.click(plus())
    fireEvent.click(minus())
    fireEvent.click(removeButton())
    expect(actions.increment).not.toHaveBeenCalled()
    expect(actions.decrement).not.toHaveBeenCalled()
    expect(actions.remove).not.toHaveBeenCalled()
  })

  test('"Remover" ocupado não parece indisponível (carregando ≠ indisponível)', () => {
    renderLine(vela, { actions: fakeActions({ pending: true }) })
    expect(removeButton().className).not.toContain('texto-desabilitado')
  })

  test('o foco fica no botão durante e depois da ação', () => {
    const { actions, rerender } = renderLine(vela)
    plus().focus()
    fireEvent.click(plus())
    rerender(vela, { ...actions, pending: true })
    expect(document.activeElement).toBe(plus())
    rerender(line({ quantity: 3, lineCents: 7470 }), { ...actions, pending: false })
    expect(document.activeElement).toBe(plus())
  })

  test('se o botão em foco travou, o foco vai para o par', () => {
    const { actions, rerender } = renderLine(line({ quantity: 4, max: 5, lineCents: 9960 }))
    plus().focus()
    fireEvent.click(plus())
    rerender(line({ quantity: 5, max: 5, lineCents: 12450 }), actions)
    expect(document.activeElement).toBe(minus())
  })

  test('a nova quantidade é anunciada (aria-live educado), com o nome do produto', () => {
    const { rerender } = renderLine(vela)
    rerender(line({ quantity: 3, lineCents: 7470 }))
    const output = screen.getByRole('status')
    expect(output.getAttribute('aria-live')).toBe('polite')
    expect(output.textContent).toBe('Quantidade de Vela de 7 dias: 3')
  })
})

describe('CartLine — a linha sai de venda com o foco na quantidade', () => {
  const unavailable = line({ status: 'unavailable', max: 0, itemStock: 0 })
  const unreadable = line({ status: 'unreadable', title: null, href: null })

  // O `− n +` some da tela: sem isto, o foco cairia no <body> e o leitor de tela perderia o lugar.
  test.each([
    ['"+"', plus, unavailable],
    ['"−"', minus, unavailable],
    ['"+" (a linha deixa de ser lida)', plus, unreadable],
  ])('o foco estava no %s: vai para o "Remover" da linha', (_, button, next) => {
    const { rerender } = renderLine(vela)
    button().focus()
    rerender(next)
    expect(document.activeElement).toBe(removeButton())
  })

  test('o foco estava no nome: fica onde está', () => {
    const { rerender } = renderLine(vela)
    const name = screen.getByRole('link', { name: 'Vela de 7 dias' })
    name.focus()
    rerender(unavailable)
    expect(document.activeElement).toBe(name)
  })

  test('o foco já tinha saído da quantidade: o "Remover" não rouba o foco', () => {
    const { rerender } = renderLine(vela)
    plus().focus()
    plus().blur()
    rerender(unavailable)
    expect(document.activeElement).toBe(document.body)
  })

  test('sem foco na página: o "Remover" não rouba o foco', () => {
    const { rerender } = renderLine(vela)
    rerender(unavailable)
    expect(document.activeElement).toBe(document.body)
  })
})

describe('CartLine — remover', () => {
  test('removeu: avisa a lista com a linha e o lugar dela', async () => {
    const onRemoved = vi.fn()
    const { actions } = renderLine(vela, { onRemoved, index: 2 })
    await act(async () => fireEvent.click(removeButton()))
    expect(actions.remove).toHaveBeenCalledExactlyOnceWith('linha-1')
    expect(onRemoved).toHaveBeenCalledExactlyOnceWith(vela, 2)
  })

  test('não removeu: a lista não é avisada (o erro já foi dito pelo toast)', async () => {
    const onRemoved = vi.fn()
    renderLine(vela, { onRemoved, actions: fakeActions({ remove: vi.fn(async () => false) }) })
    await act(async () => fireEvent.click(removeButton()))
    expect(onRemoved).not.toHaveBeenCalled()
  })

  test('o nome da linha recebe foco (a lista leva o foco para ele ao remover outra)', () => {
    renderLine(vela)
    const name = screen.getByRole('link', { name: 'Vela de 7 dias' })
    expect(name.hasAttribute('data-cart-line-name')).toBe(true)
  })

  test('linha sem link: o nome também recebe foco pelo código', () => {
    renderLine(line({ status: 'unreadable', title: null, href: null }))
    const name = document.querySelector<HTMLElement>('[data-cart-line-name]')
    expect(name?.textContent).toBe('Produto indisponível')
    name?.focus()
    expect(document.activeElement).toBe(name)
  })
})

describe('CartLine — mini-carrinho (compact)', () => {
  test('sem a categoria; nome, preço, quantidade e "Remover" ficam', () => {
    renderLine(vela, { compact: true })
    expect(screen.queryByText('Velas')).toBeNull()
    expect(screen.getByRole('link', { name: 'Vela de 7 dias' })).toBeTruthy()
    expect(text('R$ 49,80')).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Quantidade de Vela de 7 dias' })).toBeTruthy()
    expect(removeButton()).toBeTruthy()
  })
})
