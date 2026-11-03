import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import Link from 'next/link'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { Chip } from '@/components/store/Chip'
import { Field } from '@/components/store/Field'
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

  test('rótulo visível: <label> ligado ao campo, sem aria-label duplicado', () => {
    render(<QuantitySelector value={1} max={5} onChange={vi.fn()} label="Quantidade" showLabel />)
    const input = screen.getByLabelText('Quantidade')
    expect(input.hasAttribute('aria-label')).toBe(false)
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
    expect(on.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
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
  const image = { src: '/media/vela.jpg', alt: 'Vela branca acesa', width: 600, height: 600 }

  test('com imagem, mostra a foto com o alt cadastrado', () => {
    render(
      <ProductCard name="Vela branca 7 dias" href="/products/vela" cents={1290} image={image} />,
    )
    expect(screen.getByRole('img', { name: 'Vela branca acesa' }).tagName).toBe('IMG')
  })

  test('imagem que falha vira o substituto com o mesmo nome acessível', () => {
    render(
      <ProductCard name="Vela branca 7 dias" href="/products/vela" cents={1290} image={image} />,
    )
    fireEvent.error(screen.getByRole('img', { name: 'Vela branca acesa' }))
    const fallback = screen.getByRole('img', { name: 'Vela branca acesa' })
    expect(fallback.tagName).not.toBe('IMG')
    expect(document.querySelector('img')).toBeNull()
  })

  test('sem imagem, o substituto usa o nome do produto', () => {
    render(<ProductCard name="Vela branca 7 dias" href="/products/vela" cents={1290} />)
    expect(document.querySelector('img')).toBeNull()
    expect(screen.getByRole('img', { name: 'Vela branca 7 dias' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Vela branca 7 dias' })).toBeTruthy()
  })

  test('mostra o preço em R$', () => {
    render(<ProductCard name="Vela" href="/products/vela" cents={1290} />)
    expect(screen.getByText(/R\$\s12,90/)).toBeTruthy()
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
