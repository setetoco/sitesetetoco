import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { Badge } from '@/components/store/Badge'
import { Button } from '@/components/store/Button'
import { Chip } from '@/components/store/Chip'
import { Field } from '@/components/store/Field'
import { Price } from '@/components/store/Price'
import { ProductCard } from '@/components/store/ProductCard'
import { QuantitySelector } from '@/components/store/QuantitySelector'
import { SectionTitle } from '@/components/store/SectionTitle'
import { SecurityNotice } from '@/components/store/SecurityNotice'
import { formatBRL } from '@/lib/locale'

afterEach(cleanup)

const nbsp = (s: string | null | undefined) => s?.replace(/ /g, ' ')

describe('formatBRL (centavos → R$)', () => {
  test('milhar com ponto e centavos com vírgula', () => {
    expect(nbsp(formatBRL(123456))).toBe('R$ 1.234,56')
  })
  test('zero', () => {
    expect(nbsp(formatBRL(0))).toBe('R$ 0,00')
  })
  test('centavos ímpares', () => {
    expect(nbsp(formatBRL(1290))).toBe('R$ 12,90')
  })
})

describe('Price', () => {
  test('mostra o valor em BRL com números tabulares', () => {
    const { container } = render(<Price cents={1290} />)
    const el = container.firstElementChild
    expect(nbsp(el?.textContent)).toBe('R$ 12,90')
    expect(el?.className).toContain('tnum')
  })
})

describe('Button', () => {
  test('pending usa aria-disabled, nunca disabled, e não dispara o clique', () => {
    const onClick = vi.fn()
    render(
      <Button pending onClick={onClick}>
        Adicionar ao carrinho
      </Button>,
    )
    const btn = screen.getByRole('button', { name: /Adicionar ao carrinho/ })
    expect(btn.getAttribute('aria-disabled')).toBe('true')
    expect(btn.hasAttribute('disabled')).toBe(false)
    fireEvent.click(btn)
    expect(onClick).not.toHaveBeenCalled()
  })

  test('destaque usa o CTA dourado escolhido pelo dono (acao-destaque-forte)', () => {
    render(<Button variant="highlight">Finalizar compra</Button>)
    const classes = screen.getByRole('button', { name: 'Finalizar compra' }).className.split(' ')
    expect(classes).toContain('bg-acao-destaque-forte')
    expect(classes).not.toContain('bg-acao-destaque')
  })
})

describe('Badge', () => {
  test('estado sempre com texto', () => {
    render(<Badge tone="success">Em estoque</Badge>)
    expect(screen.getByText('Em estoque')).toBeTruthy()
  })
})

