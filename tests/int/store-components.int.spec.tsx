import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import React from 'react'
import { renderToString } from 'react-dom/server'
import Link from 'next/link'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { addButtonOf } from '@/components/Cart/itemAdded'
import { toast } from '@/components/ui/sonner'

import { Badge } from '@/components/store/Badge'
import { Chip } from '@/components/store/Chip'
import { EmptyState } from '@/components/store/EmptyState'
import { Field } from '@/components/store/Field'
import { ProductCardSkeleton, ProductGridSkeleton } from '@/components/store/Skeleton'
import { ProductCard } from '@/components/store/ProductCard'
import { QuantitySelector } from '@/components/store/QuantitySelector'
import { SectionTitle } from '@/components/store/SectionTitle'
import { SecurityNotice } from '@/components/store/SecurityNotice'
import { Input } from '@/components/ui/input'
import { Select, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

afterEach(cleanup)

describe('Field', () => {
  test('usa a base shadcn: ui/label ligado ao ui/input', () => {
    render(<Field id="email0" label="E-mail" />)
    const input = screen.getByLabelText('E-mail')
    expect(input.getAttribute('data-slot')).toBe('input')
    expect(document.querySelector('label[for="email0"]')?.getAttribute('data-slot')).toBe('label')
  })

  test('erro liga o campo por aria-describedby e marca aria-invalid', () => {
    render(<Field id="cep" label="CEP" error="Informe um CEP válido (8 números)." />)
    const input = screen.getByLabelText('CEP')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const describedBy = input.getAttribute('aria-describedby') ?? ''
    const error = screen.getByText('Informe um CEP válido (8 números).')
    expect(describedBy.split(' ')).toContain(error.closest('[id]')?.id)
  })

  test('aria-describedby de quem usa soma com o erro, não o substitui', () => {
    render(
      <>
        <p id="cep-ajuda">Não sabe o CEP? Consulte nos Correios.</p>
        <Field
          id="cep2"
          label="CEP"
          aria-describedby="cep-ajuda"
          error="Informe um CEP válido (8 números)."
        />
      </>,
    )
    const ids = (screen.getByLabelText('CEP').getAttribute('aria-describedby') ?? '').split(' ')
    expect(ids).toEqual(expect.arrayContaining(['cep-ajuda', 'cep2-error']))
  })

  test('aria-invalid de quem usa não apaga o estado de erro', () => {
    render(
      <Field
        id="cep3"
        label="CEP"
        aria-invalid={false}
        error="Informe um CEP válido (8 números)."
      />,
    )
    expect(screen.getByLabelText('CEP').getAttribute('aria-invalid')).toBe('true')
  })

  test('sem erro não marca aria-invalid; dica fica ligada ao campo', () => {
    render(<Field id="email" label="E-mail" hint="Para enviar a confirmação." />)
    const input = screen.getByLabelText('E-mail')
    expect(input.hasAttribute('aria-invalid')).toBe(false)
    expect(input.getAttribute('aria-describedby')).toBe('email-hint')
  })
})

describe('QuantitySelector', () => {
  function Controlled({ max = 20, initial = 1 }: { max?: number; initial?: number }) {
    const [value, setValue] = React.useState(initial)
    return <QuantitySelector value={value} max={max} onChange={setValue} label="Quantidade" />
  }
  const field = () => screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Quantidade' })

  test('o campo tem name e vai junto no envio do formulário', () => {
    render(
      <form aria-label="carrinho">
        <QuantitySelector value={3} max={5} onChange={vi.fn()} label="Quantidade" name="qtd" />
      </form>,
    )
    const form = screen.getByRole<HTMLFormElement>('form', { name: 'carrinho' })
    expect(new FormData(form).get('qtd')).toBe('3')
  })

  test('no mínimo, diminuir fica aria-disabled e não muda o valor', () => {
    const onChange = vi.fn()
    render(<QuantitySelector value={1} min={1} max={5} onChange={onChange} label="Quantidade" />)
    const minus = screen.getByRole('button', { name: 'Diminuir quantidade' })
    expect(minus.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(minus)
    expect(onChange).not.toHaveBeenCalled()
  })

  test('no máximo, avisa em texto (não só pela cor) e não aumenta', () => {
    const onChange = vi.fn()
    render(<QuantitySelector value={5} max={5} onChange={onChange} label="Quantidade" />)
    const plus = screen.getByRole('button', { name: 'Aumentar quantidade' })
    expect(plus.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(plus)
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByText('Máximo disponível: 5')).toBeTruthy()
  })

  test('abaixo do máximo, sem aviso de limite', () => {
    render(<QuantitySelector value={2} max={5} onChange={vi.fn()} label="Quantidade" />)
    expect(screen.queryByText(/Máximo disponível/)).toBeNull()
  })

  test('estoque 0: tudo bloqueado, avisa "Sem estoque" e nunca chama onChange', () => {
    const onChange = vi.fn()
    render(<QuantitySelector value={1} max={0} onChange={onChange} label="Quantidade" />)
    const input = field()
    expect(input.getAttribute('aria-disabled')).toBe('true')
    expect(input.readOnly).toBe(true)
    for (const name of ['Diminuir quantidade', 'Aumentar quantidade']) {
      const button = screen.getByRole('button', { name })
      expect(button.getAttribute('aria-disabled')).toBe('true')
      fireEvent.click(button)
    }
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    fireEvent.change(input, { target: { value: '3' } })
    fireEvent.blur(input)
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByText('Sem estoque')).toBeTruthy()
  })

  test('↑ depois de digitar parte do número digitado', () => {
    render(<Controlled />)
    fireEvent.change(field(), { target: { value: '4' } })
    fireEvent.keyDown(field(), { key: 'ArrowUp' })
    expect(field().value).toBe('5')
  })

  test('↓ depois de digitar parte do número digitado', () => {
    render(<Controlled />)
    fireEvent.change(field(), { target: { value: '4' } })
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    expect(field().value).toBe('3')
  })

  test('aumentar soma 1', () => {
    render(<Controlled />)
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar quantidade' }))
    expect(field().value).toBe('2')
  })

  test('valor digitado acima do estoque vira o máximo ao sair do campo', () => {
    render(<Controlled max={5} initial={2} />)
    fireEvent.change(field(), { target: { value: '9' } })
    fireEvent.blur(field())
    expect(field().value).toBe('5')
  })

  test('apagar e digitar outro número dá o número digitado (não "13")', () => {
    render(<Controlled />)
    fireEvent.change(field(), { target: { value: '' } })
    fireEvent.change(field(), { target: { value: '3' } })
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(field().value).toBe('3')
  })

  test('campo vazio ao sair volta ao valor atual', () => {
    render(<Controlled initial={2} />)
    fireEvent.change(field(), { target: { value: '' } })
    fireEvent.blur(field())
    expect(field().value).toBe('2')
  })

  test('por padrão o rótulo é visível: <label> ligado ao campo, sem aria-label duplicado (Formulários 1)', () => {
    render(<QuantitySelector value={1} max={5} onChange={vi.fn()} label="Quantidade" />)
    const input = screen.getByLabelText('Quantidade')
    expect(input.hasAttribute('aria-label')).toBe(false)
    expect(document.querySelector('label')?.getAttribute('for')).toBe(input.id)
  })

  test('showLabel={false} (só com motivo escrito): o nome vai em aria-label', () => {
    render(
      <QuantitySelector
        value={1}
        max={5}
        onChange={vi.fn()}
        label="Quantidade"
        showLabel={false}
      />,
    )
    expect(screen.getByLabelText('Quantidade').getAttribute('aria-label')).toBe('Quantidade')
    expect(document.querySelector('label')).toBeNull()
  })

  test('com campo, o foco fica no botão que travou', () => {
    render(<Controlled max={2} initial={1} />)
    const plus = screen.getByRole('button', { name: 'Aumentar quantidade' })
    plus.focus()
    fireEvent.click(plus)
    expect(plus.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(plus)
  })

  test('busy: os dois botões ficam aria-disabled (nunca disabled, o foco fica), sem o visual de indisponível, e não mudam o valor', () => {
    const onChange = vi.fn()
    render(<QuantitySelector value={2} max={5} onChange={onChange} label="Quantidade" busy />)
    for (const name of ['Diminuir quantidade', 'Aumentar quantidade']) {
      const button = screen.getByRole<HTMLButtonElement>('button', { name })
      expect(button.getAttribute('aria-disabled')).toBe('true')
      expect(button.disabled).toBe(false)
      // Carregando ≠ indisponível (Componentes 4): a cor de indisponível só entra pelo data-limit.
      expect(button.hasAttribute('data-limit')).toBe(false)
      expect(button.className.split(/\s+/).filter((c) => c.includes('texto-desabilitado'))).toEqual(
        ['data-limit:text-texto-desabilitado'],
      )
      fireEvent.click(button)
    }
    expect(onChange).not.toHaveBeenCalled()
  })

  describe('busy com o campo digitável: o número digitado não se perde', () => {
    const props = { value: 2, max: 5, label: 'Quantidade' }

    test('sair do campo guarda o digitado, que vale no próximo blur depois de acabar', () => {
      const onChange = vi.fn()
      const { rerender } = render(<QuantitySelector {...props} onChange={onChange} busy />)
      fireEvent.change(field(), { target: { value: '4' } })
      fireEvent.blur(field())
      expect(field().value).toBe('4')
      expect(onChange).not.toHaveBeenCalled()
      rerender(<QuantitySelector {...props} onChange={onChange} />)
      fireEvent.blur(field())
      expect(onChange).toHaveBeenCalledExactlyOnceWith(4)
    })

    test.each(['Enter', 'ArrowUp', 'ArrowDown'])('%s guarda o digitado e nada muda', (key) => {
      const onChange = vi.fn()
      render(<QuantitySelector {...props} onChange={onChange} busy />)
      fireEvent.change(field(), { target: { value: '4' } })
      fireEvent.keyDown(field(), { key })
      expect(field().value).toBe('4')
      expect(onChange).not.toHaveBeenCalled()
    })
  })

  test('status: substitui o texto embutido (ex.: linha acima do estoque, não "Máximo disponível: 2")', () => {
    render(
      <QuantitySelector
        value={3}
        max={2}
        onChange={vi.fn()}
        label="Quantidade"
        stepperOnly
        status="Só 2 disponíveis. Diminua a quantidade."
      />,
    )
    expect(screen.getByText('Só 2 disponíveis. Diminua a quantidade.')).toBeTruthy()
    expect(screen.queryByText(/Máximo disponível/)).toBeNull()
  })

  test('com campo, estoque 0 e valor acima do mínimo: "−" também fica bloqueado', () => {
    const onChange = vi.fn()
    render(<QuantitySelector value={3} max={0} onChange={onChange} label="Quantidade" />)
    const minus = screen.getByRole('button', { name: 'Diminuir quantidade' })
    expect(minus.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(minus)
    expect(onChange).not.toHaveBeenCalled()
  })

  test('com campo, valor acima do estoque: "−" leva direto ao máximo', () => {
    const onChange = vi.fn()
    render(<QuantitySelector value={5} max={2} onChange={onChange} label="Quantidade" />)
    fireEvent.click(screen.getByRole('button', { name: 'Diminuir quantidade' }))
    expect(onChange).toHaveBeenCalledExactlyOnceWith(2)
  })

  test('status={null}: nenhum texto, mesmo no máximo', () => {
    render(
      <QuantitySelector value={5} max={5} onChange={vi.fn()} label="Quantidade" status={null} />,
    )
    expect(screen.queryByText(/Máximo disponível/)).toBeNull()
  })

  describe('stepperOnly (só os botões, linha do carrinho)', () => {
    function Stepper({ max = 3, initial = 1 }: { max?: number; initial?: number }) {
      const [value, setValue] = React.useState(initial)
      return (
        <QuantitySelector
          value={value}
          max={max}
          onChange={setValue}
          label="Quantidade"
          stepperOnly
        />
      )
    }
    const shown = () => screen.getByRole('status')

    test('sem campo digitável: nenhum input, o número aparece entre os botões', () => {
      render(<Stepper initial={2} />)
      expect(document.querySelector('input')).toBeNull()
      expect(screen.queryByRole('spinbutton')).toBeNull()
      expect(shown().textContent).toContain('2')
    })

    test('o grupo leva o nome e cada botão tem o seu', () => {
      render(<Stepper />)
      const group = screen.getByRole('group', { name: 'Quantidade' })
      expect(group.contains(screen.getByRole('button', { name: 'Diminuir quantidade' }))).toBe(true)
      expect(group.contains(screen.getByRole('button', { name: 'Aumentar quantidade' }))).toBe(true)
    })

    test('o número é anunciado (aria-live educado) com o nome do campo', () => {
      render(<Stepper />)
      fireEvent.click(screen.getByRole('button', { name: 'Aumentar quantidade' }))
      expect(shown().getAttribute('aria-live')).toBe('polite')
      expect(shown().textContent).toBe('Quantidade: 2')
    })

    test('"−" fica aria-disabled em 1', () => {
      const onChange = vi.fn()
      render(
        <QuantitySelector value={1} max={3} onChange={onChange} label="Quantidade" stepperOnly />,
      )
      const minus = screen.getByRole('button', { name: 'Diminuir quantidade' })
      expect(minus.getAttribute('aria-disabled')).toBe('true')
      fireEvent.click(minus)
      expect(onChange).not.toHaveBeenCalled()
    })

    test('"+" fica aria-disabled no máximo, com "Máximo disponível: N" ligado ao botão', () => {
      render(<Stepper max={3} initial={2} />)
      const plus = screen.getByRole('button', { name: 'Aumentar quantidade' })
      fireEvent.click(plus)
      expect(plus.getAttribute('aria-disabled')).toBe('true')
      fireEvent.click(plus)
      expect(shown().textContent).toBe('Quantidade: 3')
      const reason = screen.getByText('Máximo disponível: 3')
      expect((plus.getAttribute('aria-describedby') ?? '').split(' ')).toContain(reason.id)
    })

    describe('linha acima do estoque: o cliente nunca fica preso', () => {
      function overStock(value: number, max: number) {
        const onChange = vi.fn()
        render(
          <QuantitySelector
            value={value}
            max={max}
            onChange={onChange}
            label="Quantidade"
            stepperOnly
          />,
        )
        return {
          onChange,
          minus: screen.getByRole('button', { name: 'Diminuir quantidade' }),
          plus: screen.getByRole('button', { name: 'Aumentar quantidade' }),
        }
      }

      test('estoque 0 com 3 na linha: "−" funciona e tira 1', () => {
        const { minus, onChange } = overStock(3, 0)
        expect(minus.hasAttribute('aria-disabled')).toBe(false)
        expect(minus.hasAttribute('data-limit')).toBe(false)
        fireEvent.click(minus)
        expect(onChange).toHaveBeenCalledExactlyOnceWith(2)
      })

      test('estoque 0 com 3 na linha: "+" fica travado', () => {
        const { plus, onChange } = overStock(3, 0)
        expect(plus.getAttribute('aria-disabled')).toBe('true')
        fireEvent.click(plus)
        expect(onChange).not.toHaveBeenCalled()
      })

      test('5 na linha com estoque 2: "−" tira 1 (vai a 4, não pula para o estoque)', () => {
        const { minus, onChange } = overStock(5, 2)
        fireEvent.click(minus)
        expect(onChange).toHaveBeenCalledExactlyOnceWith(4)
      })

      test('5 na linha com estoque 2: "+" fica travado', () => {
        const { plus, onChange } = overStock(5, 2)
        expect(plus.getAttribute('aria-disabled')).toBe('true')
        fireEvent.click(plus)
        expect(onChange).not.toHaveBeenCalled()
      })
    })

    test('dentro do estoque, cada botão muda 1', () => {
      const onChange = vi.fn()
      render(
        <QuantitySelector value={2} max={3} onChange={onChange} label="Quantidade" stepperOnly />,
      )
      fireEvent.click(screen.getByRole('button', { name: 'Diminuir quantidade' }))
      fireEvent.click(screen.getByRole('button', { name: 'Aumentar quantidade' }))
      expect(onChange.mock.calls).toEqual([[1], [3]])
    })

    describe('foco depois da ação', () => {
      const minus = () => screen.getByRole('button', { name: 'Diminuir quantidade' })
      const plus = () => screen.getByRole('button', { name: 'Aumentar quantidade' })

      test('"+" travou no estoque: o foco vai para o "−"', () => {
        render(<Stepper max={3} initial={2} />)
        plus().focus()
        fireEvent.click(plus())
        expect(document.activeElement).toBe(minus())
      })

      test('"−" travou em 1: o foco vai para o "+"', () => {
        render(<Stepper max={3} initial={2} />)
        minus().focus()
        fireEvent.click(minus())
        expect(document.activeElement).toBe(plus())
      })

      test('"+" não travou: o foco fica nele', () => {
        render(<Stepper max={3} initial={1} />)
        plus().focus()
        fireEvent.click(plus())
        expect(document.activeElement).toBe(plus())
      })

      test('"−" não travou: o foco fica nele', () => {
        render(<Stepper max={5} initial={3} />)
        minus().focus()
        fireEvent.click(minus())
        expect(document.activeElement).toBe(minus())
      })

      test('os dois travaram (acima do estoque, chegou a 1): o foco fica onde está', () => {
        render(<Stepper max={0} initial={2} />)
        minus().focus()
        fireEvent.click(minus())
        expect(document.activeElement).toBe(minus())
      })

      test('o estoque caiu sem a quantidade mudar: o foco não sai do "+"', () => {
        const props = { value: 2, onChange: vi.fn(), label: 'Quantidade', stepperOnly: true }
        const { rerender } = render(<QuantitySelector {...props} max={3} />)
        plus().focus()
        rerender(<QuantitySelector {...props} max={2} />)
        expect(plus().getAttribute('aria-disabled')).toBe('true')
        expect(document.activeElement).toBe(plus())
      })
    })

    test('rótulo visível por padrão; showLabel={false} põe o nome em aria-label do grupo', () => {
      const { unmount } = render(<Stepper />)
      expect(screen.getByText('Quantidade', { selector: 'span' })).toBeTruthy()
      unmount()
      render(
        <QuantitySelector
          value={1}
          max={3}
          onChange={vi.fn()}
          label="Quantidade de Guia de Xangô"
          stepperOnly
          showLabel={false}
        />,
      )
      expect(
        screen
          .getByRole('group', { name: 'Quantidade de Guia de Xangô' })
          .getAttribute('aria-label'),
      ).toBe('Quantidade de Guia de Xangô')
    })
  })
})

describe('Chip', () => {
  test('como botão, alterna com aria-pressed e chama onClick', () => {
    const onClickSpy = vi.fn()
    render(
      <>
        <Chip selected>Velas</Chip>
        <Chip onClick={onClickSpy}>Guias</Chip>
      </>,
    )
    expect(screen.getByRole('button', { name: /Velas/ }).getAttribute('aria-pressed')).toBe('true')
    const guides = screen.getByRole('button', { name: /Guias/ })
    expect(guides.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(guides)
    expect(onClickSpy).toHaveBeenCalledTimes(1)
  })

  test('selecionado: preenchido de marrom com texto claro e o check (estado não só por cor)', () => {
    render(
      <>
        <Chip selected>Velas</Chip>
        <Chip>Guias</Chip>
      </>,
    )
    const on = screen.getByRole('button', { name: /Velas/ })
    const classes = on.className.split(' ')
    expect(classes).toContain('bg-acao-primaria')
    expect(classes).toContain('text-texto-sobre-acao')
    expect(on.querySelector('svg.lucide-check[aria-hidden="true"]')).not.toBeNull()
    expect(screen.getByRole('button', { name: /Guias/ }).querySelector('svg')).toBeNull()
  })

  test('asChild com link: filtro funciona sem JS e marca o atual com aria-current', () => {
    render(
      <Chip asChild selected>
        <Link href="/shop?categoria=velas">Velas</Link>
      </Chip>,
    )
    const link = screen.getByRole('link', { name: /Velas/ })
    expect(link.getAttribute('href')).toBe('/shop?categoria=velas')
    expect(link.getAttribute('aria-current')).toBe('true')
    expect(link.hasAttribute('aria-pressed')).toBe(false)
  })
})

describe('ProductCard', () => {
  const image = { src: '/media/vela.jpg', alt: 'Vela branca acesa' }

  test('com imagem, mostra a foto com o alt cadastrado', () => {
    render(
      <ProductCard name="Vela branca 7 dias" href="/produto/vela" cents={1290} image={image} />,
    )
    expect(screen.getByRole('img', { name: 'Vela branca acesa' }).tagName).toBe('IMG')
  })

  test('imagem que falha vira o substituto com o mesmo nome acessível', () => {
    render(
      <ProductCard name="Vela branca 7 dias" href="/produto/vela" cents={1290} image={image} />,
    )
    fireEvent.error(screen.getByRole('img', { name: 'Vela branca acesa' }))
    const fallback = screen.getByRole('img', { name: 'Vela branca acesa' })
    expect(fallback.tagName).not.toBe('IMG')
    expect(document.querySelector('img')).toBeNull()
  })

  test('sem imagem, o substituto usa o nome do produto', () => {
    render(<ProductCard name="Vela branca 7 dias" href="/produto/vela" cents={1290} />)
    expect(document.querySelector('img')).toBeNull()
    expect(screen.getByRole('img', { name: 'Vela branca 7 dias' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Vela branca 7 dias' })).toBeTruthy()
  })

  test('mostra o preço em R$', () => {
    render(<ProductCard name="Vela" href="/produto/vela" cents={1290} />)
    expect(screen.getByText(/R\$\s12,90/)).toBeTruthy()
  })

  test('priceFrom (produto com variação): "a partir de" e o preço no mesmo parágrafo, lidos juntos', () => {
    render(<ProductCard name="Guia" href="/produto/guia" cents={990} priceFrom />)
    const price = screen.getByText('R$ 9,90')
    const paragraph = price.closest('p')
    expect(paragraph?.textContent?.replace(/\s+/g, ' ')).toBe('a partir de R$ 9,90')
  })

  test('priceFrom: a linha do Pix também diz "a partir de" (não parece preço fixo)', () => {
    render(<ProductCard name="Guia" href="/produto/guia" cents={990} priceFrom />)
    const pix = screen.getByText('R$ 9,41 no Pix').closest('p')
    expect(pix?.textContent?.replace(/\s+/g, ' ')).toBe('a partir de R$ 9,41 no Pix')
  })

  test('sem priceFrom: só o preço, sem "a partir de"', () => {
    const { container } = render(<ProductCard name="Vela" href="/produto/vela" cents={990} />)
    expect(container.textContent).not.toContain('a partir de')
  })

  test('linha pequena "R$ X no Pix" abaixo do preço (regra de src/lib/payment.ts)', () => {
    render(<ProductCard name="Vela" href="/produto/vela" cents={1290} />)
    const price = screen.getByText('R$ 12,90')
    const pix = screen.getByText('R$ 12,26 no Pix')
    expect(price.compareDocumentPosition(pix) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(pix.className).toContain('text-xs')
  })

  test('esgotado: preço segue visível, em texto-secundario (como produto.html)', () => {
    render(<ProductCard name="Vela" href="/p/vela" cents={1290} availability="soldOut" />)
    const price = screen.getByText('R$ 12,90')
    expect(price.className.split(' ')).toContain('text-texto-secundario')
    expect(price.className.split(' ')).not.toContain('text-texto-primario')
  })

  test('selo nunca quebra linha ("Sob encomenda" em 1 linha)', () => {
    render(<ProductCard name="Vela" href="/p/vela" cents={1290} availability="onOrder" />)
    expect(screen.getByText('Sob encomenda').closest('[data-slot="badge"]')?.className).toContain(
      'whitespace-nowrap',
    )
  })

  test('nome nunca é cortado (WCAG 1.4.12): reserva 2 linhas e pode crescer', () => {
    render(<ProductCard name="Vela" href="/p/vela" cents={1290} />)
    const link = screen.getByRole('link', { name: 'Vela' })
    const heading = link.closest('h3')!
    // Com espaçamento de texto aumentado, qualquer corte esconderia parte do nome.
    expect(heading.outerHTML).not.toMatch(/line-clamp|truncate|text-ellipsis|overflow-hidden/)
    // Palavra mais larga que o card (~140 px em 320 px) quebra em vez de vazar
    // para debaixo do overflow-hidden do article.
    expect(heading.className.split(' ')).toContain('break-words')
    // Altura de 2 linhas reservada: os cards de uma linha seguem alinhados.
    expect(heading.className.split(' ')).toContain('min-h-[2lh]')
    // A última linha não fica com uma palavra só (text-pretty), sem quebrar cedo com espaço
    // sobrando, como o text-balance fazia ("Kit velas de 7 dias / — todas as linhas").
    expect(heading.className.split(' ')).toContain('text-pretty')
    expect(heading.className.split(' ')).not.toContain('text-balance')
    expect(link.className.split(' ')).toContain('block')
  })

  test('categoria acima do nome; nome é o link esticado que cobre o card', () => {
    render(<ProductCard name="Guia de Oxóssi" category="Guias" href="/p/guia" cents={4590} />)
    const category = screen.getByText('Guias')
    const link = screen.getByRole('link', { name: 'Guia de Oxóssi' })
    expect(category.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(link.className).toContain('after:absolute')
    expect(link.className).toContain('after:inset-0')
  })

  test('com a linha (Orixá): "Guias · Oxalá" acima do nome, como o card do protótipo', () => {
    render(
      <ProductCard
        name="Guia de Oxalá"
        category="Guias"
        line="Oxalá"
        href="/p/guia"
        cents={4590}
      />,
    )
    expect(screen.getByText('Guias · Oxalá')).toBeTruthy()
  })

  test('sem foto: o substituto mostra o desenho da categoria', () => {
    render(<ProductCard name="Guia de Oxalá" categoryIcon="beads" href="/p/guia" cents={4590} />)
    const fallback = screen.getByRole('img', { name: 'Guia de Oxalá' })
    expect(fallback.querySelector('svg')?.classList.contains('lucide-beads')).toBe(true)
  })

  test('"Adicionar ao carrinho" é marrom e fica fora do link (clique não cai no link)', () => {
    const onAdd = vi.fn()
    render(<ProductCard name="Vela" href="/p/vela" cents={1290} onAddToCart={onAdd} />)
    const button = screen.getByRole('button', { name: 'Adicionar ao carrinho' })
    expect(button.closest('a')).toBeNull()
    expect(button.className.split(' ')).toContain('bg-acao-primaria')
    // o mini-carrinho aberto não fecha no clique dele (não pisca)
    expect(addButtonOf(button)).toBe(button)
    fireEvent.click(button)
    expect(onAdd).toHaveBeenCalledTimes(1)
  })

  test('ação no toque: abaixo do preço, fora da foto; com mouse, sobre o rodapé da foto', () => {
    // no celular o botão sempre visível cobria um terço da foto
    render(
      <>
        <ProductCard name="Vela" href="/p/vela" cents={1290} onAddToCart={vi.fn()} />
        <ProductCard name="Guia" href="/p/guia" cents={1290} availability="hasOptions" />
      </>,
    )
    const actions = [
      screen.getByRole('button', { name: 'Adicionar ao carrinho' }),
      screen.getByRole('link', { name: 'Ver opções' }),
    ]
    for (const action of actions) {
      const card = action.closest('article')!
      expect(action.closest('[data-slot="card-media"]')).toBeNull()
      // ordem de leitura: nome e preço antes da ação
      const price = within(card).getAllByText(/R\$/)[0]!
      expect(price.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(card.className.split(' ')).toEqual(
        expect.arrayContaining(['grid', 'grid-rows-[auto_1fr_auto]']),
      )
      expect(action.className.split(' ')).toEqual(
        expect.arrayContaining([
          'row-start-3',
          '[@media(hover:hover)]:row-start-1',
          '[@media(hover:hover)]:col-start-1',
          '[@media(hover:hover)]:self-end',
        ]),
      )
    }
  })

  test('selo fica sobre a foto', () => {
    render(<ProductCard name="Vela" href="/p/vela" cents={1290} availability="onOrder" />)
    expect(screen.getByText('Sob encomenda').closest('[data-slot="card-media"]')).not.toBeNull()
  })

  test('selo só vem da disponibilidade: disponível não tem selo (nada inventado, Identidade 9)', () => {
    render(<ProductCard name="Vela" href="/p/vela" cents={1290} />)
    expect(document.querySelector('[data-slot="badge"]')).toBeNull()
    // @ts-expect-error — não existe selo livre: o rótulo nasce do dado (availability)
    render(<ProductCard name="Guia" href="/p/guia" cents={1290} badge={{ label: 'Novo' }} />)
  })

  test('sob encomenda: selo âmbar e botão "Encomendar"', () => {
    render(
      <ProductCard
        name="Vela"
        href="/p/vela"
        cents={1290}
        availability="onOrder"
        onAddToCart={vi.fn()}
      />,
    )
    expect(screen.getByText('Sob encomenda').closest('[data-slot="badge"]')?.className).toContain(
      'bg-feedback-aviso-fundo',
    )
    expect(screen.getByRole('button', { name: 'Encomendar' })).toBeTruthy()
  })

  test('esgotado: selo, botão bloqueado com o motivo e sem chamar o carrinho', () => {
    const onAdd = vi.fn()
    render(
      <ProductCard
        name="Vela"
        href="/p/vela"
        cents={1290}
        availability="soldOut"
        onAddToCart={onAdd}
      />,
    )
    expect(
      screen.getByText('Esgotado', { selector: '[data-slot="badge"] *, [data-slot="badge"]' }),
    ).toBeTruthy()
    const button = screen.getByRole('button', { name: 'Esgotado' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(addButtonOf(button)).toBeNull()
    fireEvent.click(button)
    expect(onAdd).not.toHaveBeenCalled()
  })

  test('celular estreito: só "Adicionar" visível; o nome acessível segue completo (WCAG 2.5.3)', () => {
    render(<ProductCard name="Vela" href="/p/vela" cents={1290} onAddToCart={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'Adicionar ao carrinho' })
    const short = button.querySelector('.sm\\:hidden')
    expect(short?.textContent).toBe('Adicionar')
    expect(button.querySelector('.hidden.sm\\:inline')?.textContent).toBe('Adicionar ao carrinho')
  })

  test('adicionar demorado: "Enviando…" e o segundo clique não repete o pedido', async () => {
    let finish: () => void = () => {}
    const onAdd = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)))
    render(<ProductCard name="Vela" href="/p/vela" cents={1290} onAddToCart={onAdd} />)
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Adicionar ao carrinho' })),
    )
    const busy = screen.getByRole('button', { name: 'Enviando…' })
    expect(busy.getAttribute('aria-busy')).toBe('true')
    fireEvent.click(busy)
    expect(onAdd).toHaveBeenCalledTimes(1)
    await act(async () => finish())
    expect(
      screen.getByRole('button', { name: 'Adicionar ao carrinho' }).hasAttribute('aria-busy'),
    ).toBe(false)
  })

  test('botão descrito pelo nome do produto (na grade, todos se chamam "Adicionar ao carrinho")', () => {
    render(<ProductCard name="Vela branca" href="/p/vela" cents={1290} onAddToCart={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'Adicionar ao carrinho' })
    const id = button.getAttribute('aria-describedby')!
    expect(document.getElementById(id)?.textContent).toBe('Vela branca')
  })

  test('falha ao adicionar mostra o toast de erro (nunca falha em silêncio)', async () => {
    const errorSpy = vi.spyOn(toast, 'error')
    render(
      <ProductCard
        name="Vela"
        href="/p/vela"
        cents={1290}
        onAddToCart={() => Promise.reject(new Error('rede'))}
      />,
    )
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Adicionar ao carrinho' })),
    )
    expect(errorSpy).toHaveBeenCalledWith('Não foi possível adicionar ao carrinho. Tente de novo.')
    errorSpy.mockRestore()
  })

  test('selo sobre a foto deixa o clique passar para o link do card', () => {
    render(<ProductCard name="Vela" href="/p/vela" cents={1290} availability="onOrder" />)
    expect(screen.getByText('Sob encomenda').closest('[data-slot="badge"]')?.className).toContain(
      'pointer-events-none',
    )
  })

  test('com opções (variação): link "Ver opções" para o produto, sem selo e sem chamar o carrinho', () => {
    const onAdd = vi.fn()
    render(
      <ProductCard
        name="Guia"
        href="/p/guia"
        cents={1290}
        availability="hasOptions"
        onAddToCart={onAdd}
      />,
    )
    const link = screen.getByRole('link', { name: 'Ver opções' })
    expect(link.getAttribute('href')).toBe('/p/guia')
    // fora do link esticado do nome (sem link dentro de link) e descrito pelo nome
    expect(link.closest('h3')).toBeNull()
    expect(document.getElementById(link.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Guia',
    )
    expect(link.className.split(' ')).toContain('bg-acao-primaria')
    expect(screen.queryByRole('button')).toBeNull()
    expect(document.querySelector('[data-slot="badge"]')).toBeNull()
    fireEvent.click(link)
    expect(onAdd).not.toHaveBeenCalled()
  })

  test('com opções, mesmo sem onAddToCart, o link aparece', () => {
    render(<ProductCard name="Guia" href="/p/guia" cents={1290} availability="hasOptions" />)
    expect(screen.getByRole('link', { name: 'Ver opções' })).toBeTruthy()
  })

  test('sem estrelas nem nota (só com avaliação real)', () => {
    const { container } = render(<ProductCard name="Vela" href="/p/vela" cents={1290} />)
    expect(container.textContent).not.toMatch(/★|avalia/i)
  })
})

describe('SectionTitle', () => {
  test('h2 por padrão, nível escolhido por prop', () => {
    render(
      <>
        <SectionTitle>Categorias</SectionTitle>
        <SectionTitle as="h1">Loja</SectionTitle>
      </>,
    )
    expect(screen.getByRole('heading', { level: 2, name: 'Categorias' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: 'Loja' })).toBeTruthy()
  })
})

describe('SecurityNotice', () => {
  test('é uma nota com título e o texto recebido', () => {
    render(<SecurityNotice>Texto do produto.</SecurityNotice>)
    const note = screen.getByRole('note', { name: 'Aviso de segurança' })
    expect(note.textContent).toContain('Texto do produto.')
  })
})

describe('controles base (shadcn) usam o raio de controle (10 px)', () => {
  test('campo, área de texto e seletor', () => {
    render(
      <>
        <Input aria-label="Nome" />
        <Textarea aria-label="Recado" />
        <Select>
          <SelectTrigger aria-label="Entrega">
            <SelectValue />
          </SelectTrigger>
        </Select>
      </>,
    )
    for (const el of [
      screen.getByRole('textbox', { name: 'Nome' }),
      screen.getByRole('textbox', { name: 'Recado' }),
      screen.getByRole('combobox', { name: 'Entrega' }),
    ]) {
      expect(el.className.split(' ')).toContain('rounded-controle')
    }
  })
})

describe('Badge', () => {
  test('"Sob encomenda": par de aviso (âmbar) com o ponto de status, como produto.html', () => {
    render(<Badge tone="warning">Sob encomenda</Badge>)
    const badge = screen.getByText('Sob encomenda').closest('[data-slot="badge"]')!
    expect(badge.className).toContain('bg-feedback-aviso-fundo')
    expect(badge.className).toContain('text-feedback-aviso-texto')
    expect(badge.querySelector('[data-slot="badge-dot"][aria-hidden="true"]')).not.toBeNull()
  })

  test('selo neutro não tem ponto (não é estado)', () => {
    render(<Badge>Novo</Badge>)
    expect(screen.getByText('Novo').querySelector('[data-slot="badge-dot"]')).toBeNull()
  })

  test('dois tamanhos: `md` é o .p-badge do card (2 × 10 px); `lg` é o .badge da página de produto (4 × 12 px)', () => {
    render(
      <>
        <Badge tone="success">Card</Badge>
        <Badge tone="success" size="lg">
          Página
        </Badge>
      </>,
    )
    const classes = (text: string) =>
      screen.getByText(text).closest('[data-slot="badge"]')!.className.split(' ')
    expect(classes('Card')).toEqual(
      expect.arrayContaining(['px-2.5', 'py-0.5', 'leading-compacta']),
    )
    expect(classes('Página')).toEqual(expect.arrayContaining(['px-3', 'py-1', 'leading-texto']))
    expect(classes('Página')).not.toEqual(expect.arrayContaining(['px-2.5']))
  })
})

describe('Carregando (skeleton)', () => {
  test('grade de esqueletos anuncia o carregamento uma vez e esconde os blocos do leitor', async () => {
    // 1º render (servidor e hidratação): a região viva existe vazia. O texto entra
    // depois, como mudança, que é o que o leitor de tela anuncia.
    const html = renderToString(<ProductGridSkeleton count={4} label="Carregando produtos…" />)
    expect(html).toMatch(/role="status"[^>]*><\/[a-z]+>/)
    render(<ProductGridSkeleton count={4} label="Carregando produtos…" />)
    const status = screen.getByRole('status')
    expect(status.textContent).toBe('') // nasce vazia também no cliente
    await waitFor(() => expect(status.textContent).toBe('Carregando produtos…'))
    // aria-busy cala a região: nunca nela
    expect(status.hasAttribute('aria-busy')).toBe(false)
    const cards = document.querySelectorAll('[data-slot="card-skeleton"]')
    expect(cards).toHaveLength(4)
    for (const card of cards) expect(card.getAttribute('aria-hidden')).toBe('true')
  })

  test('o brilho usa o utilitário de token (some com movimento reduzido)', () => {
    render(<ProductCardSkeleton />)
    expect(document.querySelector('[data-slot="card-skeleton"] .esqueleto')).not.toBeNull()
  })
})

describe('EmptyState', () => {
  test('acolhe e sempre mostra o próximo passo', () => {
    render(
      <EmptyState
        title="Nenhum produto nesta categoria ainda"
        action={<Link href="/shop">Ver todos os produtos</Link>}
      >
        Estamos cadastrando os produtos. Enquanto isso, veja o restante da loja.
      </EmptyState>,
    )
    expect(
      screen.getByRole('heading', { name: 'Nenhum produto nesta categoria ainda' }),
    ).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ver todos os produtos' }).getAttribute('href')).toBe(
      '/shop',
    )
  })

  test('ícone decorativo: caixa aberta por padrão, ou o `icon` passado', () => {
    const { container, rerender } = render(
      <EmptyState title="Nada aqui" action={<Link href="/">Início</Link>} />,
    )
    expect(container.querySelector('svg.lucide-package-open[aria-hidden="true"]')).not.toBeNull()
    rerender(<EmptyState title="Nada aqui" icon="alert" action={<Link href="/">Início</Link>} />)
    expect(container.querySelector('svg.lucide-circle-alert[aria-hidden="true"]')).not.toBeNull()
    expect(container.querySelector('svg.lucide-package-open')).toBeNull()
  })
})

describe('ProductCard: falha síncrona', () => {
  test('função que lança erro também mostra o toast de erro', async () => {
    const errorSpy = vi.spyOn(toast, 'error')
    render(
      <ProductCard
        name="Vela"
        href="/p/vela"
        cents={1290}
        onAddToCart={() => {
          throw new Error('quebrou')
        }}
      />,
    )
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Adicionar ao carrinho' })),
    )
    expect(errorSpy).toHaveBeenCalledTimes(1)
    errorSpy.mockRestore()
  })
})
