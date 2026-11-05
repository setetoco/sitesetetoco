import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import Link from 'next/link'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { Button } from '@/components/ui/button'

afterEach(cleanup)

function inForm(button: React.ReactNode) {
  const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault())
  render(<form onSubmit={onSubmit}>{button}</form>)
  return onSubmit
}

describe('Button: bloqueio por aria-disabled', () => {
  test('aria-disabled bloqueia o onClick', () => {
    const onClickSpy = vi.fn()
    render(
      <Button aria-disabled onClick={onClickSpy}>
        Comprar
      </Button>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Comprar' }))
    expect(onClickSpy).not.toHaveBeenCalled()
  })

  test('aria-disabled bloqueia o envio do formulário', () => {
    const onSubmit = inForm(
      <Button type="submit" aria-disabled>
        Pagar
      </Button>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Pagar' }))
    expect(onSubmit).not.toHaveBeenCalled()
  })

  test('pending: duplo clique em "Pagar" não envia', () => {
    const onSubmit = inForm(
      <Button type="submit" pending>
        Pagar
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Enviando…' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  test('habilitado, o submit envia uma vez por clique', () => {
    const onSubmit = inForm(<Button type="submit">Pagar</Button>)
    fireEvent.click(screen.getByRole('button', { name: 'Pagar' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  test('disabled vira aria-disabled: continua focável e não recebe o atributo disabled', () => {
    const onClickSpy = vi.fn()
    render(
      <Button disabled onClick={onClickSpy}>
        Salvar
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Salvar' })
    expect(button.hasAttribute('disabled')).toBe(false)
    expect(button.getAttribute('aria-disabled')).toBe('true')
    button.focus()
    expect(document.activeElement).toBe(button)
    fireEvent.click(button)
    expect(onClickSpy).not.toHaveBeenCalled()
  })

  test('props não desfazem o bloqueio (pending + aria-disabled={false})', () => {
    const onClickSpy = vi.fn()
    render(
      <Button pending aria-disabled={false} onClick={onClickSpy}>
        Enviar
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Enviando…' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(button)
    expect(onClickSpy).not.toHaveBeenCalled()
  })

  test('sem type, não envia o formulário por engano', () => {
    const onSubmit = inForm(<Button>Ver detalhes</Button>)
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalhes' }))
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('Button: carregando e asChild', () => {
  test('pending mostra indicador e anuncia ocupado', () => {
    render(<Button pending>Enviar</Button>)
    const button = screen.getByRole('button', { name: 'Enviando…' })
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect(button.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
  })

  test('pending troca o texto por "Enviando…" e guarda o rótulo só para reservar a largura', () => {
    render(<Button pending>Adicionar ao carrinho</Button>)
    const button = screen.getByRole('button', { name: 'Enviando…' })
    const reserved = screen.getByText('Adicionar ao carrinho')
    expect(reserved.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(reserved.className).toContain('invisible')
    expect(button.textContent).toContain('Enviando…')
  })

  test('pending mantém a cor da variante; só o bloqueio usa o visual apagado', () => {
    render(
      <>
        <Button variant="highlight" pending>
          Pagar
        </Button>
        <Button variant="highlight" disabled>
          Indisponível
        </Button>
      </>,
    )
    const pending = screen.getByRole('button', { name: 'Enviando…' }).className.split(' ')
    expect(pending).toContain('bg-acao-destaque-forte')
    expect(pending).not.toContain('bg-superficie-elevada')
    expect(pending).toContain('aria-disabled:cursor-progress')
    expect(pending).not.toContain('aria-disabled:cursor-not-allowed')
    // brilho dourado (token shadow-destaque) só no botão de compra ativo
    expect(pending).toContain('shadow-destaque')
    const blocked = screen.getByRole('button', { name: 'Indisponível' }).className.split(' ')
    expect(blocked).toContain('bg-superficie-elevada')
    expect(blocked).not.toContain('shadow-destaque')
    expect(blocked).not.toContain('hover:shadow-destaque-hover')
    // pista fora da cor: borda tracejada (o texto diz o motivo, ex.: "Esgotado")
    expect(blocked).toContain('border-dashed')
    expect(blocked).toContain('border-borda-enfase')
  })

  test('variante link bloqueada: cor de desabilitado e sem sublinhado (estado nunca só pelo cursor)', () => {
    render(
      <Button variant="link" disabled>
        Trocar CEP
      </Button>,
    )
    const link = screen.getByRole('button', { name: 'Trocar CEP' }).className.split(' ')
    expect(link).toContain('text-texto-desabilitado')
    expect(link).toContain('no-underline')
    expect(link).not.toContain('bg-superficie-elevada')
    expect(link).not.toContain('border-dashed')
  })

  test('asChild bloqueado impede a navegação do link', () => {
    render(
      <Button asChild aria-disabled>
        <Link href="/checkout">Finalizar</Link>
      </Button>,
    )
    const link = screen.getByRole('link', { name: 'Finalizar' })
    expect(link.getAttribute('aria-disabled')).toBe('true')
    expect(fireEvent.click(link)).toBe(false) // false = preventDefault
  })

  test.each([
    ['disabled', { disabled: true }],
    ['aria-disabled', { 'aria-disabled': true }],
    ['pending', { pending: true }],
  ] as const)('asChild bloqueado (%s) não roda o onClick do filho', (_, blockedProps) => {
    const onClickSpy = vi.fn()
    render(
      <Button asChild {...blockedProps}>
        <a href="#pagar" onClick={onClickSpy}>
          Pagar
        </a>
      </Button>,
    )
    expect(fireEvent.click(screen.getByRole('link', { name: 'Pagar' }))).toBe(false)
    expect(onClickSpy).not.toHaveBeenCalled()
  })

  test('asChild habilitado roda o onClick do filho uma vez', () => {
    const onClickSpy = vi.fn()
    render(
      <Button asChild>
        <a href="#pagar" onClick={onClickSpy}>
          Pagar
        </a>
      </Button>,
    )
    fireEvent.click(screen.getByRole('link', { name: 'Pagar' }))
    expect(onClickSpy).toHaveBeenCalledTimes(1)
  })

  test('asChild habilitado navega e recebe as classes do botão', () => {
    render(
      <Button asChild variant="primary" size="md">
        <a href="#loja">Ver loja</a>
      </Button>,
    )
    const link = screen.getByRole('link', { name: 'Ver loja' })
    expect(fireEvent.click(link)).toBe(true)
    expect(link.className).toContain('bg-acao-primaria')
  })

  test('altura de linha do token sobrevive ao tamanho do texto', () => {
    render(
      <Button variant="primary" size="md">
        Comprar
      </Button>,
    )
    expect(screen.getByRole('button').className.split(' ')).toContain('leading-compacta')
  })
})