describe('Field', () => {
  test('erro não muda a espessura da borda (campo não pula)', () => {
    render(<Field id="cep9" label="CEP" error="Informe um CEP válido (8 números)." />)
    expect(screen.getByLabelText('CEP').className.split(' ')).not.toContain('aria-invalid:border-2')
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
        <Field id="cep2" label="CEP" aria-describedby="cep-ajuda" error="Informe um CEP válido (8 números)." />
      </>,
    )
    const ids = (screen.getByLabelText('CEP').getAttribute('aria-describedby') ?? '').split(' ')
    expect(ids).toEqual(expect.arrayContaining(['cep-ajuda', 'cep2-error']))
  })

  test('aria-invalid de quem usa não apaga o estado de erro', () => {
    render(<Field id="cep3" label="CEP" aria-invalid={false} error="Informe um CEP válido (8 números)." />)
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
  test('no mínimo, diminuir fica aria-disabled e não muda o valor', () => {
    const onChange = vi.fn()
    render(<QuantitySelector value={1} min={1} max={5} onChange={onChange} label="Quantidade" />)
    const minus = screen.getByRole('button', { name: 'Diminuir quantidade' })
    expect(minus.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(minus)
    expect(onChange).not.toHaveBeenCalled()
  })

  test('aumentar chama onChange com +1', () => {
    const onChange = vi.fn()
    render(<QuantitySelector value={1} max={5} onChange={onChange} label="Quantidade" />)
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar quantidade' }))
    expect(onChange).toHaveBeenCalledWith(2)
  })

  test('no máximo (estoque), aumentar fica aria-disabled', () => {
    const onChange = vi.fn()
    render(<QuantitySelector value={5} max={5} onChange={onChange} label="Quantidade" />)
    const plus = screen.getByRole('button', { name: 'Aumentar quantidade' })
    expect(plus.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(plus)
    expect(onChange).not.toHaveBeenCalled()
  })

  test('valor digitado fora do limite é corrigido ao sair do campo', () => {
    const onChange = vi.fn()
    render(<QuantitySelector value={2} max={5} onChange={onChange} label="Quantidade" />)
    const input = screen.getByRole('spinbutton', { name: 'Quantidade' })
    fireEvent.change(input, { target: { value: '9' } })
    fireEvent.blur(input)
    expect(onChange).toHaveBeenLastCalledWith(5)
  })

  test('apagar e digitar outro número dá o número digitado (não "13")', () => {
    function Controlled() {
      const [value, setValue] = React.useState(1)
      return <QuantitySelector value={value} max={20} onChange={setValue} label="Quantidade" />
    }
    render(<Controlled />)
    const input = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Quantidade' })
    fireEvent.change(input, { target: { value: '' } })
    expect(input.value).toBe('')
    fireEvent.change(input, { target: { value: '3' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(input.value).toBe('3')
  })

  test('rótulo visível: <label> ligado ao campo, sem aria-label duplicado', () => {
    const { container } = render(
      <QuantitySelector value={1} max={5} onChange={vi.fn()} label="Quantidade" showLabel />,
    )
    const input = screen.getByLabelText('Quantidade')
    expect(container.querySelector('label')?.textContent).toBe('Quantidade')
    expect(input.hasAttribute('aria-label')).toBe(false)
  })

  test('setas ↑/↓ mudam a quantidade e respeitam os limites', () => {
    const onChange = vi.fn()
    render(<QuantitySelector value={1} max={5} onChange={onChange} label="Quantidade" />)
    const input = screen.getByRole('spinbutton', { name: 'Quantidade' })
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(onChange).toHaveBeenCalledWith(2)
    onChange.mockClear()
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(onChange).not.toHaveBeenCalled()
  })

  test('campo vazio ao sair volta ao valor atual', () => {
    const onChange = vi.fn()
    render(<QuantitySelector value={2} max={5} onChange={onChange} label="Quantidade" />)
    const input = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Quantidade' })
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.blur(input)
    expect(input.value).toBe('2')
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('Chip', () => {
  test('selecionar não muda a espessura da borda (texto não pula); ênfase por anel interno', () => {
    render(
      <>
        <Chip selected>Velas</Chip>
        <Chip>Guias</Chip>
      </>,
    )
    const on = screen.getByRole('button', { name: /Velas/ }).className.split(' ')
    const off = screen.getByRole('button', { name: /Guias/ }).className.split(' ')
    expect(on).not.toContain('border-2')
    expect(off).not.toContain('border-2')
    expect(on).toEqual(expect.arrayContaining(['ring-1', 'ring-inset']))
  })

  test('selecionado expõe aria-pressed', () => {
    render(<Chip selected>Velas</Chip>)
    expect(screen.getByRole('button', { name: /Velas/ }).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('ProductCard', () => {
  test('sem imagem mostra o nome e nenhum <img>', () => {
    const { container } = render(
      <ProductCard name="Vela branca 7 dias" href="/products/vela" cents={1290} />,
    )
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByRole('link', { name: 'Vela branca 7 dias' })).toBeTruthy()
  })
})

describe('SectionTitle', () => {
  test('h2 por padrão', () => {
    render(<SectionTitle>Categorias</SectionTitle>)
    expect(screen.getByRole('heading', { level: 2, name: 'Categorias' })).toBeTruthy()
  })
})

describe('SecurityNotice', () => {
  test('texto vem por prop; é uma nota com título', () => {
    render(<SecurityNotice>Texto do produto.</SecurityNotice>)
    const note = screen.getByRole('note')
    expect(note.textContent).toContain('Aviso de segurança')
    expect(note.textContent).toContain('Texto do produto.')
  })
})
